
import os
from dotenv import load_dotenv
from pymongo import MongoClient

# Load environment variables from backend/.env
load_dotenv()

MONGO_URI = os.getenv("MONGO_URI")
DB_NAME = os.getenv("MONGO_DB_NAME", "aiguard_db")

if not MONGO_URI:
    print("ERROR: MONGO_URI not found in .env")
    raise SystemExit(1)

client = MongoClient(
    MONGO_URI,
    serverSelectionTimeoutMS=5000
)

try:
    # Test MongoDB connectivity
    client.admin.command("ping")

    print("SUCCESS: MongoDB connected!")
    print("Database:", DB_NAME)

except Exception as error:
    print("FAILED: MongoDB connection unsuccessful.")
    print("Error type:", type(error).__name__)
    print("Details:", str(error))

finally:
    client.close()
