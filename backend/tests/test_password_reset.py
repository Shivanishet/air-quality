from copy import deepcopy
from datetime import datetime, timedelta, timezone
import re
import unittest
from types import SimpleNamespace
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from bson import ObjectId
from flask import Flask
from pymongo.errors import DuplicateKeyError
from werkzeug.security import check_password_hash, generate_password_hash

from auth import auth_blueprint
from services.email_service import EmailDeliveryError


_MISSING = object()


class FakeCollection:
    def __init__(self, unique_fields=()):
        self.documents = []
        self.indexes = {}
        self.unique_fields = set(unique_fields)

    def create_index(self, keys, **options):
        name = options.get("name", str(keys))
        self.indexes[name] = options
        return name

    def insert_one(self, document):
        for field in self.unique_fields:
            value = document.get(field)
            if value is not None and any(
                item.get(field) == value for item in self.documents
            ):
                raise DuplicateKeyError("duplicate key")
        inserted = deepcopy(document)
        inserted["_id"] = inserted.get("_id", ObjectId())
        self.documents.append(inserted)
        return SimpleNamespace(inserted_id=inserted["_id"])

    def find_one(self, query, projection=None):
        return next(
            (
                deepcopy(document)
                for document in self.documents
                if self._matches(document, query)
            ),
            None,
        )

    def update_one(self, query, update, upsert=False):
        document = next(
            (item for item in self.documents if self._matches(item, query)),
            None,
        )
        if document is None and not upsert:
            return SimpleNamespace(matched_count=0, upserted_id=None)
        if document is None:
            document = {
                key: value
                for key, value in query.items()
                if not key.startswith("$") and not isinstance(value, dict)
            }
            document.update(deepcopy(update.get("$setOnInsert", {})))
            document["_id"] = document.get("_id", ObjectId())
            self.documents.append(document)
        before = deepcopy(document)
        document.update(deepcopy(update.get("$set", {})))
        for field, value in update.get("$inc", {}).items():
            document[field] = document.get(field, 0) + value
        for field in update.get("$unset", {}):
            document.pop(field, None)
        return SimpleNamespace(
            matched_count=1,
            modified_count=int(document != before),
            upserted_id=None,
        )

    def delete_many(self, query):
        before = len(self.documents)
        self.documents = [
            item for item in self.documents if not self._matches(item, query)
        ]
        return SimpleNamespace(deleted_count=before - len(self.documents))

    def delete_one(self, query):
        for index, document in enumerate(self.documents):
            if self._matches(document, query):
                del self.documents[index]
                return SimpleNamespace(deleted_count=1)
        return SimpleNamespace(deleted_count=0)

    def find_one_and_delete(self, query):
        for index, document in enumerate(self.documents):
            if self._matches(document, query):
                return deepcopy(self.documents.pop(index))
        return None

    def _matches(self, document, query):
        for field, expected in query.items():
            if field == "$or":
                if not any(self._matches(document, branch) for branch in expected):
                    return False
                continue
            actual = document.get(field, _MISSING)
            if isinstance(expected, dict):
                for operator, value in expected.items():
                    if operator == "$exists" and (actual is not _MISSING) != value:
                        return False
                    if operator == "$gt" and (
                        actual is _MISSING or actual is None or actual <= value
                    ):
                        return False
                    if operator == "$lte" and (
                        actual is _MISSING or actual is None or actual > value
                    ):
                        return False
                    if operator == "$ne" and actual == value:
                        return False
                continue
            if expected is None:
                if actual is not _MISSING and actual is not None:
                    return False
            elif actual != expected:
                return False
        return True


class FakeDatabase:
    def __init__(self):
        self.collections = {
            "users": FakeCollection({"email_normalized"}),
            "password_reset_tokens": FakeCollection({"token_hash"}),
            "password_reset_rate_limits": FakeCollection(),
        }

    def __getitem__(self, name):
        return self.collections[name]


class PasswordResetRoutesTest(unittest.TestCase):
    def setUp(self):
        self.database = FakeDatabase()
        self.users = self.database["users"]
        self.tokens = self.database["password_reset_tokens"]
        self.app = Flask(__name__)
        self.app.secret_key = "password-reset-test-session-secret"
        self.app.config["TESTING"] = True
        self.app.register_blueprint(auth_blueprint)
        self.client = self.app.test_client()
        self.database_patcher = patch("auth.get_database", return_value=self.database)
        self.database_patcher.start()
        self.sender_patcher = patch("auth.send_email")
        self.send_email = self.sender_patcher.start()
        self.environment_patcher = patch.dict(
            "os.environ",
            {
                "FRONTEND_BASE_URL": "https://app.example.test",
                "FRONTEND_ORIGIN": "http://legacy.example.test",
                "FLASK_ENV": "production",
                "RESEND_API_KEY": "test-key-not-a-secret",
                "MAIL_FROM": "onboarding@resend.dev",
            },
        )
        self.environment_patcher.start()

    def tearDown(self):
        self.environment_patcher.stop()
        self.sender_patcher.stop()
        self.database_patcher.stop()

    def _add_user(self, email="asha@example.com"):
        user = {
            "name": "Asha Rao",
            "email": email,
            "email_normalized": email.strip().lower(),
            "password_hash": generate_password_hash("old-test-password"),
            "auth_version": 0,
            "email_verified": True,
            "created_at": datetime.now(timezone.utc),
        }
        return self.users.insert_one(user).inserted_id

    def _request_reset(self, email="asha@example.com", client=None):
        return (client or self.client).post(
            "/api/auth/password-reset/request",
            json={"email": email},
        )

    def _token_from_email(self):
        html_body = self.send_email.call_args.args[2]
        link = re.search(r'href="([^"]+)', html_body).group(1)
        return parse_qs(urlsplit(link).fragment)["token"][0], link

    def test_registered_and_unregistered_requests_have_the_same_response(self):
        self._add_user()

        registered = self._request_reset(" ASHA@example.com ")
        unregistered = self._request_reset("nobody@example.com")

        self.assertEqual(registered.status_code, 202)
        self.assertEqual(unregistered.status_code, 202)
        self.assertEqual(registered.json, unregistered.json)
        self.assertEqual(self.send_email.call_count, 1)
        self.assertIn("https://app.example.test/reset-password#token=", self._token_from_email()[1])

    def test_reset_token_is_hashed_expires_and_is_single_use(self):
        user_id = self._add_user()
        self._request_reset()
        token, _ = self._token_from_email()

        self.assertEqual(len(self.tokens.documents), 1)
        stored = self.tokens.documents[0]
        self.assertEqual(stored["user_id"], user_id)
        self.assertRegex(stored["token_hash"], r"^[0-9a-f]{64}$")
        self.assertNotIn(token, repr(stored))
        self.assertGreater(
            stored["expires_at"],
            datetime.now(timezone.utc) + timedelta(minutes=29),
        )
        self.assertIn("password_reset_expires_at_ttl", self.tokens.indexes)

        validation = self.client.post(
            "/api/auth/password-reset/validate",
            json={"token": token},
        )
        reset = self.client.post(
            "/api/auth/password-reset/confirm",
            json={"token": token, "new_password": "new-safe-password"},
        )
        reused = self.client.post(
            "/api/auth/password-reset/confirm",
            json={"token": token, "new_password": "another-safe-password"},
        )

        self.assertTrue(validation.json["valid"])
        self.assertEqual(reset.status_code, 200)
        self.assertEqual(reused.status_code, 400)
        self.assertTrue(
            check_password_hash(
                self.users.documents[0]["password_hash"],
                "new-safe-password",
            )
        )
        self.assertEqual(self.users.documents[0]["auth_version"], 1)

    def test_invalid_and_expired_tokens_cannot_reset_password(self):
        self._add_user()
        invalid = self.client.post(
            "/api/auth/password-reset/validate",
            json={"token": "invalid-reset-token-value"},
        )
        self.assertFalse(invalid.json["valid"])

        self._request_reset()
        token, _ = self._token_from_email()
        self.tokens.documents[0]["expires_at"] = (
            datetime.now(timezone.utc) - timedelta(seconds=1)
        )

        expired_validation = self.client.post(
            "/api/auth/password-reset/validate",
            json={"token": token},
        )
        expired_reset = self.client.post(
            "/api/auth/password-reset/confirm",
            json={"token": token, "new_password": "new-safe-password"},
        )

        self.assertFalse(expired_validation.json["valid"])
        self.assertEqual(expired_reset.status_code, 400)
        self.assertTrue(
            check_password_hash(
                self.users.documents[0]["password_hash"],
                "old-test-password",
            )
        )

    def test_email_failure_is_generic_and_removes_the_undelivered_token(self):
        self._add_user()
        self.send_email.side_effect = EmailDeliveryError(failure_type="timeout")

        with self.assertLogs(self.app.logger.name, level="WARNING") as logs:
            response = self._request_reset()

        self.assertEqual(response.status_code, 202)
        self.assertEqual(len(self.tokens.documents), 0)
        self.assertNotIn("test-key-not-a-secret", "\n".join(logs.output))
        self.assertNotIn("token", "\n".join(logs.output).lower())
        self.assertNotIn("password_reset_last_sent_at", self.users.documents[0])

    def test_request_rate_limit_is_ip_scoped_and_account_independent(self):
        statuses = [
            self._request_reset(f"unknown{index}@example.com").status_code
            for index in range(6)
        ]

        self.assertEqual(statuses[:5], [202] * 5)
        self.assertEqual(statuses[5], 429)
        self.assertIn(
            "password_reset_rate_limit_expires_at_ttl",
            self.database["password_reset_rate_limits"].indexes,
        )

    def test_password_reset_does_not_log_in_and_new_password_can_sign_in(self):
        user_id = self._add_user()
        with self.client.session_transaction() as browser_session:
            browser_session["user_id"] = str(user_id)
            browser_session["auth_version"] = 0

        self._request_reset()
        token, _ = self._token_from_email()
        reset = self.client.post(
            "/api/auth/password-reset/confirm",
            json={"token": token, "new_password": "new-safe-password"},
        )

        self.assertEqual(reset.status_code, 200)
        self.assertEqual(self.client.get("/api/auth/me").status_code, 401)
        login = self.client.post(
            "/api/auth/login",
            json={
                "email": "asha@example.com",
                "password": "new-safe-password",
            },
        )
        self.assertEqual(login.status_code, 200)
        self.assertEqual(self.client.get("/api/auth/me").status_code, 200)
