import unittest
from unittest.mock import MagicMock, patch

from app import app
from database.connection import check_database_connection, get_mongo_client


class DatabaseHealthTest(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    @patch("app.check_database_connection")
    def test_database_health_is_public_and_reports_connected(self, check_connection):
        response = self.client.get("/api/database/health")

        check_connection.assert_called_once_with()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json,
            {"status": "healthy", "database": "connected"},
        )

    @patch(
        "app.check_database_connection",
        side_effect=RuntimeError("MONGO_URI is not configured."),
    )
    def test_database_health_reports_failure_without_details(self, check_connection):
        response = self.client.get("/api/database/health")

        check_connection.assert_called_once_with()
        self.assertEqual(response.status_code, 503)
        self.assertEqual(
            response.json,
            {"status": "unavailable", "database": "disconnected"},
        )
        self.assertNotIn(b"MONGO_URI", response.data)


class DatabaseConnectionTest(unittest.TestCase):
    def tearDown(self):
        get_mongo_client.cache_clear()

    @patch.dict(
        "os.environ",
        {
            "MONGO_URI": "mongodb://example.invalid",
            "MONGO_DB_NAME": "aiguard_db",
        },
    )
    @patch("database.connection.MongoClient")
    def test_connection_pings_configured_database(self, mongo_client):
        database = MagicMock()
        mongo_client.return_value.__getitem__.return_value = database

        get_mongo_client.cache_clear()
        check_database_connection()

        mongo_client.assert_called_once_with(
            "mongodb://example.invalid",
            serverSelectionTimeoutMS=5000,
        )
        mongo_client.return_value.__getitem__.assert_called_once_with("aiguard_db")
        database.command.assert_called_once_with("ping")
