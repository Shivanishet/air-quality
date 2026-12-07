from copy import deepcopy
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from bson import ObjectId
from flask import Flask
from pymongo.errors import PyMongoError
from services.email_service import EmailDeliveryError

from auth import auth_blueprint
from user_preferences import (
    USER_PREFERENCES_INDEX_NAME,
    user_preferences_blueprint,
)


def schedule_without_metadata(activity_preferences):
    if not activity_preferences or "schedule" not in activity_preferences:
        return activity_preferences
    metadata = {"id", "created_at", "updated_at"}
    return {
        "schedule": [
            {key: value for key, value in item.items() if key not in metadata}
            for item in activity_preferences["schedule"]
        ]
    }


class FakeCollection:
    def __init__(self, documents=None):
        self.documents = documents or []
        self.indexes = {}

    def create_index(self, field, **options):
        self.indexes[options["name"]] = {
            "field": field,
            "unique": options.get("unique", False),
        }
        return options["name"]

    def find_one(self, query, projection=None):
        for document in self.documents:
            if self._matches(document, query):
                return deepcopy(document)
        return None

    def find(self, query=None, projection=None):
        return [
            deepcopy(document)
            for document in self.documents
            if self._matches(document, query or {})
        ]

    def update_one(self, query, update, upsert=False):
        for document in self.documents:
            if self._matches(document, query):
                original = deepcopy(document)
                self._apply_update(document, update)
                return SimpleNamespace(
                    matched_count=1,
                    modified_count=int(document != original),
                    upserted_id=None,
                )
        if not upsert:
            return SimpleNamespace(
                matched_count=0,
                modified_count=0,
                upserted_id=None,
            )
        document = deepcopy(update.get("$setOnInsert", {}))
        self._apply_update(document, update, inserting=True)
        self.documents.append(document)
        return SimpleNamespace(
            matched_count=0,
            modified_count=0,
            upserted_id=ObjectId(),
        )

    def update_many(self, query, update):
        matched_count = 0
        modified_count = 0
        for document in self.documents:
            if self._matches(document, query):
                matched_count += 1
                original = deepcopy(document)
                self._apply_update(document, update)
                modified_count += int(document != original)
        return SimpleNamespace(
            matched_count=matched_count,
            modified_count=modified_count,
        )

    def delete_one(self, query):
        for index, document in enumerate(self.documents):
            if self._matches(document, query):
                del self.documents[index]
                return SimpleNamespace(deleted_count=1)
        return SimpleNamespace(deleted_count=0)

    def delete_many(self, query):
        original_count = len(self.documents)
        self.documents = [
            document
            for document in self.documents
            if not self._matches(document, query)
        ]
        return SimpleNamespace(
            deleted_count=original_count - len(self.documents)
        )

    @staticmethod
    def _value_at(document, path):
        value = document
        for part in path.split("."):
            if not isinstance(value, dict):
                return None
            value = value.get(part)
        return value

    @staticmethod
    def _path_exists(document, path):
        value = document
        for part in path.split("."):
            if not isinstance(value, dict) or part not in value:
                return False
            value = value[part]
        return True

    @classmethod
    def _matches(cls, document, query):
        for key, expected in query.items():
            if key == "$or":
                if not any(cls._matches(document, item) for item in expected):
                    return False
                continue
            actual = cls._value_at(document, key)
            if isinstance(expected, dict):
                if "$ne" in expected and actual == expected["$ne"]:
                    return False
                if "$lte" in expected and (
                    actual is None or actual > expected["$lte"]
                ):
                    return False
                if (
                    "$exists" in expected
                    and cls._path_exists(document, key) != expected["$exists"]
                ):
                    return False
                if "$in" in expected and actual not in expected["$in"]:
                    if not (actual is None and None in expected["$in"]):
                        return False
            elif actual != expected:
                return False
        return True

    @staticmethod
    def _set_path(document, path, value):
        parts = path.split(".")
        target = document
        for part in parts[:-1]:
            if isinstance(target, list):
                target = target[int(part)]
            else:
                target = target.setdefault(part, {})
        if isinstance(target, list):
            target[int(parts[-1])] = deepcopy(value)
        else:
            target[parts[-1]] = deepcopy(value)

    @classmethod
    def _apply_update(cls, document, update, inserting=False):
        if inserting:
            for path, value in update.get("$setOnInsert", {}).items():
                cls._set_path(document, path, value)
        for path, value in update.get("$set", {}).items():
            cls._set_path(document, path, value)
        for path, value in update.get("$push", {}).items():
            current = cls._value_at(document, path) or []
            if isinstance(value, dict) and "$each" in value:
                current = list(current)
                position = value.get("$position", len(current))
                current[position:position] = deepcopy(value["$each"])
                if "$slice" in value:
                    current = current[:value["$slice"]]
            else:
                current = [*current, deepcopy(value)]
            cls._set_path(document, path, current)
        for path, criteria in update.get("$pull", {}).items():
            current = cls._value_at(document, path) or []
            filtered = [
                item for item in current
                if not all(item.get(key) == value for key, value in criteria.items())
            ]
            cls._set_path(document, path, filtered)
        for path in update.get("$unset", {}):
            parts = path.split(".")
            target = document
            for part in parts[:-1]:
                target = target.get(part, {})
                if not isinstance(target, dict):
                    break
            else:
                target.pop(parts[-1], None)


class FakeDatabase:
    def __init__(self, users, preferences):
        self.collections = {
            "users": users,
            "user_preferences": preferences,
            "pollution_alert_email_events": FakeCollection(),
            "pollution_alert_notifications": FakeCollection(),
            "worker_status": FakeCollection(),
            "worker_leases": FakeCollection(),
        }

    def __getitem__(self, name):
        return self.collections[name]


class UserPreferencesRoutesTest(unittest.TestCase):
    def setUp(self):
        self.user_a_id = ObjectId()
        self.user_b_id = ObjectId()
        self.users = FakeCollection(
            [
                {
                    "_id": self.user_a_id,
                    "email": "asha@example.com",
                    "email_verified": True,
                },
                {
                    "_id": self.user_b_id,
                    "email": "bala@example.com",
                    "email_verified": False,
                },
            ]
        )
        self.preferences = FakeCollection()
        self.database = FakeDatabase(self.users, self.preferences)

        self.app = Flask(__name__)
        self.app.secret_key = "health-profile-test-secret"
        self.app.register_blueprint(auth_blueprint)
        self.app.register_blueprint(user_preferences_blueprint)
        self.client = self.app.test_client()
        self.database_patcher = patch(
            "user_preferences.get_database",
            return_value=self.database,
        )
        self.database_patcher.start()

    def tearDown(self):
        self.database_patcher.stop()

    def _sign_in_as(self, user_id):
        with self.client.session_transaction() as browser_session:
            browser_session["user_id"] = str(user_id)

    def test_health_profile_is_private_to_authenticated_session_user(self):
        profile = {
            "age_group": "above_60",
            "respiratory_sensitivity": "asthma",
            "activity_level": "low",
            "exposure_hours": 3.5,
        }

        self._sign_in_as(self.user_a_id)
        saved = self.client.put(
            "/api/preferences/health-profile",
            json={"health_profile": profile},
        )
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.json["health_profile"], profile)
        self.assertEqual(
            self.preferences.indexes[USER_PREFERENCES_INDEX_NAME],
            {"field": "user_id", "unique": True},
        )
        self.assertEqual(
            self.preferences.documents[0]["user_id"],
            self.user_a_id,
        )
        self.assertIsInstance(
            self.preferences.documents[0]["created_at"],
            datetime,
        )

        self._sign_in_as(self.user_b_id)
        other_user_profile = self.client.get(
            "/api/preferences/health-profile"
        )
        self.assertEqual(other_user_profile.status_code, 200)
        self.assertIsNone(other_user_profile.json["health_profile"])
        self.assertEqual(
            self.client.get(
                f"/api/preferences/health-profile?user_id={self.user_a_id}"
            ).json["health_profile"],
            None,
        )

    def test_air_quality_location_is_saved_separately_with_aqi_precision(self):
        self._sign_in_as(self.user_a_id)
        profile = {
            "full_name": "Asha",
            "exact_age": 34,
            "main_location": {"name": "Bengaluru"},
        }
        saved_profile = self.client.put(
            "/api/preferences/health-profile",
            json={"health_profile": profile},
        )
        profile = saved_profile.json["health_profile"]

        saved = self.client.put(
            "/api/preferences/air-quality-location",
            json={
                "location": {
                    "name": "Indiranagar",
                    "admin1": "Karnataka",
                    "country": "India",
                    "latitude": 12.9784,
                    "longitude": 77.6408,
                    "timezone": "Asia/Kolkata",
                    "source": "device",
                },
            },
        )
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(
            saved.json["air_quality_location"]["latitude"],
            12.9784,
        )
        self.assertEqual(
            saved.json["air_quality_location"]["longitude"],
            77.6408,
        )
        self.assertEqual(
            self.preferences.documents[0]["health_profile"],
            profile,
        )
        self.assertEqual(
            self.client.get(
                "/api/preferences/air-quality-location"
            ).json["air_quality_location"],
            saved.json["air_quality_location"],
        )

        invalid = self.client.put(
            "/api/preferences/air-quality-location",
            json={
                "location": {
                    "name": "Invalid",
                    "latitude": 91,
                    "longitude": 77,
                    "source": "manual",
                },
            },
        )
        self.assertEqual(invalid.status_code, 400)

        deleted = self.client.delete(
            "/api/preferences/air-quality-location"
        )
        self.assertEqual(deleted.status_code, 200)
        self.assertIsNone(deleted.json["air_quality_location"])
        self.assertEqual(
            self.preferences.documents[0]["health_profile"],
            profile,
        )

    def test_profile_update_rejects_client_supplied_user_id(self):
        self._sign_in_as(self.user_a_id)
        response = self.client.put(
            "/api/preferences/health-profile",
            json={
                "user_id": str(self.user_b_id),
                "health_profile": {
                    "age_group": "18_60",
                    "respiratory_sensitivity": "none",
                    "activity_level": "moderate",
                    "exposure_hours": 2,
                },
            },
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.preferences.documents, [])

    def test_household_exposure_is_saved_updated_and_isolated_per_account(self):
        household_profile = {
            "cooking": {
                "fuels": ["firewood", "lpg"],
                "duration_minutes": 90,
                "frequency": "multiple_daily",
                "visible_smoke": "sometimes",
                "smoke_spreads": "yes",
                "discomfort": "no",
                "ventilation": ["windows"],
            },
            "sources": [{
                "type": "mosquito_coil",
                "frequency": "daily",
                "duration_minutes": 45,
            }],
            "indoor_hours": 16,
            "environment": {
                "air_purifier": "no",
                "kitchen_chimney": "no",
                "exhaust_fan": "yes",
                "air_conditioning": "not_sure",
                "air_conditioning_usage": "daily",
                "windows": "varies",
                "ventilation_practice": "sometimes",
            },
            "other_sources": "",
            "other_protection": "Keep the kitchen door closed while cooking.",
        }
        self._sign_in_as(self.user_a_id)
        saved = self.client.put(
            "/api/preferences/household-exposure",
            json={"household_profile": household_profile},
        )
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(
            saved.json["household_profile"]["cooking"]["fuels"],
            ["firewood", "lpg"],
        )
        self.assertEqual(
            saved.json["household_profile"]["environment"]["air_conditioning_usage"],
            "daily",
        )
        self.assertIsNotNone(saved.json["updated_at"])

        invalid_profile = {
            **household_profile,
            "environment": {
                **household_profile["environment"],
                "air_conditioning_usage": "weekly",
            },
        }
        invalid = self.client.put(
            "/api/preferences/household-exposure",
            json={"household_profile": invalid_profile},
        )
        self.assertEqual(invalid.status_code, 400)

        legacy_profile = {
            **household_profile,
            "environment": {
                key: value
                for key, value in household_profile["environment"].items()
                if key != "air_conditioning_usage"
            },
        }
        legacy_saved = self.client.put(
            "/api/preferences/household-exposure",
            json={"household_profile": legacy_profile},
        )
        self.assertEqual(legacy_saved.status_code, 200)
        self.assertIsNone(
            legacy_saved.json["household_profile"]["environment"][
                "air_conditioning_usage"
            ]
        )

        updated_profile = {
            **household_profile,
            "cooking": {
                **household_profile["cooking"],
                "fuels": ["electricity"],
                "visible_smoke": "no",
            },
        }
        updated = self.client.put(
            "/api/preferences/household-exposure",
            json={"household_profile": updated_profile},
        )
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(
            updated.json["household_profile"]["cooking"]["fuels"],
            ["electricity"],
        )
        self.assertEqual(
            self.client.get("/api/preferences/household-exposure").json[
                "household_profile"
            ]["cooking"]["fuels"],
            ["electricity"],
        )

        self._sign_in_as(self.user_b_id)
        other_user = self.client.get("/api/preferences/household-exposure")
        self.assertEqual(other_user.status_code, 200)
        self.assertIsNone(other_user.json["household_profile"])
        self.assertEqual(
            self.client.delete("/api/preferences/household-exposure").status_code,
            200,
        )

        self._sign_in_as(self.user_a_id)
        self.assertIsNotNone(
            self.client.get("/api/preferences/household-exposure").json[
                "household_profile"
            ]
        )
        deleted = self.client.delete("/api/preferences/household-exposure")
        self.assertEqual(deleted.status_code, 200)
        self.assertIsNone(deleted.json["household_profile"])
        self.assertNotIn(
            "household_profile",
            self.preferences.documents[0],
        )

    def test_household_activity_crud_is_saved_and_account_isolated(self):
        self._sign_in_as(self.user_a_id)
        created = self.client.post(
            "/api/preferences/household-activities",
            json={"activity": {
                "name": "Evening cooking",
                "category": "cooking",
                "start_time": "2026-12-02T18:00",
                "end_time": "2026-12-02T18:45",
                "duration_minutes": 45,
                "room": "Kitchen",
                "notes": "Visible smoke",
            }},
        )
        self.assertEqual(created.status_code, 201)
        activity_id = created.json["activity"]["id"]

        updated = self.client.put(
            f"/api/preferences/household-activities/{activity_id}",
            json={"activity": {
                "name": "Updated evening cooking",
                "category": "cooking",
                "start_time": "2026-12-02T18:10",
                "end_time": "2026-12-02T18:50",
                "duration_minutes": 40,
                "room": "Kitchen",
                "notes": "Exhaust used",
            }},
        )
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.json["activity"]["name"], "Updated evening cooking")

        activities = self.client.get(
            "/api/preferences/household-activities"
        )
        self.assertEqual(activities.status_code, 200)
        self.assertEqual(len(activities.json["activities"]), 1)

        self._sign_in_as(self.user_b_id)
        other_user = self.client.get("/api/preferences/household-activities")
        self.assertEqual(other_user.status_code, 200)
        self.assertEqual(other_user.json["activities"], [])
        self.assertEqual(
            self.client.delete(
                f"/api/preferences/household-activities/{activity_id}"
            ).status_code,
            404,
        )

        self._sign_in_as(self.user_a_id)
        deleted = self.client.delete(
            f"/api/preferences/household-activities/{activity_id}"
        )
        self.assertEqual(deleted.status_code, 200)

    def test_household_exposure_requires_authentication_and_valid_inputs(self):
        self.assertEqual(
            self.client.get("/api/preferences/household-exposure").status_code,
            401,
        )
        self.assertEqual(
            self.client.delete("/api/preferences/household-exposure").status_code,
            401,
        )
        self._sign_in_as(self.user_a_id)
        invalid_profiles = [
            {"cooking": {"fuels": ["firewood", {"invalid": True}]}},
            {"cooking": {"ventilation": ["windows", "no_proper_ventilation"]}},
            {"sources": [{
                "type": "dust",
                "frequency": ["daily"],
                "duration_minutes": 30,
            }]},
            {"indoor_hours": 25},
        ]
        for profile in invalid_profiles:
            with self.subTest(profile=profile):
                response = self.client.put(
                    "/api/preferences/household-exposure",
                    json={"household_profile": profile},
                )
                self.assertEqual(response.status_code, 400)
        self.assertEqual(self.preferences.documents, [])

    def test_onboarding_requires_exact_age_and_derives_legacy_age_group(self):
        self._sign_in_as(self.user_a_id)
        profile = {
            "age_group": "above_60",
            "respiratory_sensitivity": "unknown",
            "activity_level": "moderate",
            "exposure_hours": 2,
            "exact_age": 27,
        }

        for invalid_age in (None, True, 0, 121, 27.5, "not-an-age"):
            with self.subTest(exact_age=invalid_age):
                invalid = self.client.put(
                    "/api/preferences/health-profile/onboarding",
                    json={
                        "health_profile": {
                            **profile,
                            "exact_age": invalid_age,
                        }
                    },
                )
                self.assertEqual(invalid.status_code, 400)
        self.assertEqual(self.preferences.documents, [])

        saved = self.client.put(
            "/api/preferences/health-profile/onboarding",
            json={"health_profile": profile},
        )

        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.json["health_profile"]["exact_age"], 27)
        self.assertEqual(saved.json["health_profile"]["age_group"], "18_60")

    def test_health_profile_validation_rejects_invalid_values(self):
        self._sign_in_as(self.user_a_id)
        response = self.client.put(
            "/api/preferences/health-profile",
            json={
                "health_profile": {
                    "age_group": "unknown",
                    "respiratory_sensitivity": "none",
                    "activity_level": "moderate",
                    "exposure_hours": 25,
                }
            },
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.preferences.documents, [])

    def test_health_profile_routes_require_an_authenticated_session(self):
        self.assertEqual(
            self.client.get("/api/preferences/health-profile").status_code,
            401,
        )
        self.assertEqual(
            self.client.put(
                "/api/preferences/health-profile",
                json={
                    "health_profile": {
                        "age_group": "18_60",
                        "respiratory_sensitivity": "none",
                        "activity_level": "moderate",
                        "exposure_hours": 2,
                    }
                },
            ).status_code,
            401,
        )

    def test_deleted_account_cannot_read_saved_profile(self):
        self.preferences.documents.append(
            {
                "user_id": self.user_a_id,
                "health_profile": {"age_group": "18_60"},
            }
        )
        self.users.documents = [
            {"_id": self.user_b_id},
        ]
        self._sign_in_as(self.user_a_id)

        response = self.client.get("/api/preferences/health-profile")

        self.assertEqual(response.status_code, 401)

    def test_activity_preferences_are_private_to_authenticated_session_user(self):
        activity_preferences = {"activity": "cycling", "duration": 2}
        self._sign_in_as(self.user_a_id)

        saved = self.client.put(
            "/api/preferences/activity-preferences",
            json={"activity_preferences": activity_preferences},
        )
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.json["activity_preferences"], activity_preferences)

        self._sign_in_as(self.user_b_id)
        other_user_preferences = self.client.get(
            "/api/preferences/activity-preferences"
        )
        self.assertEqual(other_user_preferences.status_code, 200)
        self.assertIsNone(
            other_user_preferences.json["activity_preferences"]
        )

    def test_activity_preferences_reject_client_supplied_user_id(self):
        self._sign_in_as(self.user_a_id)
        response = self.client.put(
            "/api/preferences/activity-preferences",
            json={
                "user_id": str(self.user_b_id),
                "activity_preferences": {
                    "activity": "running",
                    "duration": 1,
                },
            },
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.preferences.documents, [])

    def test_activity_preferences_validation_rejects_invalid_values(self):
        self._sign_in_as(self.user_a_id)
        invalid_preferences = [
            {"activity": "indoor", "duration": 1},
            {"activity": "walking", "duration": 4},
            {"activity": "walking", "duration": True},
            {"activity": "walking", "duration": 1, "extra": "value"},
        ]

        for activity_preferences in invalid_preferences:
            with self.subTest(activity_preferences=activity_preferences):
                response = self.client.put(
                    "/api/preferences/activity-preferences",
                    json={"activity_preferences": activity_preferences},
                )
                self.assertEqual(response.status_code, 400)
        self.assertEqual(self.preferences.documents, [])

    def test_activity_update_preserves_other_preference_sections(self):
        existing_profile = {
            "age_group": "above_60",
            "respiratory_sensitivity": "asthma",
            "activity_level": "low",
            "exposure_hours": 3.5,
        }
        self.preferences.documents.append(
            {
                "user_id": self.user_a_id,
                "health_profile": existing_profile,
            }
        )
        self._sign_in_as(self.user_a_id)

        response = self.client.put(
            "/api/preferences/activity-preferences",
            json={
                "activity_preferences": {
                    "activity": "outdoor_work",
                    "duration": 3,
                }
            },
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            self.preferences.documents[0]["health_profile"],
            existing_profile,
        )
        self.assertEqual(
            self.preferences.documents[0]["activity_preferences"],
            {"activity": "outdoor_work", "duration": 3},
        )

    def test_activity_preferences_require_auth_and_logout_clears_access(self):
        self.assertEqual(
            self.client.get("/api/preferences/activity-preferences").status_code,
            401,
        )
        self.assertEqual(
            self.client.put(
                "/api/preferences/activity-preferences",
                json={
                    "activity_preferences": {
                        "activity": "walking",
                        "duration": 1,
                    }
                },
            ).status_code,
            401,
        )

        self._sign_in_as(self.user_a_id)
        saved = self.client.put(
            "/api/preferences/activity-preferences",
            json={
                "activity_preferences": {
                    "activity": "running",
                    "duration": 2,
                }
            },
        )
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(self.client.post("/api/auth/logout").status_code, 200)
        self.assertEqual(
            self.client.get("/api/preferences/activity-preferences").status_code,
            401,
        )

    def test_health_profile_accepts_optional_fields_and_older_profiles(self):
        self._sign_in_as(self.user_a_id)
        legacy = {
            "age_group": "18_60",
            "respiratory_sensitivity": "none",
            "activity_level": "moderate",
            "exposure_hours": 2,
        }
        legacy_response = self.client.put(
            "/api/preferences/health-profile",
            json={"health_profile": legacy},
        )
        self.assertEqual(legacy_response.status_code, 200)
        self.assertEqual(legacy_response.json["health_profile"], legacy)

        expanded = {
            **legacy,
            "exact_age": 42,
            "respiratory_conditions": ["allergies"],
            "other_respiratory_sensitivity": "Pollen",
            "occupation": "mixed",
            "commute_type": "cycling",
            "commute_minutes": 25,
            "outdoor_activities": ["cycling", "walking"],
            "outdoor_exposure_minutes": 90,
        }
        expanded_response = self.client.put(
            "/api/preferences/health-profile",
            json={"health_profile": expanded},
        )
        self.assertEqual(expanded_response.status_code, 200)
        self.assertEqual(expanded_response.json["health_profile"], expanded)

    def test_health_profile_section_clear_only_removes_requested_fields(self):
        profile = {
            "full_name": "Asha", "exact_age": 34, "age_group": "18_60",
            "gender": "female", "preferred_language": "en",
            "health_conditions": {"respiratory": ["asthma"]},
            "medications": ["inhaler"], "sensitivities": ["pollen"],
            "occupation": "outdoor", "activity_level": "moderate",
            "commute_type": "walking", "outdoor_exposure_minutes": 60,
            "exposure_hours": 3, "locations": [{"type": "workplace", "name": "Office"}],
            "environment": {"ventilation": "limited"},
            "protection": {"n95_usage": "sometimes"},
            "family_profiles": [],
        }
        self.preferences.documents.extend([
            {
                "user_id": self.user_a_id,
                "health_profile": profile.copy(),
                "alerts_enabled": True,
            },
            {
                "user_id": self.user_b_id,
                "health_profile": {"full_name": "Bala"},
            },
        ])
        self._sign_in_as(self.user_a_id)

        section_fields = [
            [
                "full_name", "exact_age", "age_group", "gender",
                "preferred_language", "gender_description",
                "preferred_language_other", "main_location",
            ],
            [
                "health_conditions", "respiratory_conditions",
                "respiratory_sensitivity", "other_respiratory_sensitivity",
                "other_health_conditions", "sensitivities",
                "other_sensitivities", "symptoms", "other_symptoms",
                "symptom_frequency", "symptom_severity", "symptom_triggers",
                "symptom_context", "reaction_aqi", "previous_reactions",
                "medications", "health_precautions", "activity_restrictions",
                "preferences",
            ],
            [
                "occupation", "occupation_title", "activity_level",
                "outdoor_activities", "exercise_times", "usual_wake_time",
                "usual_sleep_time", "outdoor_exposure_minutes",
                "exposure_hours", "commute_type", "commute_minutes",
                "commute_times",
            ],
            ["locations"],
            ["environment"],
            ["protection"],
            ["family_profiles"],
        ]
        for clear_fields in section_fields:
            response = self.client.put(
                "/api/preferences/health-profile",
                json={"health_profile": {}, "clear_fields": clear_fields},
            )
            self.assertEqual(response.status_code, 200, response.json)
            saved_profile = self.preferences.documents[0]["health_profile"]
            for field in clear_fields:
                self.assertNotIn(field, saved_profile)
            self.assertTrue(self.preferences.documents[0]["alerts_enabled"])
            self.assertEqual(
                self.preferences.documents[1]["health_profile"],
                {"full_name": "Bala"},
            )
            self.assertEqual(
                self.client.get("/api/preferences/health-profile").json["health_profile"],
                saved_profile,
            )

        self.assertEqual(self.preferences.documents[0]["health_profile"], {})
        self.assertEqual(self.client.post("/api/auth/logout").status_code, 200)
        self.assertEqual(
            self.client.get("/api/preferences/health-profile").status_code,
            401,
        )
        self._sign_in_as(self.user_a_id)
        restored = self.client.get("/api/preferences/health-profile")
        self.assertEqual(restored.status_code, 200)
        self.assertEqual(restored.json["health_profile"], {})

        saved_again = self.client.put(
            "/api/preferences/health-profile",
            json={"health_profile": {"activity_level": "moderate"}},
        )
        self.assertEqual(saved_again.status_code, 200, saved_again.json)
        self.assertEqual(
            self.preferences.documents[0]["health_profile"],
            {"activity_level": "moderate"},
        )

    def test_health_profile_reports_invalid_field_for_blank_enum(self):
        self._sign_in_as(self.user_a_id)
        response = self.client.put(
            "/api/preferences/health-profile",
            json={"health_profile": {"activity_level": ""}},
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json["invalid_fields"], ["activity_level"])
        self.assertIn("activity_level", response.json["details"])

    def test_comprehensive_profile_fields_are_saved_and_validated(self):
        self._sign_in_as(self.user_a_id)
        profile = {
            "full_name": "AIGuard User",
            "exact_age": 34,
            "gender": "woman",
            "preferred_language": "en",
            "main_location": {
                "name": "Bengaluru",
                "country": "India",
                "latitude": 12.9716,
                "longitude": 77.5946,
                "timezone": "Asia/Kolkata",
            },
            "health_conditions": {
                "respiratory": ["asthma"],
                "skin": ["sensitive_skin"],
                "cardiovascular": [],
            },
            "sensitivities": ["dust", "pollen"],
            "symptoms": ["wheezing", "headaches"],
            "symptom_frequency": "sometimes",
            "symptom_context": "outdoors",
            "reaction_aqi": 120,
            "outdoor_activities": ["walking", "yoga"],
            "exercise_times": ["morning"],
            "locations": [
                {"id": "home-1", "type": "home", "name": "Indiranagar"},
            ],
            "environment": {"ventilation": "good", "windows": "varies"},
            "protection": {
                "n95_usage": "sometimes",
                "air_purifier": "yes",
                "other_equipment": "Portable filter",
            },
            "family_profiles": [{
                "id": "family-1",
                "name": "Parent",
                "relationship": "parent",
                "exact_age": 65,
                "health_conditions": {
                    "cardiovascular": ["high_blood_pressure"],
                },
                "sensitivities": ["smoke"],
                "preferences": {
                    "preferred_exercise_times": ["morning"],
                },
            }],
            "preferences": {
                "alert_frequency": "standard",
                "explanation_style": "simple",
                "recommendation_preferences": ["activity_timing", "commute"],
            },
        }

        response = self.client.put(
            "/api/preferences/health-profile",
            json={"health_profile": profile},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json["health_profile"]["health_conditions"]["respiratory"],
            ["asthma"],
        )
        self.assertEqual(response.json["health_profile"]["gender"], "female")
        self.assertEqual(
            response.json["health_profile"]["main_location"]["name"],
            "Bengaluru",
        )
        self.assertEqual(
            response.json["health_profile"]["family_profiles"][0]["exact_age"],
            65,
        )
        legacy_gender = self.client.put(
            "/api/preferences/health-profile",
            json={"health_profile": {"gender": "Man"}},
        )
        self.assertEqual(legacy_gender.status_code, 200)
        self.assertEqual(legacy_gender.json["health_profile"]["gender"], "male")
        invalid = self.client.put(
            "/api/preferences/health-profile",
            json={
                "health_profile": {
                    **profile,
                    "health_conditions": {
                        "respiratory": ["none", "asthma"],
                    },
                }
            },
        )
        self.assertEqual(invalid.status_code, 400)

    def test_health_profile_rejects_malformed_nested_arrays(self):
        self._sign_in_as(self.user_a_id)
        invalid_profiles = [
            {"respiratory_conditions": [{"unexpected": "value"}]},
            {"outdoor_activities": [{"unexpected": "value"}]},
            {
                "health_conditions": {
                    "respiratory": [{"unexpected": "value"}],
                }
            },
        ]

        for profile in invalid_profiles:
            with self.subTest(profile=profile):
                response = self.client.put(
                    "/api/preferences/health-profile",
                    json={"health_profile": profile},
                )
                self.assertEqual(response.status_code, 400)

    def test_profile_completion_dismissal_is_account_scoped(self):
        self._sign_in_as(self.user_a_id)
        self.assertFalse(
            self.client.get("/api/preferences/profile-completion").json["dismissed"]
        )

        dismissed = self.client.put(
            "/api/preferences/profile-completion",
            json={"dismissed": True},
        )
        self.assertEqual(dismissed.status_code, 200)
        self.assertTrue(dismissed.json["dismissed"])

        self._sign_in_as(self.user_b_id)
        self.assertFalse(
            self.client.get("/api/preferences/profile-completion").json["dismissed"]
        )

        invalid = self.client.put(
            "/api/preferences/profile-completion",
            json={"dismissed": False},
        )
        self.assertEqual(invalid.status_code, 400)

    def test_weekly_activity_schedule_is_saved_and_validated(self):
        self._sign_in_as(self.user_a_id)
        schedule = {
            "schedule": [
                {
                    "day": "monday",
                    "activity": "walking",
                    "start_hour": 6,
                    "end_hour": 8,
                    "duration_minutes": 30,
                },
                {
                    "day": "tuesday",
                    "activity": "cycling",
                    "start_hour": 17,
                    "end_hour": 19,
                    "duration_minutes": 45,
                },
            ]
        }
        saved = self.client.put(
            "/api/preferences/activity-preferences",
            json={"activity_preferences": schedule},
        )
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(
            schedule_without_metadata(saved.json["activity_preferences"]),
            schedule,
        )

        invalid = {
            "schedule": [{
                "day": "notaday",
                "activity": "walking",
                "start_hour": 6,
                "end_hour": 8,
                "duration_minutes": 30,
            }]
        }
        rejected = self.client.put(
            "/api/preferences/activity-preferences",
            json={"activity_preferences": invalid},
        )
        self.assertEqual(rejected.status_code, 400)

    def test_weekly_activity_schedule_normalizes_legacy_day_labels(self):
        self._sign_in_as(self.user_a_id)
        schedule = {
            "schedule": [{
                "day": "Monday",
                "activity": "walking",
                "start_hour": 6,
                "end_hour": 8,
                "duration_minutes": 30,
            }]
        }
        saved = self.client.put(
            "/api/preferences/activity-preferences",
            json={"activity_preferences": schedule},
        )

        self.assertEqual(saved.status_code, 200)
        self.assertEqual(
            saved.json["activity_preferences"]["schedule"][0]["day"],
            "monday",
        )

    def test_weekly_activity_schedule_persists_custom_activities_and_notes(self):
        self._sign_in_as(self.user_a_id)
        endpoint = "/api/preferences/activity-preferences"
        schedule = {
            "schedule": [
                {
                    "day": "monday",
                    "activity": "walking",
                    "start_hour": 7,
                    "end_hour": 8,
                    "duration_minutes": 45,
                    "notes": "  Bring water.  ",
                },
                {
                    "day": "monday",
                    "activity": "custom",
                    "custom_activity_name": "  Gardening  ",
                    "start_hour": 8,
                    "end_hour": 9,
                    "duration_minutes": 60,
                },
                {
                    "day": "monday",
                    "activity": "custom",
                    "custom_activity_name": "Walking the dog",
                    "start_hour": 9,
                    "end_hour": 10,
                    "duration_minutes": 60,
                    "notes": "Use the shaded route.",
                },
            ]
        }
        expected = {
            "schedule": [
                {
                    **schedule["schedule"][0],
                    "notes": "Bring water.",
                },
                {
                    **schedule["schedule"][1],
                    "custom_activity_name": "Gardening",
                },
                schedule["schedule"][2],
            ]
        }

        saved = self.client.put(
            endpoint,
            json={"activity_preferences": schedule},
        )

        self.assertEqual(saved.status_code, 200)
        self.assertEqual(
            schedule_without_metadata(saved.json["activity_preferences"]),
            expected,
        )
        self.assertEqual(
            len({
                entry["id"]
                for entry in saved.json["activity_preferences"]["schedule"]
            }),
            3,
        )
        self.assertTrue(all(
            entry["created_at"] and entry["updated_at"]
            for entry in saved.json["activity_preferences"]["schedule"]
        ))
        self.assertEqual(
            schedule_without_metadata(
                self.client.get(endpoint).json["activity_preferences"]
            ),
            expected,
        )

        self._sign_in_as(self.user_b_id)
        self.assertIsNone(self.client.get(endpoint).json["activity_preferences"])

    def test_date_specific_recommendations_persist_exact_times_and_are_user_scoped(self):
        self._sign_in_as(self.user_a_id)
        endpoint = "/api/preferences/activity-preferences"
        schedule = {
            "schedule": [
                {
                    "day": "monday",
                    "activity": "walking",
                    "start_hour": 6,
                    "end_hour": 7,
                    "duration_minutes": 30,
                    "scheduled_date": "2030-01-07",
                    "start_time": "2030-01-07T06:30:00.000Z",
                    "end_time": "2030-01-07T07:00:00.000Z",
                    "time_zone": "UTC",
                },
                {
                    "day": "monday",
                    "activity": "cycling",
                    "start_hour": 7,
                    "end_hour": 8,
                    "duration_minutes": 45,
                    "scheduled_date": "2030-01-07",
                    "start_time": "2030-01-07T07:00:00.000Z",
                    "end_time": "2030-01-07T07:45:00.000Z",
                    "time_zone": "UTC",
                },
                {
                    "day": "monday",
                    "activity": "walking",
                    "start_hour": 6,
                    "end_hour": 7,
                    "duration_minutes": 30,
                    "scheduled_date": "2030-01-14",
                    "start_time": "2030-01-14T06:30:00.000Z",
                    "end_time": "2030-01-14T07:00:00.000Z",
                    "time_zone": "UTC",
                },
            ]
        }

        saved = self.client.put(
            endpoint,
            json={"activity_preferences": schedule},
        )

        self.assertEqual(saved.status_code, 200)
        self.assertEqual(
            schedule_without_metadata(saved.json["activity_preferences"]),
            schedule,
        )
        self.assertEqual(
            schedule_without_metadata(
                self.client.get(endpoint).json["activity_preferences"]
            ),
            schedule,
        )

        self._sign_in_as(self.user_b_id)
        self.assertIsNone(self.client.get(endpoint).json["activity_preferences"])

    def test_date_specific_recommendations_reject_invalid_or_past_times(self):
        self._sign_in_as(self.user_a_id)
        endpoint = "/api/preferences/activity-preferences"
        base_entry = {
            "day": "monday",
            "activity": "walking",
            "start_hour": 6,
            "end_hour": 7,
            "duration_minutes": 30,
            "scheduled_date": "2030-01-07",
            "start_time": "2030-01-07T06:30:00.000Z",
            "end_time": "2030-01-07T07:00:00.000Z",
            "time_zone": "UTC",
        }
        invalid_entries = [
            {**base_entry, "scheduled_date": "2030-01-08"},
            {**base_entry, "duration_minutes": 45},
            {**base_entry, "start_time": "2030-01-07T06:30:00"},
            {**base_entry, "start_time": "2020-01-06T06:30:00.000Z",
             "end_time": "2020-01-06T07:00:00.000Z",
             "scheduled_date": "2020-01-06"},
            {**base_entry, "time_zone": ""},
            {**base_entry, "time_zone": "Not/AZone"},
            {**base_entry, "start_hour": 7},
        ]

        for entry in invalid_entries:
            with self.subTest(entry=entry):
                response = self.client.put(
                    endpoint,
                    json={"activity_preferences": {"schedule": [entry]}},
                )
                self.assertEqual(response.status_code, 400)

    def test_weekly_activity_schedule_rejects_invalid_custom_activity_fields(self):
        self._sign_in_as(self.user_a_id)
        endpoint = "/api/preferences/activity-preferences"
        base_entry = {
            "day": "monday",
            "activity": "custom",
            "custom_activity_name": "Gardening",
            "start_hour": 7,
            "end_hour": 9,
            "duration_minutes": 45,
        }
        invalid_entries = [
            {**base_entry, "custom_activity_name": " "},
            {**base_entry, "custom_activity_name": "x" * 81},
            {**base_entry, "notes": 1},
            {**base_entry, "notes": "x" * 501},
            {
                **base_entry,
                "custom_activity_name": "Gardening",
                "activity": "walking",
            },
        ]

        for entry in invalid_entries:
            with self.subTest(entry=entry):
                response = self.client.put(
                    endpoint,
                    json={"activity_preferences": {"schedule": [entry]}},
                )
                self.assertEqual(response.status_code, 400)

    def test_weekly_activity_schedule_updates_in_place_and_is_user_scoped(self):
        self._sign_in_as(self.user_a_id)
        first_schedule = [{
            "day": "monday",
            "activity": "walking",
            "start_hour": 6,
            "end_hour": 8,
            "duration_minutes": 30,
        }]
        updated_schedule = [{
            "day": "friday",
            "activity": "cycling",
            "start_hour": 17,
            "end_hour": 19,
            "duration_minutes": 45,
        }]
        endpoint = "/api/preferences/activity-preferences"

        self.assertEqual(
            self.client.put(
                endpoint,
                json={"activity_preferences": {"schedule": first_schedule}},
            ).status_code,
            200,
        )
        updated = self.client.put(
            endpoint,
            json={"activity_preferences": {"schedule": updated_schedule}},
        )

        self.assertEqual(updated.status_code, 200)
        self.assertEqual(
            schedule_without_metadata(
                self.client.get(endpoint).json["activity_preferences"]
            )["schedule"],
            updated_schedule,
        )
        self.assertEqual(len(self.preferences.documents), 1)
        self.assertEqual(
            self.preferences.documents[0]["user_id"],
            self.user_a_id,
        )

        self._sign_in_as(self.user_b_id)
        self.assertIsNone(
            self.client.get(endpoint).json["activity_preferences"]
        )
        self.assertEqual(len(self.preferences.documents), 1)

    def test_activity_schedule_crud_is_individual_conflict_safe_and_user_scoped(self):
        self._sign_in_as(self.user_a_id)
        endpoint = "/api/preferences/activity-preferences/schedule"
        first = {
            "day": "monday",
            "activity": "walking",
            "start_hour": 7,
            "end_hour": 8,
            "duration_minutes": 30,
            "notes": "Bring water.",
        }
        second = {
            "day": "monday",
            "activity": "cycling",
            "start_hour": 8,
            "end_hour": 9,
            "duration_minutes": 45,
        }

        created_first = self.client.post(endpoint, json={"activity": first})
        created_second = self.client.post(endpoint, json={"activity": second})
        self.assertEqual(created_first.status_code, 201)
        self.assertEqual(created_second.status_code, 201)
        first_saved = created_first.json["activity"]
        second_saved = created_second.json["activity"]
        self.assertTrue(first_saved["id"])
        self.assertTrue(first_saved["created_at"])
        self.assertTrue(first_saved["updated_at"])
        self.assertEqual(
            len(self.client.get("/api/preferences/activity-preferences")
                .json["activity_preferences"]["schedule"]),
            2,
        )

        overlapping = self.client.post(endpoint, json={"activity": {
            **first,
            "start_hour": 7,
            "end_hour": 9,
        }})
        self.assertEqual(overlapping.status_code, 409)

        changed = {
            **first_saved,
            "day": "friday",
            "start_hour": 17,
            "end_hour": 18,
            "duration_minutes": 45,
            "notes": "Updated note.",
        }
        updated = self.client.put(
            f"{endpoint}/{first_saved['id']}",
            json={"activity": changed},
        )
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.json["activity"]["id"], first_saved["id"])
        self.assertEqual(updated.json["activity"]["created_at"], first_saved["created_at"])
        self.assertEqual(updated.json["activity"]["day"], "friday")
        persisted = updated.json["activity_preferences"]["schedule"]
        self.assertEqual(len(persisted), 2)
        self.assertEqual(
            next(item for item in persisted if item["id"] == second_saved["id"]),
            second_saved,
        )

        deleted = self.client.delete(f"{endpoint}/{second_saved['id']}")
        self.assertEqual(deleted.status_code, 200)
        self.assertEqual(
            [item["id"] for item in deleted.json["activity_preferences"]["schedule"]],
            [first_saved["id"]],
        )
        self._sign_in_as(self.user_b_id)
        self.assertIsNone(
            self.client.get("/api/preferences/activity-preferences")
            .json["activity_preferences"]
        )
        self.assertEqual(
            self.client.delete(f"{endpoint}/{first_saved['id']}").status_code,
            404,
        )

    def test_activity_schedule_requires_custom_name_and_migrates_existing_entries(self):
        self._sign_in_as(self.user_a_id)
        endpoint = "/api/preferences/activity-preferences"
        invalid = self.client.post(
            f"{endpoint}/schedule",
            json={"activity": {
                "day": "monday",
                "activity": "custom",
                "start_hour": 7,
                "end_hour": 8,
                "duration_minutes": 30,
            }},
        )
        self.assertEqual(invalid.status_code, 400)

        legacy = {
            "day": "thursday",
            "activity": "running",
            "start_hour": 6,
            "end_hour": 8,
            "duration_minutes": 60,
        }
        self.preferences.documents.append({
            "user_id": self.user_a_id,
            "activity_preferences": {"schedule": [legacy]},
        })
        loaded = self.client.get(endpoint)
        saved = loaded.json["activity_preferences"]["schedule"][0]
        self.assertEqual(schedule_without_metadata({
            "schedule": [saved],
        })["schedule"][0], legacy)
        self.assertTrue(saved["id"])
        self.assertTrue(saved["created_at"])
        self.assertTrue(saved["updated_at"])

    def test_activity_schedule_crud_requires_authentication(self):
        endpoint = "/api/preferences/activity-preferences/schedule"
        self.assertEqual(
            self.client.post(endpoint, json={"activity": {}}).status_code,
            401,
        )
        self.assertEqual(self.client.delete(f"{endpoint}/missing").status_code, 401)

    def test_activity_schedule_accepts_one_minute_and_persists_exact_future_times(self):
        self._sign_in_as(self.user_a_id)
        endpoint = "/api/preferences/activity-preferences/schedule"
        start = datetime.now(timezone.utc).replace(
            minute=0,
            second=0,
            microsecond=0,
        ) + timedelta(days=2)
        end = start + timedelta(minutes=1)
        date_key = start.date().isoformat()
        entry = {
            "day": start.strftime("%A").lower(),
            "activity": "walking",
            "start_hour": start.hour,
            "end_hour": min(24, start.hour + 1),
            "duration_minutes": 1,
            "scheduled_date": date_key,
            "start_time": start.isoformat(),
            "end_time": end.isoformat(),
            "time_zone": "UTC",
        }
        created = self.client.post(endpoint, json={"activity": entry})

        self.assertEqual(created.status_code, 201)
        saved = created.json["activity"]
        self.assertEqual(saved["scheduled_date"], date_key)
        self.assertEqual(saved["start_time"], entry["start_time"])
        self.assertEqual(saved["end_time"], entry["end_time"])
        self.assertEqual(saved["duration_minutes"], 1)

        invalid = self.client.post(endpoint, json={"activity": {
            **entry,
            "duration_minutes": 0,
        }})
        self.assertEqual(invalid.status_code, 400)

    def test_weekly_activity_schedule_write_failure_is_not_success(self):
        self._sign_in_as(self.user_a_id)
        with patch.object(
            self.preferences,
            "update_one",
            side_effect=PyMongoError("simulated isolated write failure"),
        ):
            response = self.client.put(
                "/api/preferences/activity-preferences",
                json={"activity_preferences": {"schedule": []}},
            )

        self.assertEqual(response.status_code, 503)
        self.assertIn("error", response.json)
        self.assertEqual(self.preferences.documents, [])

    def test_pollution_alert_preferences_require_authentication(self):
        self.assertEqual(
            self.client.get("/api/preferences/pollution-alerts").status_code,
            401,
        )
        self.assertEqual(
            self.client.put(
                "/api/preferences/pollution-alerts/enabled",
                json={"enabled": True},
            ).status_code,
            401,
        )
        self.assertEqual(
            self.client.put(
                "/api/preferences/pollution-alerts/browser-enabled",
                json={"enabled": True},
            ).status_code,
            401,
        )
        self.assertEqual(
            self.client.post(
                "/api/preferences/pollution-alerts/history-events",
                json={"alerts": []},
            ).status_code,
            401,
        )
        self.assertEqual(
            self.client.post(
                "/api/preferences/pollution-alerts/notification-check",
                json={"alert_ids": []},
            ).status_code,
            401,
        )
        self.assertEqual(
            self.client.delete(
                "/api/preferences/pollution-alerts/history"
            ).status_code,
            401,
        )

    def test_alert_settings_history_and_deduplication_are_account_specific(self):
        self._sign_in_as(self.user_a_id)
        default = self.client.get("/api/preferences/pollution-alerts")
        self.assertEqual(default.status_code, 200)
        self.assertTrue(default.json["alerts_enabled"])
        self.assertEqual(default.json["alert_history"], [])

        event = {
            "alerts": [
                {"id": "aqi-unhealthy", "title": "Unhealthy air quality"},
                {"id": "pollutant-pm2-5", "title": "PM2.5 reading is elevated"},
            ]
        }
        first_event = self.client.post(
            "/api/preferences/pollution-alerts/history-events",
            json=event,
        )
        duplicate_event = self.client.post(
            "/api/preferences/pollution-alerts/history-events",
            json=event,
        )
        self.assertTrue(first_event.json["recorded"])
        self.assertFalse(duplicate_event.json["recorded"])
        self.assertEqual(len(duplicate_event.json["alert_history"]), 1)
        datetime.fromisoformat(
            duplicate_event.json["alert_history"][0]["timestamp"]
        )

        first_notification = self.client.post(
            "/api/preferences/pollution-alerts/notification-check",
            json={"alert_ids": ["pollutant-pm2-5", "aqi-unhealthy"]},
        )
        duplicate_notification = self.client.post(
            "/api/preferences/pollution-alerts/notification-check",
            json={"alert_ids": ["aqi-unhealthy", "pollutant-pm2-5"]},
        )
        self.assertTrue(first_notification.json["should_notify"])
        self.assertFalse(duplicate_notification.json["should_notify"])

        changed_location = self.client.post(
            "/api/preferences/pollution-alerts/notification-check",
            json={
                "alert_ids": ["aqi-unhealthy", "pollutant-pm2-5"],
                "location": {
                    "name": "Mysuru",
                    "admin1": "Karnataka",
                    "country": "India",
                    "latitude": 12.2958,
                    "longitude": 76.6394,
                },
            },
        )
        self.assertTrue(changed_location.json["should_notify"])

        self._sign_in_as(self.user_b_id)
        other_account = self.client.get("/api/preferences/pollution-alerts")
        self.assertTrue(other_account.json["alerts_enabled"])
        self.assertEqual(other_account.json["alert_history"], [])
        other_notification = self.client.post(
            "/api/preferences/pollution-alerts/notification-check",
            json={"alert_ids": ["aqi-unhealthy", "pollutant-pm2-5"]},
        )
        self.assertTrue(other_notification.json["should_notify"])

        self._sign_in_as(self.user_a_id)
        persisted = self.client.get("/api/preferences/pollution-alerts")
        self.assertEqual(len(persisted.json["alert_history"]), 1)
        self.assertEqual(
            persisted.json["alert_history"][0]["id"],
            first_event.json["alert_history"][0]["id"],
        )

    def test_alert_setting_validation_and_disabled_state(self):
        self._sign_in_as(self.user_a_id)
        for payload in (
            {"enabled": "false"},
            {"enabled": 0},
            {"enabled": True, "user_id": str(self.user_b_id)},
        ):
            with self.subTest(payload=payload):
                response = self.client.put(
                    "/api/preferences/pollution-alerts/enabled",
                    json=payload,
                )
                self.assertEqual(response.status_code, 400)

        saved = self.client.put(
            "/api/preferences/pollution-alerts/enabled",
            json={"enabled": False},
        )
        self.assertEqual(saved.status_code, 200)
        self.assertFalse(saved.json["alerts_enabled"])

        event = self.client.post(
            "/api/preferences/pollution-alerts/history-events",
            json={
                "alerts": [
                    {"id": "aqi-unhealthy", "title": "Unhealthy air quality"}
                ]
            },
        )
        notification = self.client.post(
            "/api/preferences/pollution-alerts/notification-check",
            json={"alert_ids": ["aqi-unhealthy"]},
        )
        self.assertFalse(event.json["recorded"])
        self.assertEqual(event.json["alert_history"], [])
        self.assertFalse(notification.json["should_notify"])

    def test_email_alert_settings_require_a_valid_saved_location(self):
        self._sign_in_as(self.user_a_id)
        from services.pollution_alert_rules import DEFAULT_EMAIL_ALERT_PREFERENCES

        payload = {
            "enabled": True,
            "email_alert_preferences": DEFAULT_EMAIL_ALERT_PREFERENCES,
            "location": {
                "name": "Indiranagar",
                "admin1": "Karnataka",
                "country": "India",
                "latitude": 12.9716,
                "longitude": 77.6412,
                "timezone": "Asia/Kolkata",
                "source": "device",
                "selectionType": "gps",
            },
        }
        saved = self.client.put(
            "/api/preferences/pollution-alerts/email-settings",
            json=payload,
        )

        self.assertEqual(saved.status_code, 200)
        self.assertTrue(saved.json["email_alerts_enabled"])
        self.assertTrue(saved.json["email_verified"])
        self.assertEqual(saved.json["registered_email"], "asha@example.com")
        self.assertEqual(saved.json["email_alert_status"], "enabled")
        self.assertEqual(
            saved.json["email_alert_location"]["latitude"],
            12.9716,
        )
        stored = self.preferences.documents[0]
        self.assertNotIn("source", stored["email_alert_location"])
        self.assertEqual(
            stored["email_alert_preferences"]["aqi"]["threshold"],
            100.0,
        )

        self.users.documents[0]["email_verified"] = False
        status = self.client.get("/api/preferences/pollution-alerts")
        self.assertEqual(status.json["email_alert_status"], "verification_required")

        disabled = self.client.put(
            "/api/preferences/pollution-alerts/email-settings",
            json={
                **payload,
                "enabled": False,
                "location": None,
            },
        )
        self.assertEqual(disabled.status_code, 200)
        self.assertFalse(disabled.json["email_alerts_enabled"])
        self.assertIsNone(disabled.json["email_alert_location"])
        self.assertNotIn("email_alert_location", stored)

    def test_email_alert_settings_reject_invalid_thresholds_and_location(self):
        self._sign_in_as(self.user_a_id)
        from services.pollution_alert_rules import DEFAULT_EMAIL_ALERT_PREFERENCES

        payload = {
            "enabled": True,
            "email_alert_preferences": DEFAULT_EMAIL_ALERT_PREFERENCES,
            "location": {
                "name": "Mysuru",
                "latitude": 12.2958,
                "longitude": 76.6394,
            },
        }
        invalid_thresholds = {
            **DEFAULT_EMAIL_ALERT_PREFERENCES,
            "aqi": {"enabled": True, "threshold": float("inf")},
        }
        for invalid_payload in (
            {**payload, "email_alert_preferences": invalid_thresholds},
            {**payload, "location": {"name": "Missing coordinates"}},
        ):
            with self.subTest(payload=invalid_payload):
                response = self.client.put(
                    "/api/preferences/pollution-alerts/email-settings",
                    json=invalid_payload,
                )
                self.assertEqual(response.status_code, 400)
        self.assertEqual(self.preferences.documents, [])

    def test_unverified_user_cannot_enable_email_alerts(self):
        self._sign_in_as(self.user_b_id)
        from services.pollution_alert_rules import DEFAULT_EMAIL_ALERT_PREFERENCES

        location = {
            "name": "Mysuru",
            "admin1": "Karnataka",
            "country": "India",
            "latitude": 12.2958,
            "longitude": 76.6394,
            "timezone": "Asia/Kolkata",
        }
        email_settings = self.client.put(
            "/api/preferences/pollution-alerts/email-settings",
            json={
                "enabled": True,
                "email_alert_preferences": DEFAULT_EMAIL_ALERT_PREFERENCES,
                "location": location,
            },
        )
        self.assertEqual(email_settings.status_code, 409)

        combined_settings = self.client.put(
            "/api/preferences/pollution-alerts/notification-settings",
            json={
                "alerts_enabled": True,
                "email_alerts_enabled": True,
                "email_alert_preferences": DEFAULT_EMAIL_ALERT_PREFERENCES,
                "location": location,
            },
        )
        self.assertEqual(combined_settings.status_code, 409)
        self.assertEqual(self.preferences.documents, [])

        in_app_settings = self.client.put(
            "/api/preferences/pollution-alerts/notification-settings",
            json={
                "alerts_enabled": True,
                "email_alerts_enabled": False,
                "email_alert_preferences": DEFAULT_EMAIL_ALERT_PREFERENCES,
                "location": location,
            },
        )
        self.assertEqual(in_app_settings.status_code, 200)
        self.assertTrue(in_app_settings.json["alerts_enabled"])
        self.assertFalse(in_app_settings.json["email_alerts_enabled"])

    def test_notification_settings_save_dedicated_location_and_independent_channels(self):
        from services.pollution_alert_rules import DEFAULT_EMAIL_ALERT_PREFERENCES

        self._sign_in_as(self.user_a_id)
        location = {
            "name": "Mysuru",
            "admin1": "Karnataka",
            "country": "India",
            "latitude": 12.2958,
            "longitude": 76.6394,
            "timezone": "Asia/Kolkata",
            "selectionType": "manual",
        }
        with patch("user_preferences.send_notification_email") as send_email:
            saved = self.client.put(
                "/api/preferences/pollution-alerts/notification-settings",
                json={
                    "alerts_enabled": True,
                    "email_alerts_enabled": False,
                    "email_alert_preferences": DEFAULT_EMAIL_ALERT_PREFERENCES,
                    "location": location,
                },
            )
            disabled = self.client.put(
                "/api/preferences/pollution-alerts/notification-settings",
                json={
                    "alerts_enabled": False,
                    "email_alerts_enabled": False,
                    "email_alert_preferences": DEFAULT_EMAIL_ALERT_PREFERENCES,
                    "location": location,
                },
            )
            send_email.assert_not_called()

        self.assertEqual(saved.status_code, 200)
        self.assertTrue(saved.json["alerts_enabled"])
        self.assertFalse(saved.json["email_alerts_enabled"])
        self.assertEqual(saved.json["monitoring_location"]["name"], "Mysuru")
        self.assertEqual(
            self.preferences.documents[0]["notification_location"]["longitude"],
            76.6394,
        )
        self.assertNotIn("email_alert_location", self.preferences.documents[0])

        self.assertEqual(disabled.status_code, 200)
        self.assertFalse(disabled.json["alerts_enabled"])
        self.assertFalse(disabled.json["email_alerts_enabled"])

    def test_browser_notification_delivery_is_independent_of_in_app_preference(self):
        from services.pollution_alert_rules import DEFAULT_EMAIL_ALERT_PREFERENCES

        self._sign_in_as(self.user_a_id)
        location = {
            "name": "Mysuru",
            "admin1": "Karnataka",
            "country": "India",
            "latitude": 12.2958,
            "longitude": 76.6394,
        }
        saved = self.client.put(
            "/api/preferences/pollution-alerts/notification-settings",
            json={
                "alerts_enabled": False,
                "email_alerts_enabled": False,
                "browser_alerts_enabled": True,
                "email_alert_preferences": DEFAULT_EMAIL_ALERT_PREFERENCES,
                "location": location,
            },
        )
        self.assertEqual(saved.status_code, 200)

        browser_alert = self.client.post(
            "/api/preferences/pollution-alerts/notification-check",
            json={
                "alert_ids": ["aqi-unhealthy"],
                "location": location,
                "channel": "browser",
            },
        )
        duplicate_browser_alert = self.client.post(
            "/api/preferences/pollution-alerts/notification-check",
            json={
                "alert_ids": ["aqi-unhealthy"],
                "location": location,
                "channel": "browser",
            },
        )
        in_app_alert = self.client.post(
            "/api/preferences/pollution-alerts/notification-check",
            json={
                "alert_ids": ["aqi-unhealthy"],
                "location": location,
                "channel": "in_app",
            },
        )

        self.assertTrue(browser_alert.json["should_notify"])
        self.assertFalse(duplicate_browser_alert.json["should_notify"])
        self.assertFalse(in_app_alert.json["should_notify"])
        saved_preferences = self.preferences.documents[0]
        self.assertTrue(saved_preferences["browser_alerts_enabled"])
        self.assertFalse(saved_preferences["alerts_enabled"])
        self.assertIn(
            "browser_notification_signature",
            saved_preferences.get("alert_state", {}),
        )
        self.assertNotIn("notification_signature", saved_preferences.get("alert_state", {}))

    def test_browser_channel_toggle_preserves_other_notification_settings(self):
        from services.pollution_alert_rules import DEFAULT_EMAIL_ALERT_PREFERENCES

        self._sign_in_as(self.user_a_id)
        location = {
            "name": "Mysuru",
            "admin1": "Karnataka",
            "country": "India",
            "latitude": 12.2958,
            "longitude": 76.6394,
        }
        saved = self.client.put(
            "/api/preferences/pollution-alerts/notification-settings",
            json={
                "alerts_enabled": True,
                "email_alerts_enabled": False,
                "browser_alerts_enabled": True,
                "email_alert_preferences": DEFAULT_EMAIL_ALERT_PREFERENCES,
                "location": location,
            },
        )
        self.assertEqual(saved.status_code, 200)

        disabled = self.client.put(
            "/api/preferences/pollution-alerts/browser-enabled",
            json={"enabled": False},
        )
        self.assertEqual(disabled.status_code, 200)
        self.assertFalse(disabled.json["browser_alerts_enabled"])
        self.assertTrue(disabled.json["browser_alerts_enabled_configured"])
        stored = self.preferences.documents[0]
        self.assertTrue(stored["alerts_enabled"])
        self.assertFalse(stored["email_alerts_enabled"])
        self.assertEqual(stored["notification_location"]["name"], "Mysuru")
        self.assertEqual(
            stored["email_alert_preferences"],
            DEFAULT_EMAIL_ALERT_PREFERENCES,
        )

        browser_alert = self.client.post(
            "/api/preferences/pollution-alerts/notification-check",
            json={"alert_ids": ["aqi-unhealthy"], "channel": "browser"},
        )
        in_app_alert = self.client.post(
            "/api/preferences/pollution-alerts/notification-check",
            json={"alert_ids": ["aqi-unhealthy"], "channel": "in_app"},
        )
        self.assertFalse(browser_alert.json["should_notify"])
        self.assertTrue(in_app_alert.json["should_notify"])

    def test_notification_settings_reject_missing_location_or_invalid_threshold(self):
        from services.pollution_alert_rules import DEFAULT_EMAIL_ALERT_PREFERENCES

        self._sign_in_as(self.user_a_id)
        payload = {
            "alerts_enabled": True,
            "email_alerts_enabled": False,
            "email_alert_preferences": DEFAULT_EMAIL_ALERT_PREFERENCES,
            "location": None,
        }
        missing_location = self.client.put(
            "/api/preferences/pollution-alerts/notification-settings",
            json=payload,
        )
        self.assertEqual(missing_location.status_code, 400)

        invalid = {
            **payload,
            "alerts_enabled": False,
            "email_alert_preferences": {
                **DEFAULT_EMAIL_ALERT_PREFERENCES,
                "aqi": {"enabled": True, "threshold": -1},
            },
        }
        bad_threshold = self.client.put(
            "/api/preferences/pollution-alerts/notification-settings",
            json=invalid,
        )
        self.assertEqual(bad_threshold.status_code, 400)

    def test_notification_history_is_user_scoped_and_can_be_read_or_deleted(self):
        self._sign_in_as(self.user_a_id)
        notification_id = "a" * 24
        self.database["pollution_alert_notifications"].documents.extend([
            {
                "_id": notification_id,
                "user_id": self.user_a_id,
                "in_app_enabled": True,
                "read_at": None,
                "title": "AQI alert",
                "details": ["AQI exceeded threshold"],
                "created_at": datetime.now(timezone.utc),
            },
            {
                "_id": "b" * 24,
                "user_id": self.user_b_id,
                "in_app_enabled": True,
                "read_at": None,
                "title": "Private alert",
                "details": ["Private"],
                "created_at": datetime.now(timezone.utc),
            },
        ])

        history = self.client.get(
            "/api/preferences/pollution-alerts/notifications"
        )
        self.assertEqual(history.status_code, 200)
        self.assertEqual(history.json["unread_count"], 1)
        self.assertEqual(len(history.json["notifications"]), 1)
        self.assertEqual(history.json["worker_status"]["status"], "unavailable")
        self.database["worker_status"].documents.append({
            "_id": "pollution-alert-email-monitor",
            "worker_id": "test-worker",
            "status": "running",
            "heartbeat_at": datetime.now(timezone.utc),
            "last_cycle_at": datetime.now(timezone.utc),
            "poll_interval_seconds": 900,
        })
        self.database["worker_leases"].documents.append({
            "_id": "pollution-alert-email-scheduler",
            "owner": self.database["worker_status"].documents[0]["worker_id"],
            "lease_expires_at": datetime.now(timezone.utc) + timedelta(minutes=2),
        })
        live_status = self.client.get(
            "/api/preferences/pollution-alerts/notifications"
        )
        self.assertEqual(live_status.json["worker_status"]["status"], "active")

        read = self.client.put(
            f"/api/preferences/pollution-alerts/notifications/{notification_id}/read"
        )
        self.assertEqual(read.status_code, 200)
        self.assertEqual(read.json["unread_count"], 0)
        self.assertIsNotNone(
            self.database["pollution_alert_notifications"].documents[0]["read_at"]
        )

        deleted = self.client.delete(
            f"/api/preferences/pollution-alerts/notifications/{notification_id}"
        )
        self.assertEqual(deleted.status_code, 200)
        self.assertEqual(deleted.json["notifications"], [])
        self.assertEqual(
            self.database["pollution_alert_notifications"].documents[0]["user_id"],
            self.user_b_id,
        )

    def test_notification_history_is_empty_then_latest_first_without_writes(self):
        self._sign_in_as(self.user_a_id)
        endpoint = "/api/preferences/pollution-alerts/notifications"

        empty = self.client.get(endpoint)
        self.assertEqual(empty.status_code, 200)
        self.assertEqual(empty.json["notifications"], [])
        self.assertEqual(empty.json["unread_count"], 0)

        collection = self.database["pollution_alert_notifications"]
        now = datetime.now(timezone.utc)
        collection.documents.extend([
            {
                "_id": "c" * 24,
                "user_id": self.user_a_id,
                "in_app_enabled": True,
                "read_at": None,
                "title": "Older alert",
                "created_at": now - timedelta(minutes=5),
            },
            {
                "_id": "d" * 24,
                "user_id": self.user_a_id,
                "in_app_enabled": True,
                "read_at": None,
                "title": "Latest alert",
                "created_at": now,
            },
        ])
        original_count = len(collection.documents)

        refreshed = self.client.get(endpoint)
        self.assertEqual(refreshed.status_code, 200)
        self.assertEqual(
            [item["title"] for item in refreshed.json["notifications"]],
            ["Latest alert", "Older alert"],
        )
        self.assertEqual(len(collection.documents), original_count)
        self.assertEqual(refreshed.json["unread_count"], 2)

    def test_notification_history_reports_database_failure(self):
        self._sign_in_as(self.user_a_id)
        with patch(
            "user_preferences.get_database",
            side_effect=PyMongoError("database unavailable"),
        ):
            response = self.client.get(
                "/api/preferences/pollution-alerts/notifications"
            )

        self.assertEqual(response.status_code, 503)
        self.assertIn("error", response.json)

    def test_test_email_uses_registered_address_and_applies_cooldown(self):
        self._sign_in_as(self.user_a_id)
        with patch("user_preferences.send_notification_email") as send_email:
            response = self.client.post(
                "/api/preferences/pollution-alerts/test-email"
            )
            rate_limited = self.client.post(
                "/api/preferences/pollution-alerts/test-email"
            )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json["accepted"])
        self.assertEqual(send_email.call_args.args[0], self.user_a_id)
        self.assertTrue(send_email.call_args.kwargs["idempotency_key"])
        self.assertEqual(rate_limited.status_code, 429)
        self.assertEqual(
            self.preferences.documents[0]["pollution_alert_email_status"]["status"],
            "sent",
        )

    def test_test_email_requires_verification_and_records_provider_failure(self):
        self._sign_in_as(self.user_b_id)
        with patch("user_preferences.send_notification_email") as send_email:
            unverified = self.client.post(
                "/api/preferences/pollution-alerts/test-email"
            )
        self.assertEqual(unverified.status_code, 409)
        send_email.assert_not_called()

        self._sign_in_as(self.user_a_id)
        self.preferences.documents.append({
            "user_id": self.user_a_id,
            "test_email_last_attempt_at": datetime.now(timezone.utc)
            - timedelta(minutes=10),
        })
        with patch(
            "user_preferences.send_notification_email",
            side_effect=EmailDeliveryError(failure_type="provider_rejected"),
        ):
            failed = self.client.post(
                "/api/preferences/pollution-alerts/test-email"
            )
        self.assertEqual(failed.status_code, 502)
        self.assertEqual(
            self.preferences.documents[-1]["pollution_alert_email_status"][
                "error_type"
            ],
            "provider_rejected",
        )

    def test_alert_event_and_notification_validation(self):
        self._sign_in_as(self.user_a_id)
        invalid_events = [
            {"alerts": "not-a-list"},
            {"alerts": [{"id": "invalid id", "title": "Bad id"}]},
            {
                "alerts": [
                    {"id": "same-alert", "title": "One"},
                    {"id": "same-alert", "title": "Duplicate"},
                ]
            },
            {"alerts": [{"id": "valid-id", "title": "Valid", "extra": 1}]},
            {"alerts": [{"id": "valid-id", "title": "x" * 161}]},
        ]
        for payload in invalid_events:
            with self.subTest(payload=payload):
                response = self.client.post(
                    "/api/preferences/pollution-alerts/history-events",
                    json=payload,
                )
                self.assertEqual(response.status_code, 400)

        for payload in (
            {"alert_ids": "not-a-list"},
            {"alert_ids": ["invalid id"]},
            {"alert_ids": ["same-alert", "same-alert"]},
            {"alert_ids": [], "user_id": str(self.user_b_id)},
        ):
            with self.subTest(payload=payload):
                response = self.client.post(
                    "/api/preferences/pollution-alerts/notification-check",
                    json=payload,
                )
                self.assertEqual(response.status_code, 400)

        supported_pollutant_id = self.client.post(
            "/api/preferences/pollution-alerts/history-events",
            json={
                "alerts": [
                    {
                        "id": "pollutant-pm2_5",
                        "title": "PM2.5 reading is elevated",
                    }
                ]
            },
        )
        self.assertEqual(supported_pollutant_id.status_code, 200)
        self.assertTrue(supported_pollutant_id.json["recorded"])
        self.assertEqual(len(self.preferences.documents), 1)
        self.assertEqual(
            self.preferences.documents[0]["alert_history"][0]["details"],
            ["PM2.5 reading is elevated"],
        )

    def test_alert_history_can_be_deleted_and_cleared_per_account(self):
        self._sign_in_as(self.user_a_id)
        event = self.client.post(
            "/api/preferences/pollution-alerts/history-events",
            json={
                "alerts": [
                    {"id": "aqi-unhealthy", "title": "Unhealthy air quality"}
                ]
            },
        )
        entry_id = event.json["alert_history"][0]["id"]
        deleted = self.client.delete(
            f"/api/preferences/pollution-alerts/history/{entry_id}"
        )
        self.assertEqual(deleted.status_code, 200)
        self.assertEqual(deleted.json["alert_history"], [])

        self.client.post(
            "/api/preferences/pollution-alerts/history-events",
            json={
                "alerts": [
                    {"id": "pollutant-pm10", "title": "PM10 reading elevated"}
                ]
            },
        )
        cleared = self.client.delete(
            "/api/preferences/pollution-alerts/history"
        )
        self.assertEqual(cleared.status_code, 200)
        self.assertEqual(cleared.json["alert_history"], [])

    def test_alert_preferences_are_inaccessible_after_logout(self):
        self._sign_in_as(self.user_a_id)
        saved = self.client.put(
            "/api/preferences/pollution-alerts/enabled",
            json={"enabled": False},
        )
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(self.client.post("/api/auth/logout").status_code, 200)
        self.assertEqual(
            self.client.get("/api/preferences/pollution-alerts").status_code,
            401,
        )
        self._sign_in_as(self.user_a_id)
        persisted = self.client.get("/api/preferences/pollution-alerts")
        self.assertFalse(persisted.json["alerts_enabled"])

    def _legacy_migration_payload(self):
        return {
            "expected_account_id": str(self.user_a_id),
            "health_profile": {
                "age_group": "above_60",
                "respiratory_sensitivity": "asthma",
                "activity_level": "low",
                "exposure_hours": 3.5,
            },
            "activity_preferences": {
                "activity": "cycling",
                "duration": 2,
            },
            "alert_history": [
                {
                    "id": "1700000000000-abc123",
                    "timestamp": "2023-11-14T22:13:20.000Z",
                    "title": "Pollution alert",
                    "details": ["PM2.5 reading is elevated"],
                }
            ],
            "history_signature": (
                "aqi-unhealthy for sensitive groups|pollutant-pm2_5"
            ),
            "notification_signature": "pollutant-pm2_5",
        }

    def test_legacy_migration_imports_and_independently_reads_back_all_data(self):
        self._sign_in_as(self.user_a_id)
        payload = self._legacy_migration_payload()

        migrated = self.client.post(
            "/api/preferences/legacy-migration",
            json=payload,
        )
        self.assertEqual(migrated.status_code, 200)
        self.assertEqual(
            migrated.json["results"],
            {
                "health_profile": "migrated",
                "activity_preferences": "migrated",
                "alert_history": "migrated",
                "history_signature": "migrated",
                "notification_signature": "migrated",
            },
        )

        verified = self.client.get(
            "/api/preferences/legacy-migration-state",
            query_string={"expected_account_id": str(self.user_a_id)},
        )
        self.assertEqual(verified.status_code, 200)
        self.assertEqual(
            verified.json["health_profile"],
            payload["health_profile"],
        )
        self.assertEqual(
            verified.json["activity_preferences"],
            payload["activity_preferences"],
        )
        self.assertEqual(len(verified.json["alert_history"]), 1)
        self.assertEqual(
            verified.json["alert_history"][0]["title"],
            payload["alert_history"][0]["title"],
        )
        self.assertEqual(
            verified.json["history_signature"],
            "aqi-unhealthy-for-sensitive-groups|pollutant-pm2_5",
        )
        self.assertEqual(
            verified.json["notification_signature"],
            payload["notification_signature"],
        )

    def test_legacy_migration_readback_treats_naive_mongodb_timestamps_as_utc(self):
        self.preferences.documents.append(
            {
                "user_id": self.user_a_id,
                "alert_history": [
                    {
                        "id": "legacy-history",
                        "timestamp": datetime(2023, 11, 14, 22, 13, 20),
                        "title": "Pollution alert",
                        "details": ["PM2.5 reading is elevated"],
                    }
                ],
            }
        )
        self._sign_in_as(self.user_a_id)

        verified = self.client.get(
            "/api/preferences/legacy-migration-state",
            query_string={"expected_account_id": str(self.user_a_id)},
        )

        self.assertEqual(verified.status_code, 200)
        self.assertEqual(
            verified.json["alert_history"][0]["timestamp"],
            "2023-11-14T22:13:20+00:00",
        )

    def test_legacy_migration_retry_is_idempotent_and_does_not_duplicate_history(self):
        self._sign_in_as(self.user_a_id)
        payload = self._legacy_migration_payload()

        first = self.client.post(
            "/api/preferences/legacy-migration",
            json=payload,
        )
        retry = self.client.post(
            "/api/preferences/legacy-migration",
            json=payload,
        )

        self.assertEqual(first.status_code, 200)
        self.assertEqual(retry.status_code, 200)
        self.assertTrue(
            all(
                result == "already_present"
                for result in retry.json["results"].values()
            )
        )
        self.assertEqual(len(self.preferences.documents[0]["alert_history"]), 1)

    def test_legacy_migration_never_overwrites_existing_preferences(self):
        payload = self._legacy_migration_payload()
        existing_profile = {
            "age_group": "18_60",
            "respiratory_sensitivity": "none",
            "activity_level": "moderate",
            "exposure_hours": 1.0,
        }
        existing_activity = {"activity": "walking", "duration": 1}
        existing_history = [
            {
                "id": "existing-history-id",
                "timestamp": datetime(2024, 1, 1, tzinfo=timezone.utc),
                "title": "Saved Mongo alert",
                "details": ["Saved detail"],
            }
        ]
        self.preferences.documents.append(
            {
                "user_id": self.user_a_id,
                "health_profile": existing_profile,
                "activity_preferences": existing_activity,
                "alert_history": existing_history,
                "alert_state": {
                    "history_signature": "existing-history",
                    "notification_signature": "existing-notification",
                },
            }
        )
        self._sign_in_as(self.user_a_id)

        response = self.client.post(
            "/api/preferences/legacy-migration",
            json=payload,
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            set(response.json["results"].values()),
            {"conflict"},
        )
        stored = self.preferences.documents[0]
        self.assertEqual(stored["health_profile"], existing_profile)
        self.assertEqual(stored["activity_preferences"], existing_activity)
        self.assertEqual(stored["alert_history"], existing_history)
        self.assertEqual(
            stored["alert_state"]["history_signature"],
            "existing-history",
        )
        self.assertEqual(
            stored["alert_state"]["notification_signature"],
            "existing-notification",
        )

    def test_legacy_migration_rejects_invalid_data_and_keeps_other_sections(self):
        self._sign_in_as(self.user_a_id)
        payload = self._legacy_migration_payload()
        payload["health_profile"] = {"age_group": "invalid"}
        payload["activity_preferences"] = {
            "activity": "walking",
            "duration": True,
        }
        payload["alert_history"] = [{"unexpected": "shape"}]
        payload["history_signature"] = "invalid signature!"

        response = self.client.post(
            "/api/preferences/legacy-migration",
            json=payload,
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["results"]["health_profile"], "invalid")
        self.assertEqual(
            response.json["results"]["activity_preferences"],
            "invalid",
        )
        self.assertEqual(response.json["results"]["alert_history"], "invalid")
        self.assertEqual(
            response.json["results"]["history_signature"],
            "invalid",
        )
        self.assertEqual(
            response.json["results"]["notification_signature"],
            "migrated",
        )
        self.assertNotIn("health_profile", self.preferences.documents[0])

    def test_legacy_migration_is_authenticated_and_account_guarded(self):
        payload = self._legacy_migration_payload()
        self.assertEqual(
            self.client.post(
                "/api/preferences/legacy-migration",
                json=payload,
            ).status_code,
            401,
        )
        self.assertEqual(
            self.client.get(
                "/api/preferences/legacy-migration-state"
            ).status_code,
            401,
        )

        self._sign_in_as(self.user_b_id)
        self.assertEqual(
            self.client.post(
                "/api/preferences/legacy-migration",
                json=payload,
            ).status_code,
            409,
        )
        self.assertEqual(
            self.client.get(
                "/api/preferences/legacy-migration-state",
                query_string={"expected_account_id": str(self.user_a_id)},
            ).status_code,
            409,
        )
        self.assertEqual(self.preferences.documents, [])

    def test_legacy_migration_reports_database_failure(self):
        self._sign_in_as(self.user_a_id)
        with patch(
            "user_preferences.get_database",
            side_effect=RuntimeError("database unavailable"),
        ):
            response = self.client.post(
                "/api/preferences/legacy-migration",
                json=self._legacy_migration_payload(),
            )
        self.assertEqual(response.status_code, 503)
