import tempfile
import unittest
from pathlib import Path

from flask import Flask

from auth import auth_blueprint, initialize_auth_db


class AuthRoutesTest(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        database_path = Path(self.temp_dir.name) / "users.sqlite3"
        self.app = Flask(__name__)
        self.app.secret_key = "test-session-secret"
        self.app.config["AUTH_DATABASE_PATH"] = str(database_path)
        initialize_auth_db(database_path)
        self.app.register_blueprint(auth_blueprint)
        self.client = self.app.test_client()

    def tearDown(self):
        self.temp_dir.cleanup()

    def test_signup_login_and_logout(self):
        signup = self.client.post(
            "/api/auth/signup",
            json={
                "name": "Asha Rao",
                "email": "ASHA@example.com",
                "password": "safe-test-password",
            },
        )
        self.assertEqual(signup.status_code, 201)
        self.assertEqual(signup.json["user"]["email"], "asha@example.com")
        self.assertNotIn("password_hash", signup.json["user"])
        self.assertEqual(self.client.get("/api/auth/session").status_code, 200)

        logout = self.client.post("/api/auth/logout")
        self.assertEqual(logout.status_code, 200)
        self.assertEqual(self.client.get("/api/auth/session").status_code, 401)

        login = self.client.post(
            "/api/auth/login",
            json={"email": "asha@example.com", "password": "safe-test-password"},
        )
        self.assertEqual(login.status_code, 200)
        self.assertEqual(login.json["user"]["name"], "Asha Rao")

    def test_duplicate_email_and_invalid_password_are_rejected(self):
        payload = {
            "name": "Asha Rao",
            "email": "asha@example.com",
            "password": "safe-test-password",
        }
        self.assertEqual(
            self.client.post("/api/auth/signup", json=payload).status_code,
            201,
        )
        duplicate = self.client.post(
            "/api/auth/signup",
            json={**payload, "email": "ASHA@example.com"},
        )
        self.assertEqual(duplicate.status_code, 409)

        invalid_login = self.client.post(
            "/api/auth/login",
            json={"email": payload["email"], "password": "wrong-password"},
        )
        self.assertEqual(invalid_login.status_code, 401)

    def test_signup_requires_valid_email_and_password(self):
        response = self.client.post(
            "/api/auth/signup",
            json={"name": "Asha", "email": "not-an-email", "password": "short"},
        )
        self.assertEqual(response.status_code, 400)
