import unittest
from datetime import datetime, timezone

from bson import ObjectId

from services.aqi_report_worker import (
    _build_report,
    _interval_seconds,
    _selected_location,
)


class AqiReportWorkerTests(unittest.TestCase):
    def test_saved_location_is_location_specific(self):
        location = _selected_location({
            "air_quality_location": {
                "name": "Pune",
                "admin1": "Maharashtra",
                "country": "India",
                "latitude": 18.5204,
                "longitude": 73.8567,
                "timezone": "Asia/Kolkata",
            }
        })
        self.assertEqual(location["name"], "Pune")
        self.assertEqual(location["latitude"], 18.5204)

    def test_report_labels_us_aqi_and_missing_pollutants(self):
        location = {
            "name": "Pune",
            "admin1": "Maharashtra",
            "country": "India",
            "latitude": 18.5204,
            "longitude": 73.8567,
            "timezone": "Asia/Kolkata",
        }
        reading = {
            "us_aqi": 125,
            "timestamp": "2026-12-09T12:00",
            "timezone": "Asia/Kolkata",
            "data_source": "Open-Meteo Air Quality API",
            "pollutants": {"pm2_5": 42.5},
        }
        subject, html_body, text_body = _build_report(location, reading, {})
        self.assertIn("US AQI", html_body)
        self.assertIn("125", html_body)
        self.assertIn("PM10:", text_body)
        self.assertIn("Unavailable", text_body)
        self.assertIn("Pune", html_body)
        self.assertIn("Three-Hour AQI Report", subject)

    def test_production_report_interval_is_three_hours(self):
        import os
        old = os.environ.pop("AQI_REPORT_INTERVAL_SECONDS", None)
        try:
            self.assertEqual(_interval_seconds(), 10800)
        finally:
            if old is not None:
                os.environ["AQI_REPORT_INTERVAL_SECONDS"] = old


if __name__ == "__main__":
    unittest.main()
