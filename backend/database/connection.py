import os
from functools import lru_cache
from pathlib import Path
from urllib.parse import unquote, urlsplit

from dotenv import load_dotenv
from pymongo import MongoClient
from pymongo.database import Database


BACKEND_DIR = Path(__file__).resolve().parents[1]
DEFAULT_DB_NAME = "aiguard_db"
TEST_DB_NAME = "aiguard_test_db"

load_dotenv(BACKEND_DIR / ".env")


def _test_mode_enabled() -> bool:
    value = os.getenv("MONGODB_TEST_MODE", "").strip().lower()
    if not value:
        return False
    if value in {"1", "true", "yes", "on"}:
        return True
    if value in {"0", "false", "no", "off"}:
        return False
    raise RuntimeError("MONGODB_TEST_MODE must be a boolean value.")


def _database_in_uri(mongo_uri: str) -> str:
    try:
        parsed = urlsplit(mongo_uri)
        if parsed.scheme not in {"mongodb", "mongodb+srv"} or not parsed.hostname:
            raise ValueError
        database_name = unquote(parsed.path.lstrip("/"))
    except ValueError:
        raise RuntimeError("MONGODB_TEST_URI must be a valid MongoDB URI.") from None
    if "/" in database_name:
        raise RuntimeError("MONGODB_TEST_URI must target aiguard_test_db.")
    return database_name


def get_mongo_configuration() -> tuple[str, str]:
    if _test_mode_enabled():
        mongo_uri = os.getenv("MONGODB_TEST_URI", "").strip()
        if not mongo_uri:
            raise RuntimeError(
                "MONGODB_TEST_URI is required when MONGODB_TEST_MODE is enabled."
            )

        production_database_name = (
            os.getenv("MONGO_DB_NAME", DEFAULT_DB_NAME).strip() or DEFAULT_DB_NAME
        )
        if production_database_name == TEST_DB_NAME:
            raise RuntimeError(
                "The test database must differ from the configured production database."
            )
        uri_database_name = _database_in_uri(mongo_uri)
        if uri_database_name and uri_database_name != TEST_DB_NAME:
            raise RuntimeError("MONGODB_TEST_URI must target aiguard_test_db.")
        return mongo_uri, TEST_DB_NAME

    mongo_uri = os.getenv("MONGO_URI", "").strip()
    if not mongo_uri:
        raise RuntimeError("MONGO_URI is not configured.")
    database_name = os.getenv("MONGO_DB_NAME", DEFAULT_DB_NAME).strip()
    return mongo_uri, database_name or DEFAULT_DB_NAME


@lru_cache(maxsize=2)
def _cached_mongo_client(mongo_uri: str) -> MongoClient:
    return MongoClient(mongo_uri, serverSelectionTimeoutMS=5000)


def get_mongo_client() -> MongoClient:
    mongo_uri, _ = get_mongo_configuration()
    return _cached_mongo_client(mongo_uri)


def clear_mongo_client_cache() -> None:
    _cached_mongo_client.cache_clear()


def get_database() -> Database:
    mongo_uri, database_name = get_mongo_configuration()
    return _cached_mongo_client(mongo_uri)[database_name]


def check_database_connection() -> None:
    get_database().command("ping")
