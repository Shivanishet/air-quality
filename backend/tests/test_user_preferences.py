from copy import deepcopy
from datetime import datetime, timezone
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from bson import ObjectId
from flask import Flask

from auth import auth_blueprint
from user_preferences import (
    USER_PREFERENCES_INDEX_NAME,
    user_preferences_blueprint,
)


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
            target = target.setdefault(part, {})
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


class FakeDatabase:
    def __init__(self, users, preferences):
        self.collections = {
            "users": users,
            "user_preferences": preferences,
        }

    def __getitem__(self, name):
        return self.collections[name]


class UserPreferencesRoutesTest(unittest.TestCase):
    def setUp(self):
        self.user_a_id = ObjectId()
        self.user_b_id = ObjectId()
        self.users = FakeCollection(
            [
                {"_id": self.user_a_id},
                {"_id": self.user_b_id},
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
