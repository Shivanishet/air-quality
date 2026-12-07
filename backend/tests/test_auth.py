from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path
import sqlite3
import tempfile
import unittest
from types import SimpleNamespace
from contextlib import closing
from unittest.mock import patch

from bson import ObjectId
from flask import Flask
from pymongo.errors import DuplicateKeyError
from werkzeug.security import check_password_hash, generate_password_hash

import auth
from auth import auth_blueprint
from scripts.migrate_sqlite_users_to_mongodb import (
    MIGRATION_SOURCE,
    MigrationError,
    _read_sqlite_users,
    ensure_sqlite_backup,
    migrate_users,
)


class FakeUsersCollection:
    def __init__(self):
        self.documents = []
        self.indexes = {}

    def create_index(self, keys, **options):
        name = options["name"]
        self.indexes[name] = {
            "key": keys if isinstance(keys, list) else [(keys, 1)],
            "unique": options.get("unique", False),
        }
        return name

    def index_information(self):
        return deepcopy(self.indexes)

    def insert_one(self, document):
        if any(
            item.get("email_normalized") == document.get("email_normalized")
            for item in self.documents
        ):
            raise DuplicateKeyError("duplicate key")
        inserted = deepcopy(document)
        inserted["_id"] = ObjectId()
        self.documents.append(inserted)
        return SimpleNamespace(inserted_id=inserted["_id"])

    def find_one(self, query, projection=None):
        for document in self.documents:
            if "$expr" in query:
                expression = query["$expr"]["$eq"]
                email = expression[1]
                current_email = document.get("email_normalized", "")
                if isinstance(current_email, str) and current_email.strip().lower() == email:
                    return deepcopy(document)
            if all(document.get(key) == value for key, value in query.items()):
                return deepcopy(document)
        return None

    def update_one(self, query, update, upsert=False):
        document = self.find_one(query)
        if document is not None:
            if "$set" in update:
                document.update(update["$set"])
                self._replace(document)
            return SimpleNamespace(upserted_id=None, matched_count=1)

        if not upsert:
            return SimpleNamespace(upserted_id=None, matched_count=0)

        inserted = deepcopy(update["$setOnInsert"])
        if any(
            item.get("email_normalized") == inserted.get("email_normalized")
            for item in self.documents
        ):
            raise DuplicateKeyError("duplicate key")
        inserted["_id"] = ObjectId()
        self.documents.append(inserted)
        return SimpleNamespace(upserted_id=inserted["_id"], matched_count=0)

    def count_documents(self, query):
        if "$or" in query:
            return sum(
                "email_normalized" not in document
                or not isinstance(document.get("email_normalized"), str)
                for document in self.documents
            )
        if "email_normalized" in query:
            condition = query["email_normalized"]
            if isinstance(condition, dict) and "$exists" in condition:
                return sum(
                    ("email_normalized" in document) == condition["$exists"]
                    for document in self.documents
                )
        return sum(
            all(document.get(key) == value for key, value in query.items())
            for document in self.documents
        )

    def aggregate(self, pipeline):
        counts = {}
        for document in self.documents:
            email = document.get("email_normalized")
            if isinstance(email, str):
                email = email.strip().lower()
                counts[email] = counts.get(email, 0) + 1
        return [
            {"_id": email, "count": count}
            for email, count in counts.items()
            if count > 1
        ][:1]

    def _replace(self, updated):
        for index, document in enumerate(self.documents):
            if document["_id"] == updated["_id"]:
                self.documents[index] = deepcopy(updated)
                return


class FakeDatabase:
    def __init__(self, users):
        self.users = users

    def __getitem__(self, name):
        if name != "users":
            raise KeyError(name)
        return self.users


class AuthRoutesTest(unittest.TestCase):
    def setUp(self):
        self.users = FakeUsersCollection()
        self.app = Flask(__name__)
        self.app.secret_key = "test-session-secret"
        self.app.config["SESSION_COOKIE_HTTPONLY"] = True
        self.app.register_blueprint(auth_blueprint)
        self.client = self.app.test_client()
        self.database_patcher = patch(
            "auth.get_database",
            return_value=FakeDatabase(self.users),
        )
        self.database_patcher.start()
        self.email_patcher = patch("auth.send_email")
        self.email_patcher.start()

    def tearDown(self):
        self.email_patcher.stop()
        self.database_patcher.stop()

    def test_signup_login_me_and_logout(self):
        password = "safe-test-password"
        signup = self.client.post(
            "/api/auth/signup",
            json={
                "name": "Asha Rao",
                "email": "ASHA@example.com",
                "password": password,
            },
        )
        self.assertEqual(signup.status_code, 201)
        self.assertEqual(signup.json["user"]["email"], "asha@example.com")
        self.assertNotIn("password_hash", signup.json["user"])
        self.assertNotIn("password", signup.json["user"])
        self.assertEqual(len(self.users.documents), 1)

        stored_user = self.users.documents[0]
        self.assertTrue(check_password_hash(stored_user["password_hash"], password))
        self.assertEqual(stored_user["email_normalized"], "asha@example.com")
        self.assertIsNotNone(stored_user["created_at"])
        self.assertIsNotNone(stored_user["last_login"])

        me = self.client.get("/api/auth/me")
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.json["user"]["id"], str(stored_user["_id"]))
        self.assertEqual(self.client.get("/api/auth/session").status_code, 200)

        self.assertEqual(self.client.post("/api/auth/logout").status_code, 200)
        self.assertEqual(self.client.get("/api/auth/me").status_code, 401)

        login = self.client.post(
            "/api/auth/login",
            json={"email": "asha@example.com", "password": password},
        )
        self.assertEqual(login.status_code, 200)
        self.assertEqual(login.json["user"]["name"], "Asha Rao")
        self.assertNotIn("password_hash", login.json["user"])
        self.assertIsNotNone(self.users.documents[0]["last_login"])

    def test_duplicate_email_and_invalid_password_are_rejected(self):
        payload = {
            "name": "Asha Rao",
            "email": "asha@example.com",
            "password": "safe-test-password",
        }
        self.assertEqual(self.client.post("/api/auth/signup", json=payload).status_code, 201)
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

    def test_session_does_not_expose_a_deleted_or_other_users_account(self):
        self.client.post(
            "/api/auth/signup",
            json={
                "name": "Asha Rao",
                "email": "asha@example.com",
                "password": "safe-test-password",
            },
        )
        user_id = self.users.documents[0]["_id"]
        self.users.documents.clear()
        self.users.documents.append(
            {
                "_id": ObjectId(),
                "name": "Another User",
                "email": "other@example.com",
                "email_normalized": "other@example.com",
                "password_hash": generate_password_hash("other-user-password"),
                "created_at": datetime.now(timezone.utc),
                "last_login": None,
            }
        )
        self.assertEqual(self.client.get("/api/auth/me").status_code, 401)
        self.assertIsInstance(user_id, ObjectId)

    def test_existing_migrated_scrypt_hash_authenticates_without_changing_hash(self):
        password = "migration-test-password"
        password_hash = generate_password_hash(password)
        created_at = datetime(2026, 1, 1, tzinfo=timezone.utc)
        migrated_user = {
            "legacy_sqlite_id": 1,
            "name": "Migration Test",
            "email": "migration@example.com",
            "email_normalized": "migration@example.com",
            "password_hash": password_hash,
            "created_at": created_at,
            "last_login": None,
            "migration_source": MIGRATION_SOURCE,
        }

        inserted, skipped, verified = migrate_users(self.users, [migrated_user])
        self.assertEqual((inserted, skipped, verified), (1, 0, 1))
        self.assertEqual(
            self.users.documents[0]["password_hash"],
            password_hash,
        )

        response = self.client.post(
            "/api/auth/login",
            json={"email": "migration@example.com", "password": password},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            self.users.documents[0]["password_hash"],
            password_hash,
        )


class SQLiteMigrationSafetyTest(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.database_path = Path(self.temp_dir.name) / "users.sqlite3"
        with closing(sqlite3.connect(self.database_path)) as connection:
            with connection:
                connection.execute(
                    """
                    CREATE TABLE users (
                        id INTEGER PRIMARY KEY,
                        name TEXT NOT NULL,
                        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                        password_hash TEXT NOT NULL,
                        created_at TEXT NOT NULL
                    )
                    """
                )
                connection.execute(
                    "INSERT INTO users VALUES (?, ?, ?, ?, ?)",
                    (
                        1,
                        "Migration Test",
                        "Migration@Example.com",
                        generate_password_hash("migration-test-password"),
                        "2026-01-01 00:00:00",
                    ),
                )

    def tearDown(self):
        self.temp_dir.cleanup()

    def test_backup_is_verified_and_source_remains_unchanged(self):
        original_bytes = self.database_path.read_bytes()
        backup_path = self.database_path.with_name("users.sqlite3.pre-mongodb.bak")
        ensure_sqlite_backup(self.database_path, backup_path)

        self.assertTrue(backup_path.is_file())
        self.assertEqual(self.database_path.read_bytes(), original_bytes)
        self.assertEqual(_read_sqlite_users(self.database_path), _read_sqlite_users(backup_path))

    def test_duplicate_normalized_emails_are_rejected(self):
        with closing(sqlite3.connect(self.database_path)) as connection:
            with connection:
                connection.execute(
                    "INSERT INTO users VALUES (?, ?, ?, ?, ?)",
                    (
                        2,
                        "Duplicate",
                        "migration@example.COM ",
                        generate_password_hash("another-test-password"),
                        "2026-01-02 00:00:00",
                    ),
                )

        with self.assertRaisesRegex(MigrationError, "Duplicate or empty normalized email"):
            _read_sqlite_users(self.database_path)

    def test_migration_is_idempotent_and_preserves_password_hash(self):
        users = _read_sqlite_users(self.database_path)
        collection = FakeUsersCollection()
        first = migrate_users(collection, users)
        second = migrate_users(collection, users)

        self.assertEqual(first, (1, 0, 1))
        self.assertEqual(second, (0, 1, 1))
        self.assertEqual(len(collection.documents), 1)
        self.assertEqual(
            collection.documents[0]["password_hash"],
            users[0]["password_hash"],
        )

    def test_existing_mongodb_account_is_skipped_without_overwrite(self):
        users = _read_sqlite_users(self.database_path)
        collection = FakeUsersCollection()
        existing = {
            "name": "Existing Atlas User",
            "email": users[0]["email"],
            "email_normalized": users[0]["email_normalized"],
            "password_hash": generate_password_hash("atlas-user-password"),
            "created_at": datetime(2025, 1, 1, tzinfo=timezone.utc),
            "last_login": None,
        }
        collection.insert_one(existing)
        original = deepcopy(collection.documents[0])

        result = migrate_users(collection, users)

        self.assertEqual(result, (0, 1, 0))
        self.assertEqual(collection.documents[0], original)


if __name__ == "__main__":
    unittest.main()
