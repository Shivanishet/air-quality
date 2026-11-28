import argparse
from contextlib import closing
from datetime import datetime, timezone
import logging
from pathlib import Path
import sqlite3
import sys

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from pymongo import ASCENDING
from pymongo.errors import DuplicateKeyError, PyMongoError

from auth import normalize_email
from database.connection import get_database


DEFAULT_SQLITE_PATH = BACKEND_DIR / "data" / "users.sqlite3"
MIGRATION_SOURCE = "sqlite_users_v1"
EMAIL_INDEX_NAME = "users_email_normalized_unique"
MIGRATION_INDEX_NAME = "users_sqlite_migration_id_unique"


class MigrationError(Exception):
    pass


def _readonly_uri(path):
    return path.resolve().as_uri() + "?mode=ro"


def _read_sqlite_users(path):
    with closing(sqlite3.connect(_readonly_uri(path), uri=True)) as connection:
        connection.row_factory = sqlite3.Row
        tables = {
            row[0]
            for row in connection.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table'"
            )
        }
        if "users" not in tables:
            raise MigrationError("SQLite users table was not found.")

        columns = {
            row[1] for row in connection.execute("PRAGMA table_info(users)")
        }
        required = {"id", "name", "email", "password_hash", "created_at"}
        if not required.issubset(columns):
            raise MigrationError("SQLite users table has an unsupported schema.")

        rows = connection.execute(
            "SELECT id, name, email, password_hash, created_at "
            "FROM users ORDER BY id"
        ).fetchall()

    users = []
    seen_emails = set()
    for row in rows:
        email = normalize_email(row["email"])
        if not email or email in seen_emails:
            raise MigrationError(
                "Duplicate or empty normalized email detected in SQLite."
            )
        seen_emails.add(email)

        password_hash = row["password_hash"]
        if not isinstance(password_hash, str) or not password_hash:
            raise MigrationError("A SQLite account has no password hash.")

        created_at = datetime.fromisoformat(row["created_at"])
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=timezone.utc)
        else:
            created_at = created_at.astimezone(timezone.utc)

        users.append(
            {
                "legacy_sqlite_id": row["id"],
                "name": row["name"],
                "email": email,
                "email_normalized": email,
                "password_hash": password_hash,
                "created_at": created_at,
                "last_login": None,
                "migration_source": MIGRATION_SOURCE,
            }
        )
    return users


def _verify_sqlite_backup(source_path, backup_path):
    with closing(
        sqlite3.connect(_readonly_uri(backup_path), uri=True)
    ) as connection:
        integrity = connection.execute("PRAGMA quick_check").fetchone()[0]
    if integrity != "ok":
        raise MigrationError("Existing SQLite backup failed its integrity check.")
    if _read_sqlite_users(source_path) != _read_sqlite_users(backup_path):
        raise MigrationError(
            "Existing SQLite backup does not match the source database."
        )


def ensure_sqlite_backup(source_path, backup_path):
    if not source_path.is_file():
        raise MigrationError("SQLite source database was not found.")

    if backup_path.exists():
        _verify_sqlite_backup(source_path, backup_path)
        return

    temporary_path = backup_path.with_name(backup_path.name + ".tmp")
    if temporary_path.exists():
        raise MigrationError("A temporary SQLite backup already exists.")

    try:
        with closing(
            sqlite3.connect(_readonly_uri(source_path), uri=True)
        ) as source:
            with closing(sqlite3.connect(temporary_path)) as destination:
                source.backup(destination)
        _verify_sqlite_backup(source_path, temporary_path)
        temporary_path.replace(backup_path)
    finally:
        if temporary_path.exists():
            temporary_path.unlink()


def _check_target_emails(collection, users):
    duplicates = collection.aggregate(
        [
            {"$match": {"email_normalized": {"$type": "string"}}},
            {
                "$project": {
                    "normalized_email": {
                        "$toLower": {
                            "$trim": {"input": "$email_normalized"}
                        }
                    }
                }
            },
            {
                "$group": {
                    "_id": "$normalized_email",
                    "count": {"$sum": 1},
                }
            },
            {"$match": {"count": {"$gt": 1}}},
            {"$limit": 1},
        ]
    )
    if next(iter(duplicates), None) is not None:
        raise MigrationError(
            "Duplicate normalized emails already exist in MongoDB."
        )

    if collection.count_documents(
        {
            "$or": [
                {"email_normalized": {"$exists": False}},
                {"email_normalized": {"$not": {"$type": "string"}}},
            ]
        }
    ):
        raise MigrationError(
            "MongoDB users collection contains records without a valid normalized email."
        )

    for user in users:
        existing = collection.find_one(
            {
                "$expr": {
                    "$eq": [
                        {
                            "$toLower": {
                                "$trim": {"input": "$email_normalized"}
                            }
                        },
                        user["email_normalized"],
                    ]
                }
            },
            {"migration_source": 1, "legacy_sqlite_id": 1},
        )
        if existing and existing.get("migration_source") == MIGRATION_SOURCE and (
            existing.get("legacy_sqlite_id") == user["legacy_sqlite_id"]
        ):
            continue
        if existing and (
            existing.get("migration_source") != MIGRATION_SOURCE
            or existing.get("legacy_sqlite_id") != user["legacy_sqlite_id"]
        ):
            continue


def _ensure_indexes(collection):
    collection.create_index(
        [("email_normalized", ASCENDING)],
        unique=True,
        name=EMAIL_INDEX_NAME,
    )
    collection.create_index(
        [
            ("migration_source", ASCENDING),
            ("legacy_sqlite_id", ASCENDING),
        ],
        unique=True,
        name=MIGRATION_INDEX_NAME,
        partialFilterExpression={
            "migration_source": MIGRATION_SOURCE,
            "legacy_sqlite_id": {"$exists": True},
        },
    )

    indexes = collection.index_information()
    email_index = indexes.get(EMAIL_INDEX_NAME)
    migration_index = indexes.get(MIGRATION_INDEX_NAME)
    if (
        not email_index
        or not email_index.get("unique")
        or email_index.get("key") != [("email_normalized", ASCENDING)]
    ):
        raise MigrationError("MongoDB normalized-email index verification failed.")
    if (
        not migration_index
        or not migration_index.get("unique")
        or migration_index.get("key")
        != [
            ("migration_source", ASCENDING),
            ("legacy_sqlite_id", ASCENDING),
        ]
    ):
        raise MigrationError("MongoDB migration index verification failed.")


def _matches_migrated_user(document, expected):
    fields_match = all(
        document.get(field) == expected[field]
        for field in (
            "legacy_sqlite_id",
            "name",
            "email",
            "email_normalized",
            "password_hash",
            "last_login",
            "migration_source",
        )
    )
    stored_created_at = document.get("created_at")
    expected_created_at = expected["created_at"]
    if isinstance(stored_created_at, datetime) and isinstance(
        expected_created_at, datetime
    ):
        if stored_created_at.tzinfo is None:
            stored_created_at = stored_created_at.replace(tzinfo=timezone.utc)
        if expected_created_at.tzinfo is None:
            expected_created_at = expected_created_at.replace(tzinfo=timezone.utc)
        timestamps_match = stored_created_at == expected_created_at
    else:
        timestamps_match = stored_created_at == expected_created_at
    return fields_match and timestamps_match


def migrate_users(collection, users):
    _check_target_emails(collection, users)
    _ensure_indexes(collection)

    inserted = 0
    skipped = 0
    for user in users:
        migration_record = collection.find_one(
            {
                "migration_source": MIGRATION_SOURCE,
                "legacy_sqlite_id": user["legacy_sqlite_id"],
            }
        )
        if migration_record is not None:
            if not _matches_migrated_user(migration_record, user):
                raise MigrationError(
                    "An existing migrated account does not match the SQLite record."
                )
            skipped += 1
            continue

        existing_email = collection.find_one(
            {
                "$expr": {
                    "$eq": [
                        {
                            "$toLower": {
                                "$trim": {"input": "$email_normalized"}
                            }
                        },
                        user["email_normalized"],
                    ]
                }
            },
            {"migration_source": 1, "legacy_sqlite_id": 1},
        )
        if existing_email is not None:
            skipped += 1
            continue

        try:
            collection.insert_one(user)
            inserted += 1
        except DuplicateKeyError:
            migration_record = collection.find_one(
                {
                    "migration_source": MIGRATION_SOURCE,
                    "legacy_sqlite_id": user["legacy_sqlite_id"],
                }
            )
            if migration_record is not None and _matches_migrated_user(
                migration_record, user
            ):
                skipped += 1
                continue
            existing_email = collection.find_one(
                {
                    "$expr": {
                        "$eq": [
                            {
                                "$toLower": {
                                    "$trim": {"input": "$email_normalized"}
                                }
                            },
                            user["email_normalized"],
                        ]
                    }
                },
                {"migration_source": 1, "legacy_sqlite_id": 1},
            )
            if existing_email is not None:
                skipped += 1
                continue
            raise

    verified = 0
    for user in users:
        migrated_user = collection.find_one(
            {
                "migration_source": MIGRATION_SOURCE,
                "legacy_sqlite_id": user["legacy_sqlite_id"],
            }
        )
        if migrated_user is not None:
            if not _matches_migrated_user(migrated_user, user):
                raise MigrationError("MongoDB account verification failed.")
            verified += 1

    if inserted + skipped != len(users):
        raise MigrationError("MongoDB import/skip count verification failed.")

    _ensure_indexes(collection)
    return inserted, skipped, verified


def main():
    parser = argparse.ArgumentParser(
        description="Migrate existing SQLite accounts to MongoDB."
    )
    parser.add_argument(
        "--sqlite-path",
        type=Path,
        default=DEFAULT_SQLITE_PATH,
        help="SQLite users database path.",
    )
    args = parser.parse_args()

    try:
        backup_path = args.sqlite_path.with_name(
            "users.sqlite3.pre-mongodb.bak"
        )
        ensure_sqlite_backup(args.sqlite_path, backup_path)
        users = _read_sqlite_users(args.sqlite_path)
        collection = get_database()["users"]
        inserted, skipped, verified = migrate_users(collection, users)
    except DuplicateKeyError:
        logging.error(
            "Migration stopped because a MongoDB unique-key conflict was detected."
        )
        return 1
    except (MigrationError, OSError, sqlite3.Error, PyMongoError, RuntimeError, ValueError) as error:
        logging.error(
            "Migration failed (%s). Account details were not logged.",
            type(error).__name__,
        )
        return 1

    print(
        "Migration verified: "
        f"inserted={inserted}, "
        f"skipped={skipped}, "
        f"verified_imported_accounts={verified}, "
        "normalized_email_unique_index=verified, "
        "password_hashes=preserved"
    )
    print(f"SQLite rollback backup: {backup_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
