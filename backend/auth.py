from datetime import datetime, timezone
import hashlib
import hmac
import html
import math
import os
import re
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import quote, urlencode, urlsplit

from bson import ObjectId
from bson.errors import InvalidId
from flask import Blueprint, current_app, jsonify, request, session
from pymongo.errors import DuplicateKeyError, PyMongoError
from werkzeug.security import check_password_hash, generate_password_hash

from database.connection import get_database
from services.email_service import (
    EmailConfigurationError,
    EmailDeliveryError,
    send_email,
)


auth_blueprint = Blueprint("auth", __name__, url_prefix="/api/auth")
EMAIL_INDEX_NAME = "users_email_normalized_unique"
EMAIL_VERIFICATION_TOKEN_INDEX_NAME = "users_email_verification_token_hash_unique"
EMAIL_VERIFICATION_TTL = timedelta(hours=24)
EMAIL_VERIFICATION_RESEND_COOLDOWN = timedelta(minutes=1)
PASSWORD_RESET_TOKEN_INDEX_NAME = "password_reset_token_hash_unique"
PASSWORD_RESET_TOKEN_TTL_INDEX_NAME = "password_reset_expires_at_ttl"
PASSWORD_RESET_RATE_LIMIT_TTL_INDEX_NAME = "password_reset_rate_limit_expires_at_ttl"
PASSWORD_RESET_TTL = timedelta(minutes=30)
PASSWORD_RESET_RATE_WINDOW = timedelta(minutes=15)
PASSWORD_RESET_RATE_LIMIT = 5
PASSWORD_RESET_EMAIL_COOLDOWN = timedelta(minutes=1)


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
    users.create_index(
        "email_verification_token_hash",
        unique=True,
        sparse=True,
        name=EMAIL_VERIFICATION_TOKEN_INDEX_NAME,
    )
    return users


def _user_response(user):
    return {
        "id": str(user["_id"]),
        "name": user["name"],
        "email": user["email"],
        "email_verified": user.get("email_verified") is True,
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
    session["auth_version"] = int(user.get("auth_version", 0))


def _database_unavailable(error):
    current_app.logger.error(
        "Authentication database operation failed (%s).",
        type(error).__name__,
    )
    return jsonify({"error": "The account service is temporarily unavailable."}), 503


def _new_verification_token(now):
    token = secrets.token_urlsafe(32)
    return token, {
        "email_verification_token_hash": hashlib.sha256(
            token.encode("utf-8")
        ).hexdigest(),
        "email_verification_expires_at": now + EMAIL_VERIFICATION_TTL,
        "email_verification_last_sent_at": now,
    }


def _verification_url(token):
    origin = os.environ.get("FRONTEND_ORIGIN", "").strip().rstrip("/")
    if not origin and os.environ.get("FLASK_ENV", "").strip().lower() != "production":
        origin = "http://localhost:5173"
    if not origin:
        raise EmailConfigurationError("FRONTEND_ORIGIN must be configured.")
    return f"{origin}/verify-email?{urlencode({'token': token})}"


def _send_verification_email(email, token):
    verification_link = _verification_url(token)
    verification_url = html.escape(verification_link, quote=True)
    send_email(
        email,
        "Verify your AIGuard AI email",
        (
            "<p>Use the link below to verify your AIGuard AI email address.</p>"
            f'<p><a href="{verification_url}">Verify email address</a></p>'
            "<p>This link expires in 24 hours and can be used once.</p>"
        ),
        text=(
            "Verify your AIGuard AI email address using this link: "
            f"{verification_link}\n"
            "This link expires in 24 hours and can be used once."
        ),
    )


def _send_verification_email_safely(email, token):
    try:
        _send_verification_email(email, token)
        return "accepted"
    except (EmailConfigurationError, EmailDeliveryError) as error:
        current_app.logger.warning(
            "Verification email request was not accepted (%s).",
            type(error).__name__,
        )
        return "not_accepted"


def _utc_datetime(value):
    if not isinstance(value, datetime):
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _verification_cooldown_seconds(last_sent_at, now):
    sent_at = _utc_datetime(last_sent_at)
    if sent_at is None:
        return 0
    return max(
        0,
        math.ceil(
            (sent_at + EMAIL_VERIFICATION_RESEND_COOLDOWN - now).total_seconds()
        ),
    )


def _verification_error():
    return jsonify({
        "error": "This verification link is invalid, expired, or already used."
    }), 400


def _authenticated_user(users):
    user_id = session.get("user_id")
    if not user_id:
        return None
    try:
        user = users.find_one({"_id": ObjectId(user_id)})
    except InvalidId:
        session.clear()
        return None
    if user is None or not _session_matches_user(user):
        session.clear()
        return None
    return user


def _session_matches_user(user):
    session_version = session.get("auth_version", 0)
    user_version = user.get("auth_version", 0)
    return (
        isinstance(session_version, int)
        and not isinstance(session_version, bool)
        and isinstance(user_version, int)
        and not isinstance(user_version, bool)
        and session_version == user_version
    )


def is_current_session():
    user_id = session.get("user_id")
    if not user_id:
        return False
    try:
        account_id = ObjectId(user_id)
    except (InvalidId, TypeError):
        session.clear()
        return False

    user = get_database()["users"].find_one(
        {"_id": account_id},
        {"auth_version": 1},
    )
    if user is None or not _session_matches_user(user):
        session.clear()
        return False
    return True


def _password_reset_tokens_collection():
    tokens = get_database()["password_reset_tokens"]
    tokens.create_index(
        "token_hash",
        unique=True,
        name=PASSWORD_RESET_TOKEN_INDEX_NAME,
    )
    tokens.create_index(
        "expires_at",
        expireAfterSeconds=0,
        name=PASSWORD_RESET_TOKEN_TTL_INDEX_NAME,
    )
    tokens.create_index("user_id", name="password_reset_user_id")
    return tokens


def _password_reset_rate_limit_collection():
    rate_limits = get_database()["password_reset_rate_limits"]
    rate_limits.create_index(
        "expires_at",
        expireAfterSeconds=0,
        name=PASSWORD_RESET_RATE_LIMIT_TTL_INDEX_NAME,
    )
    return rate_limits


def _consume_password_reset_rate_limit(now):
    window_seconds = int(PASSWORD_RESET_RATE_WINDOW.total_seconds())
    bucket = int(now.timestamp()) // window_seconds
    bucket_start = datetime.fromtimestamp(
        bucket * window_seconds,
        tz=timezone.utc,
    )
    remote_address = request.remote_addr or "unknown"
    secret_key = current_app.secret_key
    if isinstance(secret_key, str):
        secret_key = secret_key.encode("utf-8")
    address_hash = hmac.new(
        secret_key,
        remote_address.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    rate_limit_id = f"{address_hash}:{bucket}"
    rate_limits = _password_reset_rate_limit_collection()
    rate_limits.update_one(
        {"_id": rate_limit_id},
        {
            "$inc": {"count": 1},
            "$setOnInsert": {
                "expires_at": bucket_start + PASSWORD_RESET_RATE_WINDOW * 2,
            },
        },
        upsert=True,
    )
    record = rate_limits.find_one(
        {"_id": rate_limit_id},
        {"count": 1},
    )
    retry_after = max(
        1,
        math.ceil(
            (
                bucket_start
                + PASSWORD_RESET_RATE_WINDOW
                - now
            ).total_seconds()
        ),
    )
    return record["count"] <= PASSWORD_RESET_RATE_LIMIT, retry_after


def _reserve_password_reset_email(users, user, now):
    cooldown_started_at = now - PASSWORD_RESET_EMAIL_COOLDOWN
    return users.update_one(
        {
            "_id": user["_id"],
            "$or": [
                {"password_reset_last_sent_at": {"$exists": False}},
                {"password_reset_last_sent_at": None},
                {"password_reset_last_sent_at": {"$lte": cooldown_started_at}},
            ],
        },
        {"$set": {"password_reset_last_sent_at": now}},
    ).matched_count == 1


def _password_reset_url(token):
    base_url = (
        os.environ.get("FRONTEND_BASE_URL", "").strip()
        or os.environ.get("FRONTEND_ORIGIN", "").strip()
    ).rstrip("/")
    if not base_url and os.environ.get("FLASK_ENV", "").strip().lower() != "production":
        base_url = "http://localhost:5173"
    parsed_url = urlsplit(base_url)
    if (
        parsed_url.scheme not in {"http", "https"}
        or not parsed_url.netloc
        or parsed_url.username
        or parsed_url.password
        or parsed_url.query
        or parsed_url.fragment
    ):
        raise EmailConfigurationError(
            "FRONTEND_BASE_URL must be a valid frontend origin."
        )
    if (
        os.environ.get("FLASK_ENV", "").strip().lower() == "production"
        and parsed_url.scheme != "https"
    ):
        raise EmailConfigurationError(
            "FRONTEND_BASE_URL must use HTTPS in production."
        )
    return f"{base_url}/reset-password#token={quote(token, safe='')}"


def _send_password_reset_email(email, token):
    reset_link = _password_reset_url(token)
    escaped_link = html.escape(reset_link, quote=True)
    send_email(
        email,
        "Reset your AIGuard AI password",
        (
            "<p>Use the link below to choose a new AIGuard AI password.</p>"
            f'<p><a href="{escaped_link}">Reset password</a></p>'
            "<p>This single-use link expires in 30 minutes. "
            "If you did not request it, you can ignore this email.</p>"
        ),
        text=(
            "Reset your AIGuard AI password using this link: "
            f"{reset_link}\n"
            "This single-use link expires in 30 minutes. "
            "If you did not request it, you can ignore this email."
        ),
    )


def _password_reset_response():
    return jsonify({
        "message": (
            "If an account exists for that email, password reset instructions "
            "will be sent shortly."
        ),
    }), 202


def _password_reset_token_error():
    return jsonify({
        "error": "This password reset link is invalid, expired, or already used.",
    }), 400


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
    verification_token, verification_fields = _new_verification_token(now)
    user = {
        "name": name,
        "email": email,
        "email_normalized": email,
        "password_hash": generate_password_hash(password),
        "auth_version": 0,
        "email_verified": False,
        **verification_fields,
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
    email_status = _send_verification_email_safely(email, verification_token)
    return jsonify({
        "user": _user_response(user),
        "verification_email": {
            "status": email_status,
            "message": (
                "The email service accepted the request; inbox delivery is not confirmed."
                if email_status == "accepted"
                else "Your account was created, but the email service did not accept the verification request. You can resend it after signing in."
            ),
        },
    }), 201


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

    if user is None or not _session_matches_user(user):
        session.clear()
        return jsonify({"error": "Please sign in to continue."}), 401
    return jsonify({"user": _user_response(user)})


@auth_blueprint.post("/password-reset/request")
def request_password_reset():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Enter a valid email address."}), 400

    email_input = payload.get("email")
    email = normalize_email(email_input) if isinstance(email_input, str) else ""
    if len(email) > 254 or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        return jsonify({"error": "Enter a valid email address."}), 400

    now = datetime.now(timezone.utc)
    try:
        within_limit, retry_after = _consume_password_reset_rate_limit(now)
        if not within_limit:
            return jsonify({
                "error": "Too many password reset requests. Please try again later.",
                "retry_after_seconds": retry_after,
            }), 429

        users = users_collection()
        user = users.find_one({"email_normalized": email})
        if user is None:
            return _password_reset_response()
        if not _reserve_password_reset_email(users, user, now):
            return _password_reset_response()

        token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        tokens = _password_reset_tokens_collection()
        tokens.delete_many({"user_id": user["_id"]})
        tokens.insert_one({
            "user_id": user["_id"],
            "token_hash": token_hash,
            "created_at": now,
            "expires_at": now + PASSWORD_RESET_TTL,
        })
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    try:
        _send_password_reset_email(user["email"], token)
    except (EmailConfigurationError, EmailDeliveryError) as error:
        current_app.logger.warning(
            "Password reset email was not accepted (%s).",
            type(error).__name__,
        )
        try:
            tokens.delete_one({"token_hash": token_hash})
            users.update_one(
                {
                    "_id": user["_id"],
                    "password_reset_last_sent_at": now,
                },
                {"$unset": {"password_reset_last_sent_at": ""}},
            )
        except (PyMongoError, RuntimeError) as cleanup_error:
            current_app.logger.error(
                "Could not clean up an undelivered password reset (%s).",
                type(cleanup_error).__name__,
            )
        return _password_reset_response()

    return _password_reset_response()


@auth_blueprint.post("/password-reset/validate")
def validate_password_reset():
    payload = request.get_json(silent=True)
    token = payload.get("token") if isinstance(payload, dict) else None
    if not isinstance(token, str) or not 20 <= len(token) <= 256:
        return jsonify({"valid": False})

    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    now = datetime.now(timezone.utc)
    try:
        token_record = _password_reset_tokens_collection().find_one(
            {
                "token_hash": token_hash,
                "expires_at": {"$gt": now},
            },
            {"_id": 1},
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify({"valid": token_record is not None})


@auth_blueprint.post("/password-reset/confirm")
def confirm_password_reset():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return _password_reset_token_error()

    token = payload.get("token")
    password = payload.get("new_password")
    if not isinstance(token, str) or not 20 <= len(token) <= 256:
        return _password_reset_token_error()
    if not isinstance(password, str) or not 8 <= len(password) <= 128:
        return jsonify({
            "error": "Password must be between 8 and 128 characters.",
        }), 400

    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    now = datetime.now(timezone.utc)
    try:
        tokens = _password_reset_tokens_collection()
        token_record = tokens.find_one_and_delete(
            {
                "token_hash": token_hash,
                "expires_at": {"$gt": now},
            }
        )
        if token_record is None:
            return _password_reset_token_error()

        users = users_collection()
        update_result = users.update_one(
            {"_id": token_record["user_id"]},
            {
                "$set": {
                    "password_hash": generate_password_hash(password),
                    "password_changed_at": now,
                },
                "$inc": {"auth_version": 1},
                "$unset": {"password_reset_last_sent_at": ""},
            },
        )
        if update_result.matched_count != 1:
            return _password_reset_token_error()
        tokens.delete_many({"user_id": token_record["user_id"]})
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    session.clear()
    return jsonify({"message": "Your password has been reset. Sign in with your new password."})


@auth_blueprint.post("/verify-email")
def verify_email():
    payload = request.get_json(silent=True)
    token = payload.get("token") if isinstance(payload, dict) else None
    if not isinstance(token, str) or not 20 <= len(token) <= 256:
        return _verification_error()

    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    now = datetime.now(timezone.utc)
    try:
        users = users_collection()
        user = users.find_one({"email_verification_token_hash": token_hash})
        if user is None or user.get("email_verified") is True:
            return _verification_error()

        expires_at = _utc_datetime(user.get("email_verification_expires_at"))
        if expires_at is None or expires_at <= now:
            users.update_one(
                {
                    "_id": user["_id"],
                    "email_verification_token_hash": token_hash,
                },
                {
                    "$unset": {
                        "email_verification_token_hash": "",
                        "email_verification_expires_at": "",
                    }
                },
            )
            return _verification_error()

        result = users.update_one(
            {
                "_id": user["_id"],
                "email_verification_token_hash": token_hash,
                "email_verified": {"$ne": True},
                "email_verification_expires_at": {"$gt": now},
            },
            {
                "$set": {
                    "email_verified": True,
                    "email_verified_at": now,
                },
                "$unset": {
                    "email_verification_token_hash": "",
                    "email_verification_expires_at": "",
                },
            },
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    if result.matched_count != 1:
        return _verification_error()
    return jsonify({"email_verified": True, "message": "Email verified."})


@auth_blueprint.post("/verification/resend")
def resend_verification_email():
    try:
        users = users_collection()
        user = _authenticated_user(users)
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)
    if user is None:
        return jsonify({"error": "Please sign in to continue."}), 401
    if user.get("email_verified") is True:
        return jsonify({
            "email_verified": True,
            "message": "This email address is already verified.",
        })

    now = datetime.now(timezone.utc)
    seconds_left = _verification_cooldown_seconds(
        user.get("email_verification_last_sent_at"),
        now,
    )
    if seconds_left:
        return jsonify({
            "error": "Please wait before requesting another verification email.",
            "retry_after_seconds": seconds_left,
        }), 429
    last_sent_at = _utc_datetime(user.get("email_verification_last_sent_at"))

    token, verification_fields = _new_verification_token(now)
    update_query = {
        "_id": user["_id"],
        "email_verified": {"$ne": True},
    }
    if last_sent_at is not None:
        update_query["email_verification_last_sent_at"] = user[
            "email_verification_last_sent_at"
        ]
    else:
        update_query["$or"] = [
            {"email_verification_last_sent_at": {"$exists": False}},
            {"email_verification_last_sent_at": None},
        ]

    try:
        result = users.update_one(
            update_query,
            {"$set": verification_fields},
        )
        if result.matched_count != 1:
            latest = users.find_one({"_id": user["_id"]})
            if latest and latest.get("email_verified") is True:
                return jsonify({
                    "email_verified": True,
                    "message": "This email address is already verified.",
                })
            return jsonify({
                "error": "Please wait before requesting another verification email.",
                "retry_after_seconds": int(
                    EMAIL_VERIFICATION_RESEND_COOLDOWN.total_seconds()
                ),
            }), 429
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    try:
        _send_verification_email(user["email"], token)
    except EmailConfigurationError as error:
        current_app.logger.warning(
            "Verification email resend configuration is invalid (%s).",
            type(error).__name__,
        )
        return jsonify({
            "email_status": "not_accepted",
            "error": "Verification email service is not configured correctly. Please contact support."
        }), 503
    except EmailDeliveryError as error:
        current_app.logger.warning(
            "Verification email resend failed (type=%s, status=%s).",
            error.failure_type,
            error.provider_status or "unknown",
        )
        if error.failure_type == "timeout":
            return jsonify({
                "email_status": "not_accepted",
                "error": "The email service timed out. Please try again shortly."
            }), 504
        if error.failure_type == "provider_rejected":
            return jsonify({
                "email_status": "not_accepted",
                "error": "The email service rejected the sender configuration. Please contact support."
            }), 502
        if error.failure_type == "provider_rate_limited":
            return jsonify({
                "email_status": "not_accepted",
                "error": "The email service is rate limiting requests. Please try again shortly."
            }), 503
        return jsonify({
            "email_status": "not_accepted",
            "error": "The email service is temporarily unavailable. Please try again shortly."
        }), 503

    return jsonify({
        "email_verified": False,
        "email_status": "accepted",
        "message": "The email service accepted the request; inbox delivery is not confirmed.",
    })


@auth_blueprint.put("/email")
def change_email():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Submit a valid email address and password."}), 400

    email_input = payload.get("email")
    email = normalize_email(email_input) if isinstance(email_input, str) else ""
    password = payload.get("password")
    if len(email) > 254 or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        return jsonify({"error": "Enter a valid email address."}), 400
    if not isinstance(password, str) or not password:
        return jsonify({"error": "Enter your current password to change email."}), 400

    try:
        users = users_collection()
        user = _authenticated_user(users)
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)
    if user is None:
        return jsonify({"error": "Please sign in to continue."}), 401
    try:
        password_matches = check_password_hash(user["password_hash"], password)
    except (KeyError, TypeError, ValueError) as error:
        current_app.logger.error(
            "Stored password hash could not be verified (%s).",
            type(error).__name__,
        )
        return jsonify({"error": "The account service could not verify this account."}), 500
    if not password_matches:
        return jsonify({"error": "Current password is incorrect."}), 401
    if email == user.get("email_normalized", user["email"]):
        return jsonify({"user": _user_response(user)})

    now = datetime.now(timezone.utc)
    seconds_left = _verification_cooldown_seconds(
        user.get("email_verification_last_sent_at"),
        now,
    )
    if seconds_left:
        return jsonify({
            "error": "Please wait before changing the email address again.",
            "retry_after_seconds": seconds_left,
        }), 429
    token, verification_fields = _new_verification_token(now)
    try:
        result = users.update_one(
            {"_id": user["_id"]},
            {
                "$set": {
                    "email": email,
                    "email_normalized": email,
                    "email_verified": False,
                    **verification_fields,
                },
                "$unset": {"email_verified_at": ""},
            },
        )
    except DuplicateKeyError:
        return jsonify({"error": "An account with that email already exists."}), 409
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    if result.matched_count != 1:
        return jsonify({"error": "The account could not be updated."}), 409

    user.update({
        "email": email,
        "email_normalized": email,
        "email_verified": False,
        **verification_fields,
    })
    user.pop("email_verified_at", None)
    email_status = _send_verification_email_safely(email, token)
    email_message = (
        "The email service accepted the request; inbox delivery is not confirmed."
        if email_status == "accepted"
        else "Email updated, but the email service did not accept the verification request. You can resend it after signing in."
    )
    return jsonify({
        "user": _user_response(user),
        "message": email_message,
        "verification_email": {
            "status": email_status,
            "message": email_message,
        },
    })


@auth_blueprint.post("/logout")
def logout():
    session.clear()
    return jsonify({"status": "signed out"})
