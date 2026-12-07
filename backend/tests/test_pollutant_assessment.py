import unittest

import pandas as pd

from services.pollutant_assessment import (
    build_live_pollutant_assessments,
    build_pollutant_assessment,
)


class PollutantAssessmentTest(unittest.TestCase):
    def test_missing_value_is_unavailable(self):
        result = build_pollutant_assessment("pm2_5", None)
        self.assertEqual(result["level"], "Assessment unavailable")
        self.assertEqual(result["measured_value"], None)

    def test_pm25_boundary_uses_24_hour_average(self):
        recent = pd.DataFrame({
            "pm2_5": [9.0] * 24,
            "pm10": [54.0] * 24,
            "nitrogen_dioxide": [99.64] * 24,
            "sulphur_dioxide": [91.7] * 24,
            "carbon_monoxide": [5038.0] * 24,
            "ozone": [106.1] * 24,
        })
        assessments = build_live_pollutant_assessments(recent)
        self.assertEqual(assessments["pm2_5"]["level"], "Low")
        self.assertEqual(assessments["pm10"]["level"], "Low")
        self.assertEqual(assessments["nitrogen_dioxide"]["level"], "Low")
        self.assertIn("24-hour rolling average", assessments["pm2_5"]["averaging_period"])

    def test_live_hourly_data_requiring_more_history_is_unavailable(self):
        recent = pd.DataFrame({
            "pm2_5": [8.0] * 12,
            "pm10": [20.0] * 12,
            "nitrogen_dioxide": [40.0] * 12,
            "sulphur_dioxide": [30.0] * 12,
            "carbon_monoxide": [100.0] * 12,
            "ozone": [50.0] * 12,
        })
        assessments = build_live_pollutant_assessments(recent)
        self.assertEqual(assessments["pm2_5"]["level"], "Assessment unavailable")
        self.assertIn("24 hours", assessments["pm2_5"]["reason"])

    def test_next_boundaries_move_to_moderate(self):
        pm25 = build_pollutant_assessment("pm2_5", 9.01)
        pm10 = build_pollutant_assessment("pm10", 54.01)
        co = build_pollutant_assessment("carbon_monoxide", 5038.01)
        ozone = build_pollutant_assessment("ozone", 106.11)
        self.assertEqual(pm25["level"], "Moderate")
        self.assertEqual(pm10["level"], "Moderate")
        self.assertEqual(co["level"], "Moderate")
        self.assertEqual(ozone["level"], "Moderate")


if __name__ == "__main__":
    unittest.main()
