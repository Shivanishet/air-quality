from contextlib import contextmanager
import re
import sqlite3
from pathlib import Path

from flask import Blueprint, current_app, jsonify, request, session
from werkzeug.security import check_password_hash, generate_password_hash

auth_blueprint = Blueprint("auth", __name__, url_prefix="/api/auth")

@auth_blueprint.after_request
def prevent_auth_response_caching(response):
    response.headers["Cache-Control"] = "no-store"
    return response


@contextmanager
def _database_connection(database_path):
    connection = sqlite3.connect(database_path)
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def _connect():
    return _database_connection(current_app.config["AUTH_DATABASE_PATH"])


def initialize_auth_db(database_path):
    Path(database_path).parent.mkdir(parents=True, exist_ok=True)
    with _database_connection(database_path) as connection:
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        )


def _set_user_session(user):
    session.clear()
    session.permanent = True
    session["user"] = {
        "id": user["id"],
        "name": user["name"],
        "email": user["email"],
    }


@auth_blueprint.post("/signup")
def signup():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Please submit valid sign-up details."}), 400

    name = str(payload.get("name") or "").strip()
    email = str(payload.get("email") or "").strip().lower()
    password = payload.get("password")

    if not name or len(name) > 80:
        return jsonify({"error": "Enter your name (up to 80 characters)."}), 400
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        return jsonify({"error": "Enter a valid email address."}), 400
    if not isinstance(password, str) or not 8 <= len(password) <= 128:
        return jsonify({"error": "Password must be between 8 and 128 characters."}), 400

    try:
        with _connect() as connection:
            cursor = connection.execute(
                "INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)",
                (name, email, generate_password_hash(password)),
            )
            user = {"id": cursor.lastrowid, "name": name, "email": email}
    except sqlite3.IntegrityError:
        return jsonify({"error": "An account with that email already exists."}), 409

    _set_user_session(user)
    return jsonify({"user": user}), 201


@auth_blueprint.post("/login")
def login():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Please enter your email and password."}), 400

    email = str(payload.get("email") or "").strip().lower()
    password = payload.get("password")
    if not email or not isinstance(password, str):
        return jsonify({"error": "Please enter your email and password."}), 400

    with _connect() as connection:
        connection.row_factory = sqlite3.Row
        user = connection.execute(
            "SELECT id, name, email, password_hash FROM users WHERE email = ?",
            (email,),
        ).fetchone()

    if user is None or not check_password_hash(user["password_hash"], password):
        return jsonify({"error": "Email or password is incorrect."}), 401

    _set_user_session(user)
    return jsonify({
        "user": {
            "id": user["id"],
            "name": user["name"],
            "email": user["email"],
        }
    })


@auth_blueprint.get("/session")
def current_session():
    user = session.get("user")
    if not user:
        return jsonify({"error": "Please sign in to continue."}), 401
    return jsonify({"user": user})


@auth_blueprint.post("/logout")
def logout():
    session.clear()
    return jsonify({"status": "signed out"})
