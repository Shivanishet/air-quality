from copy import deepcopy
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from bson import ObjectId
from pymongo.errors import DuplicateKeyError

from services.email_service import EmailDeliveryError
from services.pollution_alert_rules import (
    DEFAULT_EMAIL_ALERT_PREFERENCES,
    evaluate_email_alerts,
    normalize_email_alert_preferences,
)
from services.pollution_alert_worker import (
    _acquire_lease,
    _email_quiet_hours_end,
    run_monitoring_cycle,
    run_forever,
)


_MISSING = object()


class FakeCollection:
    def __init__(self, documents=None):
        self.documents = deepcopy(documents or [])
        self.indexes = {}

    def create_index(self, keys, **options):
        self.indexes[options.get("name", str(keys))] = options
        return options.get("name", str(keys))

    @staticmethod
    def _value(document, path):
        value = document
        for part in path.split("."):
            if not isinstance(value, dict) or part not in value:
                return _MISSING
            value = value[part]
        return value

    @classmethod
    def _matches(cls, document, query):
        for key, expected in query.items():
            if key == "$or":
                if not any(cls._matches(document, item) for item in expected):
                    return False
                continue
            actual = cls._value(document, key)
            if isinstance(expected, dict):
                if "$exists" in expected and (actual is not _MISSING) != expected["$exists"]:
                    return False
                if "$lte" in expected and (
                    actual is _MISSING or actual > expected["$lte"]
                ):
                    return False
                if "$nin" in expected and actual in expected["$nin"]:
                    return False
                if "$ne" in expected and actual == expected["$ne"]:
                    return False
            elif actual != expected:
                return False
        return True

    def find(self, query=None, projection=None):
        return [
            deepcopy(item)
            for item in self.documents
            if self._matches(item, query or {})
        ]

    def find_one(self, query, projection=None):
        return next(
            (
                deepcopy(item)
                for item in self.documents
                if self._matches(item, query)
            ),
            None,
        )

    @staticmethod
    def _set_path(document, path, value):
        parts = path.split(".")
        target = document
        for part in parts[:-1]:
            target = target.setdefault(part, {})
        target[parts[-1]] = deepcopy(value)

    @classmethod
    def _apply(cls, document, update):
        for path, value in update.get("$setOnInsert", {}).items():
            cls._set_path(document, path, value)
        for path, value in update.get("$set", {}).items():
            cls._set_path(document, path, value)
        for path in update.get("$unset", {}):
            parts = path.split(".")
            target = document
            for part in parts[:-1]:
                target = target.get(part, {})
                if not isinstance(target, dict):
                    break
            else:
                target.pop(parts[-1], None)
        for path, value in update.get("$push", {}).items():
            current = cls._value(document, path)
            current = [] if current is _MISSING else list(current)
            if "$each" in value:
                position = value.get("$position", len(current))
                current[position:position] = deepcopy(value["$each"])
                if "$slice" in value:
                    current = current[:value["$slice"]]
            else:
                current.append(deepcopy(value))
            cls._set_path(document, path, current)

    def update_one(self, query, update, upsert=False):
        for document in self.documents:
            if self._matches(document, query):
                before = deepcopy(document)
                self._apply(document, update)
                return SimpleNamespace(
                    matched_count=1,
                    modified_count=int(document != before),
                    upserted_id=None,
                )
        if upsert:
            document = {
                key: value
                for key, value in query.items()
                if not key.startswith("$") and not isinstance(value, dict)
            }
            self._apply(document, update)
            self.documents.append(document)
            return SimpleNamespace(
                matched_count=0,
                modified_count=0,
                upserted_id=document.get("_id"),
            )
        return SimpleNamespace(matched_count=0, modified_count=0, upserted_id=None)

    def update_many(self, query, update):
        matched = modified = 0
        for document in self.documents:
            if self._matches(document, query):
                matched += 1
                before = deepcopy(document)
                self._apply(document, update)
                modified += int(document != before)
        return SimpleNamespace(matched_count=matched, modified_count=modified)

    def insert_one(self, document):
        if any(item.get("_id") == document.get("_id") for item in self.documents):
            raise DuplicateKeyError("duplicate event")
        self.documents.append(deepcopy(document))
        return SimpleNamespace(inserted_id=document.get("_id"))


class FakeDatabase:
    def __init__(self, users, preferences):
        self.collections = {
            "users": FakeCollection(users),
            "user_preferences": FakeCollection(preferences),
            "pollution_alert_email_events": FakeCollection(),
            "pollution_alert_notifications": FakeCollection(),
            "worker_leases": FakeCollection(),
            "worker_status": FakeCollection(),
        }

    def __getitem__(self, name):
        return self.collections[name]


class PollutionAlertWorkerTests(unittest.TestCase):
    def setUp(self):
        self.user_id = ObjectId()
        self.location = {
            "name": "Indiranagar",
            "admin1": "Karnataka",
            "country": "India",
            "latitude": 12.9716,
            "longitude": 77.6412,
            "timezone": "Asia/Kolkata",
        }
        self.preferences = {
            "aqi": {"enabled": True, "threshold": 100},
            "pollutants": {
                key: {
                    "enabled": key == "pm2_5",
                    "threshold": threshold["threshold"],
                }
                for key, threshold in
                DEFAULT_EMAIL_ALERT_PREFERENCES["pollutants"].items()
            },
        }
        self.database = self._database([{
            "user_id": self.user_id,
            "email_alerts_enabled": True,
            "email_alert_preferences": deepcopy(self.preferences),
            "email_alert_location": deepcopy(self.location),
        }])
        self.now = datetime.now(timezone.utc)
        self.reading = {
            "us_aqi": 150,
            "pollutants": {"pm2_5": 20},
            "timestamp": self.now.isoformat(),
            "timezone": "UTC",
            "data_source": "Open-Meteo Air Quality API",
        }
        self.fetcher = Mock(return_value=deepcopy(self.reading))
        self.sender = Mock()

    def _database(self, preferences):
        return FakeDatabase(
            [{
                "_id": self.user_id,
                "email": "asha@example.com",
                "email_verified": True,
            }],
            preferences,
        )

    def _cycle(self, advance_seconds=0):
        return run_monitoring_cycle(
            self.database,
            fetcher=self.fetcher,
            sender=self.sender,
            now=self.now + timedelta(seconds=advance_seconds),
        )

    def test_verified_user_receives_email_and_history_is_persisted(self):
        result = self._cycle()

        self.assertEqual(result["emails_sent"], 2)
        self.assertEqual(self.sender.call_count, 2)
        first_call = self.sender.call_args_list[0]
        self.assertEqual(first_call.args[0], self.user_id)
        self.assertIn("Indiranagar", first_call.args[2])
        self.assertIn("AQI", first_call.args[2])
        self.assertIn(self.reading["timestamp"], first_call.args[2])
        self.assertIn("Open AIGuard AI alerts", first_call.args[2])
        self.assertTrue(first_call.kwargs["idempotency_key"])
        history = self.database["user_preferences"].documents[0]["alert_history"]
        self.assertEqual(len(history), 2)
        self.assertTrue(all(item["channel"] == "email" for item in history))

    def test_unverified_and_disabled_users_are_not_sent_email(self):
        self.database["users"].documents[0]["email_verified"] = False
        self.assertEqual(self._cycle()["emails_sent"], 0)
        self.sender.assert_not_called()

        self.database["users"].documents[0]["email_verified"] = True
        self.database["user_preferences"].documents[0][
            "email_alerts_enabled"
        ] = False
        self.assertEqual(self._cycle(advance_seconds=1)["emails_sent"], 0)
        self.sender.assert_not_called()

    def test_email_alerts_are_deferred_to_0700_in_location_timezone(self):
        quiet_now = datetime(2026, 12, 7, 17, 0, tzinfo=timezone.utc)
        quiet_end = _email_quiet_hours_end("Asia/Kolkata", quiet_now)
        self.assertEqual(
            quiet_end,
            datetime(2026, 12, 8, 1, 30, tzinfo=timezone.utc),
        )
        self.assertIsNone(
            _email_quiet_hours_end(
                "Asia/Kolkata",
                datetime(2026, 12, 7, 8, 0, tzinfo=timezone.utc),
            )
        )
        self.assertEqual(
            _email_quiet_hours_end(
                "Asia/Kolkata",
                datetime(2026, 12, 8, 1, 0, tzinfo=timezone.utc),
            ),
            datetime(2026, 12, 8, 1, 30, tzinfo=timezone.utc),
        )
        self.assertIsNone(
            _email_quiet_hours_end(
                "Asia/Kolkata",
                datetime(2026, 12, 8, 1, 30, tzinfo=timezone.utc),
            )
        )

        self.now = quiet_now
        self.reading["timestamp"] = quiet_now.isoformat()
        self.fetcher.return_value = deepcopy(self.reading)
        result = self._cycle()
        self.assertEqual(result["emails_sent"], 0)
        self.sender.assert_not_called()
        self.assertEqual(
            len(self.database["pollution_alert_email_events"].documents),
            2,
        )

        self.now = quiet_end
        self.reading["timestamp"] = quiet_end.isoformat()
        self.fetcher.return_value = deepcopy(self.reading)
        result = self._cycle()
        self.assertEqual(result["emails_sent"], 2)
        self.assertEqual(self.sender.call_count, 2)

    def test_configured_thresholds_can_trigger_or_suppress_alerts(self):
        self.reading.update({
            "us_aqi": 90,
            "pollutants": {"pm2_5": 10},
        })
        self.fetcher.return_value = deepcopy(self.reading)
        self.assertEqual(self._cycle()["emails_sent"], 0)
        self.sender.assert_not_called()

        self.reading["pollutants"]["pm2_5"] = 20
        self.fetcher.return_value = deepcopy(self.reading)
        self.assertEqual(self._cycle(advance_seconds=1)["emails_sent"], 1)
        self.assertEqual(self.sender.call_args.args[1], "AIGuard pollution alert: PM2.5 threshold exceeded")

    def test_repeated_condition_sends_once_and_new_crossing_sends_again(self):
        self.assertEqual(self._cycle()["emails_sent"], 2)
        self.assertEqual(self._cycle(advance_seconds=1)["emails_sent"], 0)

        self.reading.update({"us_aqi": 50, "pollutants": {"pm2_5": 5}})
        self.fetcher.return_value = deepcopy(self.reading)
        self.assertEqual(self._cycle(advance_seconds=2)["emails_sent"], 0)

        self.reading.update({"us_aqi": 150, "pollutants": {"pm2_5": 20}})
        self.fetcher.return_value = deepcopy(self.reading)
        self.assertEqual(self._cycle(advance_seconds=3)["emails_sent"], 2)
        self.assertEqual(self.sender.call_count, 4)

    def test_sent_event_prevents_duplicate_if_worker_stops_before_state_write(self):
        self.assertEqual(self._cycle()["emails_sent"], 2)
        preference = self.database["user_preferences"].documents[0]
        preference.pop("email_alert_state", None)

        self.assertEqual(self._cycle(advance_seconds=1)["emails_sent"], 0)
        self.assertEqual(self.sender.call_count, 2)
        self.assertEqual(
            len(self.database["pollution_alert_email_events"].documents),
            2,
        )

    def test_delivery_failure_retries_with_same_resend_idempotency_key(self):
        self.sender.side_effect = [EmailDeliveryError(), None, None]
        first = self._cycle()
        self.assertEqual(first["emails_sent"], 1)
        pending = [
            event for event in self.database[
                "pollution_alert_email_events"
            ].documents if event["status"] == "pending"
        ]
        self.assertEqual(len(pending), 1)
        failed_notification = next(
            item
            for item in self.database[
                "pollution_alert_notifications"
            ].documents
            if item["_id"] == pending[0]["history_id"]
        )
        self.assertEqual(failed_notification["email_status"], "failed")
        failed_call_key = self.sender.call_args_list[0].kwargs["idempotency_key"]

        self._cycle(advance_seconds=1)
        self.assertEqual(
            self.sender.call_args_list[2].kwargs["idempotency_key"],
            failed_call_key,
        )
        self.assertEqual(
            len(self.database["user_preferences"].documents[0]["alert_history"]),
            2,
        )

    def test_multiple_users_use_independent_thresholds_and_shared_fetch(self):
        second_user = ObjectId()
        second_preferences = {
            "user_id": second_user,
            "email_alerts_enabled": True,
            "email_alert_preferences": deepcopy(self.preferences),
            "email_alert_location": deepcopy(self.location),
        }
        second_preferences["email_alert_preferences"]["aqi"]["threshold"] = 200
        second_preferences["email_alert_preferences"]["pollutants"]["pm2_5"] = {
            "enabled": False,
            "threshold": 15,
        }
        self.database["users"].documents.append({
            "_id": second_user,
            "email": "bala@example.com",
            "email_verified": True,
        })
        self.database["user_preferences"].documents.append(second_preferences)

        result = self._cycle()

        self.assertEqual(result["users_checked"], 2)
        self.assertEqual(result["emails_sent"], 2)
        self.fetcher.assert_called_once()
        sent_user_ids = [call.args[0] for call in self.sender.call_args_list]
        self.assertEqual(sent_user_ids, [self.user_id, self.user_id])

    def test_worker_cycle_needs_no_frontend_and_lease_blocks_second_worker(self):
        result = self._cycle()
        self.assertFalse(result["skipped"])
        lease_database = self._database([])
        self.assertTrue(
            _acquire_lease(
                lease_database,
                "first-worker",
                self.now,
                lease_seconds=300,
            )
        )
        self.assertFalse(
            _acquire_lease(
                lease_database,
                "second-worker",
                self.now + timedelta(seconds=1),
                lease_seconds=300,
            )
        )

    def test_in_app_alerts_run_without_email_and_deduplicate_until_recrossing(self):
        preference = self.database["user_preferences"].documents[0]
        preference["alerts_enabled"] = True
        preference["email_alerts_enabled"] = False
        preference["notification_location"] = deepcopy(self.location)

        first = self._cycle()
        self.assertEqual(first["emails_sent"], 0)
        self.sender.assert_not_called()
        notifications = self.database["pollution_alert_notifications"].documents
        self.assertEqual(len(notifications), 2)
        self.assertTrue(all(item["in_app_enabled"] for item in notifications))
        self.assertTrue(all(item["read_at"] is None for item in notifications))

        self._cycle(advance_seconds=1)
        self.assertEqual(len(notifications), 2)

        self.reading.update({"us_aqi": 50, "pollutants": {"pm2_5": 5}})
        self.fetcher.return_value = deepcopy(self.reading)
        self._cycle(advance_seconds=2)
        self.assertFalse(any(
            item["condition_active"] for item in notifications
        ))

        self.reading.update({"us_aqi": 150, "pollutants": {"pm2_5": 20}})
        self.fetcher.return_value = deepcopy(self.reading)
        self._cycle(advance_seconds=3)
        self.assertEqual(len(notifications), 4)

    def test_notification_location_takes_priority_over_email_location(self):
        preference = self.database["user_preferences"].documents[0]
        dedicated_location = {
            **self.location,
            "name": "Mysuru",
            "latitude": 12.2958,
            "longitude": 76.6394,
        }
        preference["notification_location"] = dedicated_location

        self._cycle()

        self.assertEqual(self.fetcher.call_args.args[0]["name"], "Mysuru")
        self.assertTrue(all(
            item["location"].startswith("Mysuru")
            for item in self.database[
                "pollution_alert_notifications"
            ].documents
        ))

    def test_worker_loop_publishes_and_clears_its_runtime_status(self):
        class StopAfterFirstWait:
            stopped = False

            def is_set(self):
                return self.stopped

            def wait(self, _seconds):
                self.stopped = True
                return True

        status = self.database["worker_status"]

        def verify_running_cycle():
            self.assertEqual(
                status.find_one({
                    "_id": "pollution-alert-email-monitor",
                })["status"],
                "running",
            )
            return {"skipped": False, "users_checked": 2, "emails_sent": 1}

        with patch(
            "services.pollution_alert_worker.get_database",
            return_value=self.database,
        ), patch(
            "services.pollution_alert_worker.run_monitoring_cycle",
            side_effect=verify_running_cycle,
        ):
            run_forever(
                stop_event=StopAfterFirstWait(),
                interval_seconds=60,
            )

        self.assertEqual(
            status.find_one({
                "_id": "pollution-alert-email-monitor",
            })["status"],
            "stopped",
        )


class PollutionAlertRulesTests(unittest.TestCase):
    def test_threshold_preferences_are_validated_and_alerts_use_strict_crossing(self):
        normalized = normalize_email_alert_preferences(
            DEFAULT_EMAIL_ALERT_PREFERENCES
        )
        self.assertIsNotNone(normalized)
        reading = {"us_aqi": 100, "pollutants": {"pm2_5": 15}}
        self.assertEqual(evaluate_email_alerts(reading, normalized), [])

        reading["us_aqi"] = 101
        reading["pollutants"]["pm2_5"] = 15.1
        alerts = evaluate_email_alerts(reading, normalized)
        self.assertEqual(
            {alert["id"] for alert in alerts},
            {"aqi-threshold", "pollutant-pm2_5"},
        )
        self.assertIsNone(normalize_email_alert_preferences({
            "aqi": {"enabled": True, "threshold": -1},
            "pollutants": DEFAULT_EMAIL_ALERT_PREFERENCES["pollutants"],
        }))


if __name__ == "__main__":
    unittest.main()
