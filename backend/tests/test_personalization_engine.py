import unittest

from services.personalization_engine import (
    build_activity_guidance,
    build_air_quality_alerts,
    build_exposure_guidance,
    build_household_personal_guidance,
    build_household_source_intelligence,
    build_relevant_pollutants,
    detect_household_activity_overlaps,
    build_household_insights,
    build_question_personal_context,
    get_activity_aqi_threshold,
    get_profile_completion,
)


def complete_profile(**overrides):
    profile = {
        "full_name": "Test User",
        "exact_age": 35,
        "main_location": {
            "name": "Bengaluru",
            "latitude": 12.9716,
            "longitude": 77.5946,
        },
        "health_conditions": {},
        "sensitivities": [],
        "symptoms": [],
    }
    profile.update(overrides)
    return profile


class PersonalizationEngineTests(unittest.TestCase):
    def test_reported_health_details_are_used_before_identity_is_complete(self):
        profile = complete_profile(
            full_name="",
            health_conditions={"respiratory": ["asthma"]},
        )

        result = build_activity_guidance(120, profile=profile)

        self.assertEqual(result["guidance_type"], "personalized")
        self.assertEqual(result["recommended_aqi_threshold"], 50)
        self.assertTrue(any("respiratory condition" in item.lower() for item in result["recommendations"]))
        self.assertTrue(any("information you have reported" in item for item in result["reasons"]))
        self.assertEqual(
            get_profile_completion(profile)["essential_missing"],
            ["Full name"],
        )

    def test_saved_condition_changes_guidance_for_same_aqi_and_activity(self):
        asthma = complete_profile(
            health_conditions={"respiratory": ["asthma"]},
        )
        no_reported_conditions = complete_profile(
            health_conditions={"respiratory": ["none"]},
            sensitivities=["none"],
            symptoms=["none"],
        )

        asthma_result = build_activity_guidance(
            70, activity="running", profile=asthma
        )
        baseline_result = build_activity_guidance(
            70, activity="running", profile=no_reported_conditions
        )

        self.assertEqual(asthma_result["guidance_type"], "personalized")
        self.assertEqual(asthma_result["recommended_aqi_threshold"], 50)
        self.assertEqual(baseline_result["recommended_aqi_threshold"], 100)
        self.assertNotEqual(
            asthma_result["recommendations"],
            baseline_result["recommendations"],
        )
        self.assertTrue(any("reports a respiratory condition" in reason for reason in asthma_result["reasons"]))

    def test_legacy_age_group_is_not_used_as_a_guessed_exact_age(self):
        profile = {
            "full_name": "Test User",
            "age_group": "above_60",
            "main_location": {"name": "Bengaluru"},
        }

        status = get_profile_completion(profile)
        guidance = build_activity_guidance(120, profile=profile)

        self.assertIn("Exact age", status["essential_missing"])
        self.assertEqual(guidance["guidance_type"], "general")
        self.assertEqual(guidance["recommended_aqi_threshold"], 100)

    def test_none_is_distinct_from_unanswered(self):
        unanswered = get_profile_completion(
            complete_profile(health_conditions={"respiratory": []})
        )
        explicit_none = get_profile_completion(
            complete_profile(health_conditions={"respiratory": ["none"]})
        )

        self.assertEqual(
            unanswered["health_answer_states"]["health_conditions"]["respiratory"],
            "not_provided",
        )
        self.assertEqual(
            explicit_none["health_answer_states"]["health_conditions"]["respiratory"],
            "explicit_none",
        )

    def test_optional_completion_counts_saved_optional_profile_fields(self):
        profile = complete_profile(
            health_conditions={"respiratory": ["none"]},
            gender_description="Self-described",
            exposure_hours=4,
        )

        status = get_profile_completion(profile)

        self.assertTrue(status["essential_complete"])
        self.assertEqual(status["optional_fields_completed"], 3)
        self.assertEqual(
            status["optional_completion_percent"],
            round(
                status["optional_fields_completed"] * 100
                / status["optional_fields_total"]
            ),
        )

    def test_legacy_respiratory_answers_count_once_in_optional_completion(self):
        legacy_answers = (
            {"respiratory_conditions": ["asthma"]},
            {"respiratory_sensitivity": "allergies"},
        )
        for answer in legacy_answers:
            with self.subTest(answer=answer):
                status = get_profile_completion(
                    complete_profile(health_conditions={}, **answer)
                )
                self.assertEqual(status["optional_fields_completed"], 1)

    def test_alerts_include_profile_relevance_without_a_medical_score(self):
        profile = complete_profile(
            health_conditions={"respiratory": ["asthma"]},
        )

        result = build_air_quality_alerts(
            125,
            {"pm2_5": 24.0, "pm10": 20.0},
            profile,
        )

        self.assertTrue(any(item["id"] == "personal-profile-guidance" for item in result["alerts"]))
        self.assertNotIn("risk_score", result)

    def test_chat_context_is_selected_from_saved_data_and_by_topic(self):
        preferences = {
            "health_profile": complete_profile(
                health_conditions={"respiratory": ["asthma"]},
                sensitivities=["dust"],
            ),
            "household_profile": {"cooking": {"fuels": ["lpg"]}},
        }

        unrelated = build_question_personal_context(
            "What is the history of air-quality monitoring?", preferences
        )
        household = build_question_personal_context(
            "How can I reduce cooking smoke in my kitchen?", preferences
        )

        self.assertNotIn("reported_health_details", unrelated)
        self.assertEqual(
            household["reported_household_details"]["cooking"]["fuels"],
            ["lpg"],
        )
        self.assertNotIn("full_name", household)

    def test_chat_context_includes_relevant_partial_profile_and_response_preferences(self):
        context = build_question_personal_context(
            "How should asthma affect my commute and exercise?",
            {
                "health_profile": {
                    "health_conditions": {"respiratory": ["asthma"]},
                    "commute_type": "cycling",
                    "preferences": {
                        "explanation_style": "brief",
                        "recommendation_preferences": ["commute"],
                    },
                },
                "household_profile": {"other_protection": "Use the purifier in the bedroom."},
            },
        )

        self.assertEqual(context["guidance_type"], "personalized")
        self.assertIn("asthma", str(context["reported_health_details"]))
        self.assertEqual(context["reported_lifestyle"]["commute_type"], "cycling")
        self.assertEqual(context["response_preferences"]["explanation_style"], "brief")
        self.assertIn("treat unanswered fields as unknown", context["personalization_limit"])

    def test_chat_context_keeps_unanswered_health_fields_unknown(self):
        context = build_question_personal_context(
            "How should I think about my asthma and air quality?",
            {"health_profile": {}},
        )

        self.assertEqual(context["guidance_type"], "general")
        self.assertEqual(context["health_answer_states"]["sensitivities"], "not_provided")
        self.assertEqual(context["health_answer_states"]["symptoms"], "not_provided")

    def test_family_household_guidance_only_matches_relevant_reported_sources(self):
        profile = complete_profile(
            family_profiles=[
                {
                    "relationship": "child",
                    "exact_age": 8,
                    "health_conditions": {"respiratory": ["asthma"]},
                    "sensitivities": [],
                }
            ]
        )
        relevant = build_household_personal_guidance(
            {"sources": [{"type": "incense"}]},
            profile,
        )
        unrelated = build_household_personal_guidance(
            {"sources": [{"type": "dust"}]},
            complete_profile(family_profiles=[
                {
                    "relationship": "child",
                    "exact_age": 35,
                    "health_conditions": {"respiratory": ["none"]},
                    "sensitivities": ["pollen"],
                }
            ]),
        )

        self.assertTrue(any("child profile" in item for item in relevant["factors"]))
        self.assertFalse(any("child profile" in item for item in unrelated["factors"]))

    def test_household_guidance_matches_reported_conditions_to_reported_sources(self):
        cooking_with_smoke = {
            "cooking": {
                "fuels": ["lpg"],
                "visible_smoke": "yes",
            },
            "sources": [{"type": "dust"}],
        }
        asthma_and_dust = complete_profile(
            health_conditions={"respiratory": ["asthma"]},
            sensitivities=["dust"],
        )
        no_reported_health_details = complete_profile(
            health_conditions={"respiratory": ["none"]},
            sensitivities=["none"],
        )

        tailored = build_household_personal_guidance(
            cooking_with_smoke,
            asthma_and_dust,
        )
        general = build_household_personal_guidance(
            cooking_with_smoke,
            no_reported_health_details,
        )
        unrelated = build_household_personal_guidance(
            {"sources": [{"type": "incense"}]},
            complete_profile(sensitivities=["dust"]),
        )

        self.assertNotEqual(tailored["recommendations"], general["recommendations"])
        self.assertTrue(any("clinician-advised plan" in item for item in tailored["recommendations"]))
        self.assertTrue(any("damp wiping" in item for item in tailored["recommendations"]))
        self.assertFalse(any("damp wiping" in item for item in unrelated["recommendations"]))

    def test_household_equipment_and_ventilation_change_practical_guidance(self):
        cooking = {
            "cooking": {
                "fuels": ["lpg"],
                "visible_smoke": "yes",
                "ventilation": [],
            },
            "environment": {
                "air_purifier": "yes",
                "kitchen_chimney": "yes",
                "exhaust_fan": "not_sure",
                "air_conditioning": "not_sure",
                "windows": "not_sure",
                "ventilation_practice": "sometimes",
            },
        }

        with_equipment = build_household_personal_guidance(cooking, {})
        without_answers = build_household_personal_guidance(
            {
                **cooking,
                "environment": {
                    **cooking["environment"],
                    "air_purifier": "not_sure",
                    "kitchen_chimney": "not_sure",
                },
            },
            {},
        )

        self.assertTrue(any("purifier" in item.lower() for item in with_equipment["recommendations"]))
        self.assertTrue(any("exhaust" in item.lower() for item in with_equipment["recommendations"]))
        self.assertFalse(any("purifier" in item.lower() for item in without_answers["recommendations"]))
        self.assertFalse(any("exhaust" in item.lower() for item in without_answers["recommendations"]))

    def test_household_guidance_uses_partial_health_profile_and_family_age(self):
        partial_profile = {
            "health_conditions": {"respiratory": ["asthma"]},
            "family_profiles": [{
                "relationship": "child",
                "exact_age": 8,
                "health_conditions": {"respiratory": []},
                "sensitivities": [],
            }],
        }
        result = build_household_personal_guidance(
            {"sources": [{"type": "incense"}]},
            partial_profile,
        )

        self.assertEqual(result["guidance_type"], "personalized")
        self.assertTrue(any("respiratory condition" in item.lower() for item in result["factors"]))
        self.assertTrue(any("child profile" in item for item in result["factors"]))

    def test_reported_n95_use_changes_outdoor_guidance_only_when_applicable(self):
        profile = complete_profile(
            health_conditions={"respiratory": ["asthma"]},
            protection={"n95_usage": "sometimes"},
        )
        without_n95 = complete_profile(
            health_conditions={"respiratory": ["asthma"]},
        )

        wearing_guidance = build_activity_guidance(120, profile=profile)
        no_report_guidance = build_activity_guidance(120, profile=without_n95)
        indoor_guidance = build_activity_guidance(
            120,
            activity="indoor",
            profile=profile,
        )

        self.assertTrue(any("N95 respirator" in item for item in wearing_guidance["recommendations"]))
        self.assertFalse(any("N95 respirator" in item for item in no_report_guidance["recommendations"]))
        self.assertFalse(any("N95 respirator" in item for item in indoor_guidance["recommendations"]))

    def test_alert_frequency_off_disables_only_personal_profile_alerts(self):
        profile = complete_profile(
            health_conditions={"respiratory": ["asthma"]},
            preferences={"alert_frequency": "off"},
        )

        result = build_air_quality_alerts(125, {"pm2_5": 24.0}, profile)

        self.assertFalse(any(item["id"] == "personal-profile-guidance" for item in result["alerts"]))
        self.assertTrue(any(item["id"] == "aqi-unhealthy-for-sensitive-groups" for item in result["alerts"]))

    def test_unanswered_relevant_pollutant_fields_are_not_reported_as_none(self):
        unanswered = build_relevant_pollutants({})
        explicit_none = build_relevant_pollutants({
            "health_conditions": {
                "respiratory": ["none"],
                "skin": ["none"],
                "eye_nose_throat": ["none"],
                "cardiovascular": ["none"],
                "other": ["none"],
            },
            "sensitivities": ["none"],
            "symptoms": ["none"],
        })

        self.assertIn("unanswered", unanswered["note"])
        self.assertIn("explicitly records no", explicit_none["note"])

    def test_partial_profile_is_used_for_exposure_guidance_without_identity_assumptions(self):
        result = build_exposure_guidance(
            {"health_conditions": {"respiratory": ["asthma"]}},
            90,
            {"pm2_5": 24.0},
        )

        self.assertEqual(result["guidance_type"], "personalized")
        self.assertTrue(any("respiratory condition" in item.lower() for item in result["reasons"]))
        self.assertTrue(any("information you have reported" in item for item in result["reasons"]))

    def test_household_source_intelligence_is_based_only_on_reported_sources(self):
        household = {
            "cooking": {
                "fuels": ["lpg"],
                "frequency": "daily",
                "duration_minutes": 60,
                "visible_smoke": "yes",
                "smoke_spreads": "yes",
                "ventilation": ["no_proper_ventilation"],
            },
            "sources": [{
                "type": "mosquito_coil",
                "frequency": "daily",
                "duration_minutes": 30,
            }],
        }
        sources = build_household_source_intelligence(household)
        names = [item["name"] for item in sources]

        self.assertIn("LPG / natural gas", names)
        self.assertIn("Mosquito coils", names)
        self.assertIn("Poor kitchen ventilation", names)
        self.assertFalse(any("Firewood" in name for name in names))

    def test_household_source_priority_uses_matching_sensitivity(self):
        household = {
            "sources": [{
                "type": "dust",
                "frequency": "daily",
                "duration_minutes": 20,
            }],
        }

        pollen_profile = build_household_source_intelligence(
            household,
            {"sensitivities": ["pollen"]},
        )
        dust_profile = build_household_source_intelligence(
            household,
            {"sensitivities": ["dust"]},
        )

        self.assertEqual(pollen_profile[0]["priority"], "moderate")
        self.assertEqual(dust_profile[0]["priority"], "high")

    def test_activity_overlap_detection_finds_the_shared_period(self):
        activities = [
            {
                "id": "1",
                "name": "Cooking",
                "category": "cooking",
                "start_time": "2026-12-02T18:00",
                "end_time": "2026-12-02T18:45",
            },
            {
                "id": "2",
                "name": "Incense",
                "category": "incense",
                "start_time": "2026-12-02T18:20",
                "end_time": "2026-12-02T18:40",
            },
        ]
        overlaps = detect_household_activity_overlaps(
            activities,
            date_prefix="2026-12-02",
        )

        self.assertEqual(len(overlaps), 1)
        self.assertIn("Cooking", overlaps[0]["activities"])
        self.assertIn("Incense", overlaps[0]["activities"])

    def test_household_insights_distinguish_outdoor_from_reported_indoor_data(self):
        result = build_household_insights(
            {"cooking": {"fuels": ["lpg"], "ventilation": ["no_proper_ventilation"]}},
            complete_profile(),
            [],
            {"us_aqi": 180, "pm2_5": 55},
            [],
        )

        self.assertTrue(result["outdoor"]["measured"])
        self.assertFalse(result["indoor"]["measured"])
        self.assertEqual(result["ventilation_guidance"]["level"], "avoid_windows")
        self.assertIn("outdoor", result["ventilation_guidance"]["recommendation"].lower())

    def test_duration_does_not_create_an_unexplained_personal_medical_score(self):
        profile = complete_profile(
            health_conditions={"respiratory": ["asthma"]},
        )

        short = get_activity_aqi_threshold("running", profile, 30)
        long = get_activity_aqi_threshold("running", profile, 180)

        self.assertEqual(short, long)

    def test_planning_references_use_documented_categories_not_activity_cutoffs(self):
        profile = complete_profile()
        activities = ("walking", "running", "cycling", "outdoor_exercise")

        for activity in activities:
            with self.subTest(activity=activity):
                self.assertEqual(
                    get_activity_aqi_threshold(activity, profile),
                    100,
                )
        self.assertIsNone(get_activity_aqi_threshold("indoor", profile))
        self.assertIsNone(
            get_activity_aqi_threshold(
                "custom",
                profile,
                custom_activity_intensity="vigorous",
                custom_activity_setting="indoor",
            )
        )
        self.assertEqual(
            get_activity_aqi_threshold(
                "custom",
                profile,
                custom_activity_intensity="vigorous",
                custom_activity_setting="outdoor",
            ),
            100,
        )


if __name__ == "__main__":
    unittest.main()
