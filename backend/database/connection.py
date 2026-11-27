import os
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv
from pymongo import MongoClient
from pymongo.database import Database


BACKEND_DIR = Path(__file__).resolve().parents[1]
DEFAULT_DB_NAME = "aiguard_db"

load_dotenv(BACKEND_DIR / ".env")


@lru_cache(maxsize=1)
def get_mongo_client() -> MongoClient:
    mongo_uri = os.getenv("MONGO_URI", "").strip()
    if not mongo_uri:
        raise RuntimeError("MONGO_URI is not configured.")

    return MongoClient(mongo_uri, serverSelectionTimeoutMS=5000)


def get_database() -> Database:
    database_name = os.getenv("MONGO_DB_NAME", DEFAULT_DB_NAME).strip()
    return get_mongo_client()[database_name or DEFAULT_DB_NAME]


def check_database_connection() -> None:
    get_database().command("ping")
