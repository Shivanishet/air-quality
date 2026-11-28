from datetime import datetime, timezone
import re

from bson import ObjectId
from bson.errors import InvalidId
from flask import Blueprint, current_app, jsonify, request, session
from pymongo.errors import DuplicateKeyError, PyMongoError
from werkzeug.security import check_password_hash, generate_password_hash

from database.connection import get_database


auth_blueprint = Blueprint("auth", __name__, url_prefix="/api/auth")
EMAIL_INDEX_NAME = "users_email_normalized_unique"


@auth_blueprint.after_request
def prevent_auth_response_caching(response):
    response.headers["Cache-Control"] = "no-store"
    return response


def normalize_email(email):
    return email.strip().lower()


def users_collection():
    users = get_database()["users"]
    users.create_index(
        "email_normalized",
        unique=True,
        name=EMAIL_INDEX_NAME,
    )
    return users


def _user_response(user):
    return {
        "id": str(user["_id"]),
        "name": user["name"],
        "email": user["email"],
        "created_at": _timestamp_response(user.get("created_at")),
        "last_login": _timestamp_response(user.get("last_login")),
    }


def _timestamp_response(value):
    if value is None:
        return None
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.isoformat()
    return str(value)


def _set_user_session(user):
    session.clear()
    session.permanent = True
    session["user_id"] = str(user["_id"])


def _database_unavailable(error):
    current_app.logger.error(
        "Authentication database operation failed (%s).",
        type(error).__name__,
    )
    return jsonify({"error": "The account service is temporarily unavailable."}), 503


@auth_blueprint.post("/signup")
def signup():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Please submit valid sign-up details."}), 400

    name = str(payload.get("name") or "").strip()
    email_input = payload.get("email")
    email = normalize_email(email_input) if isinstance(email_input, str) else ""
    password = payload.get("password")

    if not name or len(name) > 80:
        return jsonify({"error": "Enter your name (up to 80 characters)."}), 400
    if len(email) > 254 or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        return jsonify({"error": "Enter a valid email address."}), 400
    if not isinstance(password, str) or not 8 <= len(password) <= 128:
        return jsonify({"error": "Password must be between 8 and 128 characters."}), 400

    now = datetime.now(timezone.utc)
    user = {
        "name": name,
        "email": email,
        "email_normalized": email,
        "password_hash": generate_password_hash(password),
        "created_at": now,
        "last_login": now,
    }

    try:
        users = users_collection()
        result = users.insert_one(user)
    except DuplicateKeyError:
        return jsonify({"error": "An account with that email already exists."}), 409
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    user["_id"] = result.inserted_id
    _set_user_session(user)
    return jsonify({"user": _user_response(user)}), 201


@auth_blueprint.post("/login")
def login():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Email or password is incorrect."}), 401

    email_input = payload.get("email")
    email = normalize_email(email_input) if isinstance(email_input, str) else ""
    password = payload.get("password")
    if not email or len(email) > 254 or not isinstance(password, str) or len(password) > 128:
        return jsonify({"error": "Email or password is incorrect."}), 401

    try:
        users = users_collection()
        user = users.find_one({"email_normalized": email})
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    if user is None:
        return jsonify({"error": "Email or password is incorrect."}), 401

    try:
        valid_password = check_password_hash(user["password_hash"], password)
    except (KeyError, TypeError, ValueError) as error:
        current_app.logger.error(
            "Stored password hash could not be verified (%s).",
            type(error).__name__,
        )
        return jsonify({"error": "The account service could not verify this account."}), 500

    if not valid_password:
        return jsonify({"error": "Email or password is incorrect."}), 401

    now = datetime.now(timezone.utc)
    try:
        users.update_one({"_id": user["_id"]}, {"$set": {"last_login": now}})
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    user["last_login"] = now
    _set_user_session(user)
    return jsonify({"user": _user_response(user)})


@auth_blueprint.get("/me")
@auth_blueprint.get("/session")
def current_session():
    user_id = session.get("user_id")
    if not user_id:
        return jsonify({"error": "Please sign in to continue."}), 401

    try:
        user = users_collection().find_one({"_id": ObjectId(user_id)})
    except InvalidId:
        session.clear()
        return jsonify({"error": "Please sign in to continue."}), 401
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    if user is None:
        session.clear()
        return jsonify({"error": "Please sign in to continue."}), 401
    return jsonify({"user": _user_response(user)})


@auth_blueprint.post("/logout")
def logout():
    session.clear()
    return jsonify({"status": "signed out"})
