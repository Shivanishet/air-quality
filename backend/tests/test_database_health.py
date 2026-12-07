import unittest
from unittest.mock import MagicMock, patch

import pandas as pd

from app import app
from database.connection import check_database_connection, clear_mongo_client_cache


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

    def test_api_data_routes_require_a_session(self):
        response = self.client.get("/api/current")

        self.assertEqual(response.status_code, 401)

    def test_cors_preflight_is_not_blocked_by_session_guard(self):
        response = self.client.options("/api/health-risk")

        self.assertNotEqual(response.status_code, 401)

    def test_trends_without_matching_observations_returns_empty_structure(self):
        with self.client.session_transaction() as browser_session:
            browser_session["user_id"] = "test-user"

        dataset = pd.DataFrame(
            [
                {
                    "time": pd.Timestamp("2026-11-02 12:00:00"),
                    "us_aqi": 60,
                    "pm2_5": 12,
                    "pm10": 18,
                    "carbon_monoxide": 200,
                    "nitrogen_dioxide": 4,
                    "sulphur_dioxide": 3,
                    "ozone": 40,
                }
            ]
        )
        with patch("app.history_data", dataset):
            response = self.client.get(
                "/api/trends?start_date=2026-11-03&end_date=2026-11-04"
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["start_date"], "2026-11-03")
        self.assertEqual(response.json["end_date"], "2026-11-04")
        self.assertIsNone(response.json["summary"])
        self.assertEqual(response.json["daily_trends"], [])
        self.assertEqual(
            response.json["pollutant_averages"],
            {
                "pm2_5": None,
                "pm10": None,
                "carbon_monoxide": None,
                "nitrogen_dioxide": None,
                "sulphur_dioxide": None,
                "ozone": None,
            },
        )

    def test_trends_returns_date_filtered_aqi_statistics_and_pollutant_averages(self):
        with self.client.session_transaction() as browser_session:
            browser_session["user_id"] = "test-user"

        dataset = pd.DataFrame(
            [
                {
                    "time": pd.Timestamp("2026-11-02 12:00:00"),
                    "us_aqi": 40,
                    "pm2_5": 10,
                    "pm10": 20,
                    "carbon_monoxide": 100,
                    "nitrogen_dioxide": 4,
                    "sulphur_dioxide": 2,
                    "ozone": 30,
                },
                {
                    "time": pd.Timestamp("2026-11-02 13:00:00"),
                    "us_aqi": 80,
                    "pm2_5": 20,
                    "pm10": 40,
                    "carbon_monoxide": 200,
                    "nitrogen_dioxide": 8,
                    "sulphur_dioxide": 4,
                    "ozone": 50,
                },
                {
                    "time": pd.Timestamp("2026-11-03 14:00:00"),
                    "us_aqi": 20,
                    "pm2_5": 5,
                    "pm10": 10,
                    "carbon_monoxide": 50,
                    "nitrogen_dioxide": 2,
                    "sulphur_dioxide": 1,
                    "ozone": 20,
                },
            ]
        )
        with patch("app.history_data", dataset):
            response = self.client.get(
                "/api/trends?start_date=2026-11-02&end_date=2026-11-02"
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["summary"]["average_aqi"], 60)
        self.assertEqual(response.json["summary"]["highest_aqi"], 80)
        self.assertEqual(response.json["summary"]["lowest_aqi"], 40)
        self.assertEqual(response.json["summary"]["total_readings"], 2)
        self.assertEqual(response.json["daily_trends"][0]["maximum_aqi"], 80)
        self.assertEqual(response.json["daily_trends"][0]["minimum_aqi"], 40)
        self.assertEqual(response.json["pollutant_averages"]["pm2_5"], 15)
        self.assertEqual(response.json["pollutant_averages"]["pm10"], 30)
        self.assertEqual(
            response.json["pollutant_averages"]["nitrogen_dioxide"], 6
        )


class DatabaseConnectionTest(unittest.TestCase):
    def tearDown(self):
        clear_mongo_client_cache()

    @patch.dict(
        "os.environ",
        {
            "MONGO_URI": "mongodb://example.invalid",
            "MONGO_DB_NAME": "aiguard_db",
            "MONGODB_TEST_MODE": "false",
        },
    )
    @patch("database.connection.MongoClient")
    def test_connection_pings_configured_database(self, mongo_client):
        database = MagicMock()
        mongo_client.return_value.__getitem__.return_value = database

        clear_mongo_client_cache()
        check_database_connection()

        mongo_client.assert_called_once_with(
            "mongodb://example.invalid",
            serverSelectionTimeoutMS=5000,
        )
        mongo_client.return_value.__getitem__.assert_called_once_with("aiguard_db")
        database.command.assert_called_once_with("ping")
