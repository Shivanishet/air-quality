import unittest
from unittest.mock import patch

import pandas as pd

from app import app


class HealthRecommendationsTest(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()
        with self.client.session_transaction() as browser_session:
            browser_session["user_id"] = "test-user"

    @staticmethod
    def live_data(aqi):
        return pd.DataFrame(
            [
                {
                    "time": pd.Timestamp("2026-11-28T12:00:00"),
                    "us_aqi": aqi,
                }
            ]
        )

    def request_recommendation(self, aqi, **profile):
        payload = {
            "activity": "walking",
            "age_group": "18_60",
            "respiratory_sensitivity": "none",
            "activity_level": "moderate",
            "duration_minutes": 30,
            **profile,
        }
        with patch("app.fetch_live_data", return_value=self.live_data(aqi)):
            return self.client.post("/api/recommendations", json=payload)

    def test_activity_type_changes_the_personalized_recommendation(self):
        walking = self.request_recommendation(80, activity="walking").json
        running = self.request_recommendation(80, activity="running").json
        cycling = self.request_recommendation(80, activity="cycling").json
        outdoor_work = self.request_recommendation(
            80, activity="outdoor_work"
        ).json

        self.assertIn("lower-intensity", walking["activity_suggestion"])
        self.assertIn("breathing rate", running["activity_suggestion"])
        self.assertIn("roadside exposure", cycling["activity_suggestion"])
        self.assertIn("prolonged exposure", outdoor_work["activity_suggestion"])

    def test_health_profile_and_duration_change_recommendations(self):
        baseline = self.request_recommendation(70).json
        older = self.request_recommendation(70, age_group="above_60").json
        asthma = self.request_recommendation(
            70, respiratory_sensitivity="asthma"
        ).json
        high_activity = self.request_recommendation(
            70, activity_level="high"
        ).json
        long_duration = self.request_recommendation(
            70, duration_minutes=120
        ).json

        self.assertLess(
            older["recommended_aqi_threshold"],
            baseline["recommended_aqi_threshold"],
        )
        self.assertLess(
            asthma["recommended_aqi_threshold"],
            baseline["recommended_aqi_threshold"],
        )
        self.assertLess(
            high_activity["recommended_aqi_threshold"],
            baseline["recommended_aqi_threshold"],
        )
        self.assertLess(
            long_duration["recommended_aqi_threshold"],
            baseline["recommended_aqi_threshold"],
        )
        self.assertTrue(
            any("asthma" in item.lower() for item in asthma["recommendations"])
        )
        self.assertTrue(
            any(
                "longer than one hour" in item.lower()
                for item in long_duration["recommendations"]
            )
        )

    def test_aqi_changes_alert_and_guidance(self):
        good = self.request_recommendation(40).json
        unhealthy = self.request_recommendation(180).json

        self.assertNotEqual(good["alert"], unhealthy["alert"])
        self.assertNotEqual(
            good["activity_suggestion"],
            unhealthy["activity_suggestion"],
        )

    def test_identical_inputs_return_identical_recommendations(self):
        first = self.request_recommendation(90).json
        second = self.request_recommendation(90).json

        self.assertEqual(first, second)

    def test_duration_must_be_a_whole_number_within_supported_range(self):
        for duration in [0, -1, 1.5, 1441, True, "unknown"]:
            with self.subTest(duration=duration):
                response = self.request_recommendation(
                    50, duration_minutes=duration
                )
                self.assertEqual(response.status_code, 400)


if __name__ == "__main__":
    unittest.main()
