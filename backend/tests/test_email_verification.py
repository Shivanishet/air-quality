from copy import deepcopy
from datetime import datetime, timedelta, timezone
import html
import os
import re
import unittest
from types import SimpleNamespace
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from bson import ObjectId
from flask import Flask
from pymongo.errors import DuplicateKeyError
from werkzeug.security import generate_password_hash

from auth import auth_blueprint
from services.email_service import (
    EmailDeliveryError,
    EmailNotificationsDisabledError,
    send_notification_email,
)


_MISSING = object()


class FakeUsersCollection:
    def __init__(self):
        self.documents = []
        self.indexes = {}

    def create_index(self, keys, **options):
        name = options["name"]
        self.indexes[name] = {
            "key": keys if isinstance(keys, list) else [(keys, 1)],
            "unique": options.get("unique", False),
            "sparse": options.get("sparse", False),
        }
        return name

    def insert_one(self, document):
        if any(
            item.get("email_normalized") == document.get("email_normalized")
            for item in self.documents
        ):
            raise DuplicateKeyError("duplicate email")
        inserted = deepcopy(document)
        inserted["_id"] = ObjectId()
        self.documents.append(inserted)
        return SimpleNamespace(inserted_id=inserted["_id"])

    def find_one(self, query, projection=None):
        for document in self.documents:
            if self._matches(document, query):
                return deepcopy(document)
        return None

    def update_one(self, query, update):
        for document in self.documents:
            if not self._matches(document, query):
                continue
            new_values = update.get("$set", {})
            new_email = new_values.get("email_normalized")
            if new_email and any(
                item["_id"] != document["_id"]
                and item.get("email_normalized") == new_email
                for item in self.documents
            ):
                raise DuplicateKeyError("duplicate email")

            before = deepcopy(document)
            document.update(deepcopy(new_values))
            for field in update.get("$unset", {}):
                document.pop(field, None)
            return SimpleNamespace(
                matched_count=1,
                modified_count=int(document != before),
            )
        return SimpleNamespace(matched_count=0, modified_count=0)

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
                    if operator == "$ne" and actual == value:
                        return False
                    if operator == "$gt" and (
                        actual is _MISSING or actual is None or actual <= value
                    ):
                        return False
                continue
            if expected is None:
                if actual is not _MISSING and actual is not None:
                    return False
            elif actual != expected:
                return False
        return True


class FakeDatabase:
    def __init__(self, users):
        self.users = users

    def __getitem__(self, name):
        if name != "users":
            raise KeyError(name)
        return self.users


class EmailVerificationRoutesTest(unittest.TestCase):
    def setUp(self):
        self.users = FakeUsersCollection()
        self.database = FakeDatabase(self.users)
        self.app = Flask(__name__)
        self.app.secret_key = "test-session-secret"
        self.app.register_blueprint(auth_blueprint)
        self.client = self.app.test_client()
        self.database_patcher = patch("auth.get_database", return_value=self.database)
        self.database_patcher.start()
        self.sender_patcher = patch("auth.send_email")
        self.send_email = self.sender_patcher.start()
        self.environment_patcher = patch.dict(
            os.environ,
            {
                "FRONTEND_ORIGIN": "http://localhost:5173",
                "RESEND_API_KEY": "test-key-not-a-secret",
                "MAIL_FROM": "onboarding@resend.dev",
            },
        )
        self.environment_patcher.start()

    def tearDown(self):
        self.environment_patcher.stop()
        self.sender_patcher.stop()
        self.database_patcher.stop()

    def _signup(self, email="asha@example.com"):
        response = self.client.post(
            "/api/auth/signup",
            json={
                "name": "Asha Rao",
                "email": email,
                "password": "safe-test-password",
            },
        )
        self.assertEqual(response.status_code, 201)
        html_body = self.send_email.call_args.args[2]
        match = re.search(r'href="([^"]+)', html_body)
        self.assertIsNotNone(match)
        link = urlsplit(html.unescape(match.group(1)))
        return response, parse_qs(link.query)["token"][0]

    def test_signup_sends_hashed_token_and_keeps_account_accessible(self):
        response, token = self._signup()
        stored_user = self.users.documents[0]

        self.assertFalse(response.json["user"]["email_verified"])
        self.assertNotIn("email_verification_token_hash", response.json["user"])
        self.assertEqual(response.json["verification_email"]["status"], "accepted")
        self.assertIn(
            "inbox delivery is not confirmed",
            response.json["verification_email"]["message"],
        )
        self.assertNotIn(token, repr(stored_user))
        self.assertRegex(stored_user["email_verification_token_hash"], r"^[0-9a-f]{64}$")
        self.assertEqual(stored_user["email"], "asha@example.com")
        self.assertEqual(self.send_email.call_args.args[0], "asha@example.com")
        self.assertEqual(
            parse_qs(urlsplit(self.send_email.call_args.args[2].split('href="')[1].split('"')[0]).query)["token"][0],
            token,
        )
        self.assertEqual(self.client.get("/api/auth/me").status_code, 200)

    def test_valid_token_verifies_email_and_cannot_be_reused(self):
        _, token = self._signup()

        verified = self.client.post("/api/auth/verify-email", json={"token": token})
        reused = self.client.post("/api/auth/verify-email", json={"token": token})

        self.assertEqual(verified.status_code, 200)
        self.assertTrue(verified.json["email_verified"])
        self.assertNotIn(token, verified.get_data(as_text=True))
        self.assertEqual(reused.status_code, 400)
        self.assertNotIn("token", reused.get_data(as_text=True).lower())
        self.assertTrue(self.users.documents[0]["email_verified"])
        self.assertNotIn("email_verification_token_hash", self.users.documents[0])

    def test_invalid_and_expired_tokens_are_rejected(self):
        _, token = self._signup()
        invalid = self.client.post(
            "/api/auth/verify-email",
            json={"token": "invalid-verification-token"},
        )
        self.assertEqual(invalid.status_code, 400)

        self.users.documents[0]["email_verification_expires_at"] = (
            datetime.now(timezone.utc) - timedelta(seconds=1)
        )
        expired = self.client.post("/api/auth/verify-email", json={"token": token})
        self.assertEqual(expired.status_code, 400)
        self.assertNotIn(
            "email_verification_token_hash",
            self.users.documents[0],
        )

    def test_resend_is_rate_limited_and_replaces_the_old_token(self):
        _, first_token = self._signup()
        limited = self.client.post("/api/auth/verification/resend")
        self.assertEqual(limited.status_code, 429)
        self.assertGreater(limited.json["retry_after_seconds"], 0)
        self.assertEqual(self.send_email.call_count, 1)

        self.users.documents[0]["email_verification_last_sent_at"] = (
            datetime.now(timezone.utc) - timedelta(minutes=2)
        )
        resent = self.client.post("/api/auth/verification/resend")
        self.assertEqual(resent.status_code, 200)
        self.assertEqual(resent.json["email_status"], "accepted")
        self.assertIn("inbox delivery is not confirmed", resent.json["message"])
        self.assertNotIn(first_token, repr(self.users.documents[0]))
        new_html = self.send_email.call_args.args[2]
        new_link = urlsplit(html.unescape(re.search(r'href="([^"]+)', new_html).group(1)))
        second_token = parse_qs(new_link.query)["token"][0]
        self.assertNotEqual(first_token, second_token)
        self.assertEqual(
            self.client.post(
                "/api/auth/verify-email",
                json={"token": first_token},
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.post(
                "/api/auth/verify-email",
                json={"token": second_token},
            ).status_code,
            200,
        )

    def test_resend_provider_rejection_returns_error_not_success(self):
        self._signup()
        self.send_email.reset_mock()
        self.send_email.side_effect = EmailDeliveryError(
            failure_type="provider_rejected",
            provider_status=422,
        )
        self.users.documents[0]["email_verification_last_sent_at"] = (
            datetime.now(timezone.utc) - timedelta(minutes=2)
        )

        response = self.client.post("/api/auth/verification/resend")

        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json["email_status"], "not_accepted")
        self.assertIn("rejected", response.json["error"])
        self.assertNotIn("sent", response.json["error"].lower())
        self.send_email.assert_called_once()

    def test_resend_timeout_returns_gateway_timeout(self):
        self._signup()
        self.send_email.reset_mock()
        self.send_email.side_effect = EmailDeliveryError(
            failure_type="timeout",
        )
        self.users.documents[0]["email_verification_last_sent_at"] = (
            datetime.now(timezone.utc) - timedelta(minutes=2)
        )

        response = self.client.post("/api/auth/verification/resend")

        self.assertEqual(response.status_code, 504)
        self.assertIn("timed out", response.json["error"])
        self.send_email.assert_called_once()

    def test_changing_email_requires_verification_of_new_address(self):
        _, old_token = self._signup()
        self.users.documents[0]["email_verification_last_sent_at"] = (
            datetime.now(timezone.utc) - timedelta(minutes=2)
        )
        changed = self.client.put(
            "/api/auth/email",
            json={
                "email": "NEW@example.com",
                "password": "safe-test-password",
            },
        )

        self.assertEqual(changed.status_code, 200)
        self.assertEqual(changed.json["user"]["email"], "new@example.com")
        self.assertFalse(changed.json["user"]["email_verified"])
        self.assertEqual(self.users.documents[0]["email_normalized"], "new@example.com")
        self.assertEqual(
            self.client.post(
                "/api/auth/verify-email",
                json={"token": old_token},
            ).status_code,
            400,
        )
        new_html = self.send_email.call_args.args[2]
        new_link = urlsplit(html.unescape(re.search(r'href="([^"]+)', new_html).group(1)))
        new_token = parse_qs(new_link.query)["token"][0]
        self.assertEqual(
            self.client.post(
                "/api/auth/verify-email",
                json={"token": new_token},
            ).status_code,
            200,
        )

    def test_email_notifications_require_verified_account(self):
        self._signup()
        user = self.users.documents[0]
        with (
            patch("database.connection.get_database", return_value=self.database),
            patch("services.email_service.send_email") as notification_sender,
        ):
            with self.assertRaises(EmailNotificationsDisabledError):
                send_notification_email(
                    user["_id"],
                    "Notification",
                    "<p>Message</p>",
                )
            notification_sender.assert_not_called()

            user["email_verified"] = True
            result = send_notification_email(
                user["_id"],
                "Notification",
                "<p>Message</p>",
            )

        notification_sender.assert_called_once_with(
            "asha@example.com",
            "Notification",
            "<p>Message</p>",
            None,
        )
        self.assertEqual(result, notification_sender.return_value)

    def test_signup_remains_available_when_resend_delivery_fails(self):
        self.send_email.side_effect = EmailDeliveryError("Email delivery failed.")

        response = self.client.post(
            "/api/auth/signup",
            json={
                "name": "Asha Rao",
                "email": "asha@example.com",
                "password": "safe-test-password",
            },
        )

        self.assertEqual(response.status_code, 201)
        self.assertFalse(response.json["user"]["email_verified"])
        self.assertEqual(
            response.json["verification_email"]["status"],
            "not_accepted",
        )
        self.assertEqual(self.client.get("/api/auth/me").status_code, 200)

    def test_email_change_requires_current_password_and_rejects_duplicate(self):
        self._signup()
        invalid_password = self.client.put(
            "/api/auth/email",
            json={"email": "new@example.com", "password": "incorrect"},
        )
        self.assertEqual(invalid_password.status_code, 401)

        self.users.documents[0]["email_verification_last_sent_at"] = (
            datetime.now(timezone.utc) - timedelta(minutes=2)
        )
        other_user = {
            "_id": ObjectId(),
            "name": "Other User",
            "email": "other@example.com",
            "email_normalized": "other@example.com",
            "password_hash": generate_password_hash("other-password"),
            "email_verified": True,
        }
        self.users.documents.append(other_user)
        duplicate = self.client.put(
            "/api/auth/email",
            json={
                "email": "other@example.com",
                "password": "safe-test-password",
            },
        )
        self.assertEqual(duplicate.status_code, 409)
