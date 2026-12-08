import unittest
from types import SimpleNamespace
from unittest.mock import patch

import pandas as pd

from app import app


class HealthRecommendationsTest(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()
        self.auth_patch = patch("app.is_current_session", return_value=True)
        self.auth_patch.start()
        with self.client.session_transaction() as browser_session:
            browser_session["user_id"] = "test-user"

    def tearDown(self):
        self.auth_patch.stop()

    @staticmethod
    def live_data(aqi):
        return pd.DataFrame(
            [
                {
                    "time": pd.Timestamp("2026-11-28T12:00:00"),
                    "us_aqi": aqi,
                    "pm2_5": 24.0,
                    "pm10": 30.0,
                    "carbon_monoxide": 100.0,
                    "nitrogen_dioxide": 10.0,
                    "sulphur_dioxide": 5.0,
                    "ozone": 40.0,
                }
            ]
        )

    def request_recommendation(self, aqi, saved_profile=None, **request_profile):
        payload = {
            "activity": "walking",
            "age_group": "18_60",
            "respiratory_sensitivity": "none",
            "activity_level": "moderate",
            "duration_minutes": 30,
            **request_profile,
        }
        saved_profile = saved_profile or {
            "full_name": "Test User",
            "exact_age": 35,
            "main_location": {"name": "Bengaluru"},
        }
        with (
            patch("app.fetch_live_data", return_value=self.live_data(aqi)),
            patch(
                "app.get_authenticated_preference_document",
                return_value={"health_profile": saved_profile},
            ),
        ):
            return self.client.post("/api/recommendations", json=payload)

    def test_activity_type_changes_the_personalized_recommendation(self):
        shared_inputs = {
            "duration_minutes": 75,
            "planned_date": "2026-12-10",
        }
        walking = self.request_recommendation(
            80, activity="walking", **shared_inputs
        ).json
        running = self.request_recommendation(
            80, activity="running", **shared_inputs
        ).json
        cycling = self.request_recommendation(
            80, activity="cycling", **shared_inputs
        ).json
        exercise = self.request_recommendation(
            80, activity="outdoor_exercise", **shared_inputs
        ).json

        self.assertIn("lower intensity", walking["activity_suggestion"])
        self.assertIn("breathing rate", running["activity_suggestion"])
        self.assertIn("roadside exposure", cycling["activity_suggestion"])
        self.assertIn("sustained exertion", exercise["activity_suggestion"])
        self.assertEqual(
            {
                walking["activity_characteristics"]["intensity"],
                running["activity_characteristics"]["intensity"],
                cycling["activity_characteristics"]["intensity"],
                exercise["activity_characteristics"]["intensity"],
            },
            {"light-to-moderate", "vigorous", "moderate-to-vigorous", "varies"},
        )
        self.assertEqual(
            {
                walking["recommended_aqi_threshold"],
                running["recommended_aqi_threshold"],
                cycling["recommended_aqi_threshold"],
                exercise["recommended_aqi_threshold"],
            },
            {100},
        )
        self.assertEqual(
            {walking["planned_date"], running["planned_date"], cycling["planned_date"], exercise["planned_date"]},
            {"2026-12-10"},
        )

    def test_jogging_and_outdoor_exercise_use_activity_specific_guidance(self):
        jogging = self.request_recommendation(80, activity="jogging").json
        exercise = self.request_recommendation(
            80, activity="outdoor_exercise"
        ).json

        self.assertIn("breathing rate", jogging["activity_suggestion"])
        self.assertIn("sustained exertion", exercise["activity_suggestion"])

    def test_custom_activity_gets_general_guidance_without_an_inferred_threshold(self):
        response = self.request_recommendation(
            80,
            activity="custom",
            custom_activity_name="  Gardening  ",
            duration_minutes=75.5,
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["custom_activity_name"], "Gardening")
        self.assertEqual(response.json["activity_duration_minutes"], 75.5)
        self.assertIsNone(response.json["recommended_aqi_threshold"])
        self.assertIn("cannot be classified", response.json["activity_suggestion"])
        self.assertIn(
            "75.5 minutes of Gardening",
            " ".join(response.json["recommendations"]),
        )
        self.assertIn(
            "No AQI planning boundary is inferred",
            response.json["planning_boundary_note"],
        )

    def test_custom_activity_uses_user_supplied_setting_and_intensity(self):
        outdoor = self.request_recommendation(
            80,
            activity="custom",
            custom_activity_name="Gardening",
            custom_activity_intensity="moderate",
            custom_activity_setting="outdoor",
        ).json
        indoor = self.request_recommendation(
            80,
            activity="custom",
            custom_activity_name="Stretching",
            custom_activity_intensity="light",
            custom_activity_setting="indoor",
        ).json

        self.assertEqual(outdoor["activity_characteristics"]["intensity"], "moderate")
        self.assertEqual(outdoor["recommended_aqi_threshold"], 100)
        self.assertIn("Gardening", outdoor["activity_suggestion"])
        self.assertIsNone(indoor["recommended_aqi_threshold"])
        self.assertIn("cannot assess indoor air quality", indoor["activity_suggestion"])

    def test_custom_activity_requires_a_reasonable_name(self):
        for name in ["", "   ", "x" * 81, None]:
            with self.subTest(name=name):
                response = self.request_recommendation(
                    50,
                    activity="custom",
                    custom_activity_name=name,
                )
                self.assertEqual(response.status_code, 400)

    def test_recommendation_preserves_valid_duration_minutes_exactly(self):
        for duration in [10, 20, 30, 35, 50, 65, 75, 90, 100, 120, 150, 35.5]:
            with self.subTest(duration=duration):
                response = self.request_recommendation(
                    50,
                    duration_minutes=duration,
                )
                self.assertEqual(response.status_code, 200)
                self.assertEqual(
                    response.json["activity_duration_minutes"],
                    duration,
                )

    def test_recommendation_accepts_and_returns_valid_planned_date(self):
        response = self.request_recommendation(
            50,
            planned_date="2026-11-29",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["planned_date"], "2026-11-29")

    def test_saved_health_profile_and_duration_change_guidance(self):
        baseline = self.request_recommendation(70).json
        older = self.request_recommendation(
            70, saved_profile={
                "full_name": "Test User",
                "exact_age": 70,
                "main_location": {"name": "Bengaluru"},
            },
        ).json
        asthma = self.request_recommendation(70, saved_profile={
            "full_name": "Test User",
            "exact_age": 35,
            "main_location": {"name": "Bengaluru"},
            "health_conditions": {"respiratory": ["asthma"]},
        }).json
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
        self.assertTrue(
            any("respiratory condition" in item.lower() for item in asthma["recommendations"])
        )
        self.assertEqual(
            long_duration["recommended_aqi_threshold"],
            baseline["recommended_aqi_threshold"],
        )
        self.assertTrue(
            any(
                "longer session" in item.lower()
                for item in long_duration["recommendations"]
            )
        )

    def test_health_risk_uses_saved_exposure_hours_when_minutes_are_missing(self):
        profile = {
            "full_name": "Test User",
            "exact_age": 35,
            "main_location": {"name": "Bengaluru"},
            "exposure_hours": 1.5,
        }
        with (
            patch("app.fetch_live_data", return_value=self.live_data(70)),
            patch(
                "app.get_authenticated_preference_document",
                return_value={"health_profile": profile},
            ),
        ):
            response = self.client.post("/api/health-risk")

        self.assertEqual(response.status_code, 200)
        self.assertTrue(any(
            "90 minutes of walking" in item
            for item in response.json["health_guidance"]["precautions"]
        ))

    def test_client_profile_cannot_override_the_authenticated_saved_profile(self):
        baseline_profile = {
            "full_name": "Test User",
            "exact_age": 35,
            "main_location": {"name": "Bengaluru"},
        }
        asthma_profile = {
            **baseline_profile,
            "health_conditions": {"respiratory": ["asthma"]},
        }
        baseline = self.request_recommendation(
            70,
            saved_profile=baseline_profile,
            health_profile={"health_conditions": {"respiratory": ["asthma"]}},
        ).json
        asthma = self.request_recommendation(
            70,
            saved_profile=asthma_profile,
        ).json
        legacy_age_only = self.request_recommendation(
            70,
            saved_profile={
                "full_name": "Test User",
                "age_group": "above_60",
                "main_location": {"name": "Bengaluru"},
            },
        ).json

        self.assertLess(
            asthma["recommended_aqi_threshold"],
            baseline["recommended_aqi_threshold"],
        )
        self.assertEqual(
            legacy_age_only["recommended_aqi_threshold"],
            baseline["recommended_aqi_threshold"],
        )
        self.assertNotEqual(
            asthma["recommendations"],
            baseline["recommendations"],
        )

    def test_chat_uses_saved_profile_instead_of_client_personal_context(self):
        saved_profile = {
            "full_name": "Test User",
            "exact_age": 35,
            "main_location": {"name": "Bengaluru"},
            "health_conditions": {"respiratory": ["asthma"]},
        }
        with (
            patch(
                "app.get_authenticated_preference_document",
                return_value={"health_profile": saved_profile},
            ),
            patch("app.generate_answer", return_value="general answer") as generate,
            patch("app._assistant_conversations_collection") as collection,
        ):
            collection.return_value.find_one.return_value = {}
            collection.return_value.update_one.return_value = SimpleNamespace(
                matched_count=1,
                upserted_id=None,
                acknowledged=True,
            )
            response = self.client.post("/api/ask", json={
                "question": "What precautions are relevant to asthma and pollution?",
                "personal_context": "client-injected false health details",
            })

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json["personalization"]["guidance_type"],
            "personalized",
        )
        context = generate.call_args.kwargs["personal_context"]
        self.assertIn("asthma", context)
        self.assertNotIn("client-injected", context)

    def test_relevant_pollutants_are_derived_from_the_saved_profile(self):
        saved_profile = {
            "full_name": "Test User",
            "exact_age": 35,
            "main_location": {"name": "Bengaluru"},
            "health_conditions": {"respiratory": ["asthma"]},
        }
        with patch(
            "app.get_authenticated_preference_document",
            return_value={"health_profile": saved_profile},
        ):
            response = self.client.get("/api/personalization/relevant-pollutants")

        self.assertEqual(response.status_code, 200)
        self.assertIn("pm2_5", response.json["pollutants"])
        self.assertEqual(response.json["guidance_type"], "personalized")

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

    def test_duration_must_be_positive_and_within_supported_range(self):
        for duration in [0, -1, 1441, True, "unknown"]:
            with self.subTest(duration=duration):
                response = self.request_recommendation(
                    50, duration_minutes=duration
                )
                self.assertEqual(response.status_code, 400)


if __name__ == "__main__":
    unittest.main()
