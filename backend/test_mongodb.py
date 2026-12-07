
from pymongo import MongoClient
from pymongo.errors import PyMongoError

from database.connection import get_mongo_configuration

mongo_uri, database_name = get_mongo_configuration()
client = MongoClient(mongo_uri, serverSelectionTimeoutMS=5000)
try:
    client[database_name].command("ping")

    print("SUCCESS: MongoDB connected!")
    print("Database:", database_name)

except (PyMongoError, RuntimeError) as error:
    print("FAILED: MongoDB connection unsuccessful.")
    print("Error type:", type(error).__name__)
    raise SystemExit(1) from None

finally:
    client.close()
