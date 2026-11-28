from datetime import datetime, timezone
import math
import re

from bson import ObjectId
from bson.errors import InvalidId
from flask import Blueprint, current_app, jsonify, request, session
from pymongo.errors import PyMongoError

from database.connection import get_database


user_preferences_blueprint = Blueprint(
    "user_preferences",
    __name__,
    url_prefix="/api/preferences",
)
USER_PREFERENCES_INDEX_NAME = "user_preferences_user_id_unique"

HEALTH_PROFILE_FIELDS = {
    "age_group": {"under_18", "18_60", "above_60"},
    "respiratory_sensitivity": {"none", "asthma", "allergies"},
    "activity_level": {"low", "moderate", "high"},
}
ACTIVITY_PREFERENCES_ACTIVITIES = {
    "walking",
    "running",
    "cycling",
    "outdoor_work",
}
ACTIVITY_PREFERENCES_DURATIONS = {1, 2, 3}
ALERT_HISTORY_LIMIT = 10
ALERT_ENABLED_DEFAULT = True
ALERT_ID_PATTERN = re.compile(r"^[a-z0-9_-]{1,80}$")
ALERT_TITLE_MAX_LENGTH = 160


@user_preferences_blueprint.after_request
def prevent_preferences_response_caching(response):
    response.headers["Cache-Control"] = "no-store"
    return response


def _preferences_collection():
    preferences = get_database()["user_preferences"]
    preferences.create_index(
        "user_id",
        unique=True,
        name=USER_PREFERENCES_INDEX_NAME,
    )
    return preferences


def _current_user_id():
    user_id = session.get("user_id")
    if not user_id:
        return None
    try:
        return ObjectId(user_id)
    except (InvalidId, TypeError):
        return None


def _validate_health_profile(profile):
    if not isinstance(profile, dict):
        return None

    required_fields = set(HEALTH_PROFILE_FIELDS) | {"exposure_hours"}
    if set(profile) != required_fields:
        return None

    normalized = {}
    for field, allowed_values in HEALTH_PROFILE_FIELDS.items():
        value = profile.get(field)
        if not isinstance(value, str) or value not in allowed_values:
            return None
        normalized[field] = value

    exposure_hours = profile.get("exposure_hours")
    if isinstance(exposure_hours, bool):
        return None
    try:
        exposure_hours = float(exposure_hours)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(exposure_hours) or not 0 <= exposure_hours <= 24:
        return None
    normalized["exposure_hours"] = exposure_hours
    return normalized


def _validate_activity_preferences(preferences):
    if not isinstance(preferences, dict) or set(preferences) != {
        "activity",
        "duration",
    }:
        return None

    activity = preferences.get("activity")
    duration = preferences.get("duration")
    if not isinstance(activity, str) or activity not in ACTIVITY_PREFERENCES_ACTIVITIES:
        return None
    if (
        isinstance(duration, bool)
        or not isinstance(duration, int)
        or duration not in ACTIVITY_PREFERENCES_DURATIONS
    ):
        return None
    return {"activity": activity, "duration": duration}


def _validate_alert_items(alerts):
    if not isinstance(alerts, list) or len(alerts) > 16:
        return None

    normalized = []
    seen_ids = set()
    for alert in alerts:
        if not isinstance(alert, dict) or set(alert) != {"id", "title"}:
            return None
        alert_id = alert.get("id")
        title = alert.get("title")
        if (
            not isinstance(alert_id, str)
            or not ALERT_ID_PATTERN.fullmatch(alert_id)
            or alert_id in seen_ids
            or not isinstance(title, str)
            or not title.strip()
            or len(title) > ALERT_TITLE_MAX_LENGTH
        ):
            return None
        seen_ids.add(alert_id)
        normalized.append({"id": alert_id, "title": title.strip()})
    return normalized


def _validate_alert_ids(alert_ids):
    if not isinstance(alert_ids, list) or len(alert_ids) > 16:
        return None
    if any(
        not isinstance(alert_id, str)
        or not ALERT_ID_PATTERN.fullmatch(alert_id)
        for alert_id in alert_ids
    ):
        return None
    if len(set(alert_ids)) != len(alert_ids):
        return None
    return sorted(alert_ids)


def _validate_legacy_alert_history(history):
    if not isinstance(history, list) or len(history) > ALERT_HISTORY_LIMIT:
        return None

    normalized = []
    seen_ids = set()
    for entry in history:
        if not isinstance(entry, dict) or set(entry) != {
            "id",
            "timestamp",
            "title",
            "details",
        }:
            return None
        entry_id = entry.get("id")
        timestamp = entry.get("timestamp")
        title = entry.get("title")
        details = entry.get("details")
        if (
            not isinstance(entry_id, str)
            or not entry_id
            or len(entry_id) > 100
            or entry_id in seen_ids
            or not isinstance(timestamp, str)
            or not isinstance(title, str)
            or not title.strip()
            or len(title) > ALERT_TITLE_MAX_LENGTH
            or not isinstance(details, list)
            or not 1 <= len(details) <= 16
            or any(
                not isinstance(detail, str)
                or not detail.strip()
                or len(detail) > ALERT_TITLE_MAX_LENGTH
                for detail in details
            )
        ):
            return None
        try:
            parsed_timestamp = datetime.fromisoformat(
                timestamp.replace("Z", "+00:00")
            )
        except ValueError:
            return None
        if parsed_timestamp.tzinfo is None:
            return None
        seen_ids.add(entry_id)
        normalized.append({
            "timestamp": parsed_timestamp.astimezone(timezone.utc),
            "title": title.strip(),
            "details": [detail.strip() for detail in details],
        })
    return normalized


def _validate_legacy_alert_signature(signature):
    if not isinstance(signature, str) or len(signature) > 1600:
        return None
    if signature == "":
        return ""
    alert_ids = signature.split("|")
    if len(alert_ids) > 16:
        return None
    normalized_ids = [
        re.sub(r"\s+", "-", alert_id.strip().lower())
        for alert_id in alert_ids
    ]
    if (
        any(
            not re.fullmatch(r"[a-z0-9_-]{1,80}", alert_id)
            for alert_id in normalized_ids
        )
        or len(set(normalized_ids)) != len(normalized_ids)
    ):
        return None
    return "|".join(sorted(normalized_ids))


def _nested_value(document, path):
    value = document
    for part in path.split("."):
        if not isinstance(value, dict):
            return None
        value = value.get(part)
    return value


def _legacy_history_matches(stored, incoming):
    if not isinstance(stored, list) or len(stored) != len(incoming):
        return False
    for stored_entry, incoming_entry in zip(stored, incoming):
        stored_timestamp = stored_entry.get("timestamp")
        if isinstance(stored_timestamp, datetime):
            if stored_timestamp.tzinfo is None:
                stored_timestamp = stored_timestamp.replace(
                    tzinfo=timezone.utc
                )
            stored_timestamp = stored_timestamp.astimezone(timezone.utc)
        else:
            try:
                stored_timestamp = datetime.fromisoformat(
                    stored_timestamp.replace("Z", "+00:00")
                ).astimezone(timezone.utc)
            except (AttributeError, TypeError, ValueError):
                return False
        if (
            stored_timestamp != incoming_entry["timestamp"]
            or stored_entry.get("title") != incoming_entry["title"]
            or stored_entry.get("details") != incoming_entry["details"]
        ):
            return False
    return True


def _store_legacy_value(preferences, user_id, path, value, now, empty_values=()):
    query = {"user_id": user_id}
    if empty_values:
        query["$or"] = [
            {path: {"$exists": False}},
            {path: {"$in": list(empty_values)}},
        ]
    else:
        query[path] = {"$exists": False}

    result = preferences.update_one(
        query,
        {"$set": {path: value, "updated_at": now}},
    )
    document = preferences.find_one({"user_id": user_id}) or {}
    existing = _nested_value(document, path)
    if path == "alert_history":
        matches = _legacy_history_matches(existing, value)
    else:
        matches = existing == value
    if matches:
        return "migrated" if result.modified_count else "already_present"
    return "conflict"


def _ensure_alert_preferences_document(preferences, user_id, now):
    preferences.update_one(
        {"user_id": user_id},
        {
            "$setOnInsert": {
                "user_id": user_id,
                "created_at": now,
                "alerts_enabled": ALERT_ENABLED_DEFAULT,
                "alert_history": [],
                "alert_state": {
                    "history_signature": "",
                    "notification_signature": "",
                },
            }
        },
        upsert=True,
    )


def _format_alert_timestamp(value):
    if not isinstance(value, datetime):
        return value
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat()


def _read_pollution_alert_preferences(preferences, user_id):
    document = preferences.find_one(
        {"user_id": user_id},
        {
            "_id": 0,
            "alerts_enabled": 1,
            "alert_history": 1,
        },
    )
    if document is None:
        return {
            "alerts_enabled": ALERT_ENABLED_DEFAULT,
            "alert_history": [],
        }
    alert_history = document.get("alert_history", [])
    return {
        "alerts_enabled": document.get(
            "alerts_enabled",
            ALERT_ENABLED_DEFAULT,
        ),
        "alert_history": [
            {
                **entry,
                "timestamp": _format_alert_timestamp(
                    entry.get("timestamp")
                ),
            }
            for entry in alert_history
        ],
    }


def _read_legacy_migration_state(preferences, user_id):
    document = preferences.find_one({"user_id": user_id}) or {}
    alert_state = document.get("alert_state", {})
    return {
        "health_profile": document.get("health_profile"),
        "activity_preferences": document.get("activity_preferences"),
        "alert_history": _read_pollution_alert_preferences(
            preferences,
            user_id,
        )["alert_history"],
        "history_signature": alert_state.get("history_signature", ""),
        "notification_signature": alert_state.get(
            "notification_signature",
            "",
        ),
    }


def _database_unavailable(error):
    current_app.logger.error(
        "User preference database operation failed (%s).",
        type(error).__name__,
    )
    return jsonify({"error": "User preferences are temporarily unavailable."}), 503


@user_preferences_blueprint.get("/health-profile")
def get_health_profile():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401

    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401

        preferences = _preferences_collection().find_one(
            {"user_id": user_id},
            {"_id": 0, "health_profile": 1},
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify({
        "health_profile": (
            preferences.get("health_profile") if preferences else None
        )
    })


@user_preferences_blueprint.put("/health-profile")
def save_health_profile():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or set(payload) != {"health_profile"}:
        return jsonify({"error": "Submit a valid health profile."}), 400

    health_profile = _validate_health_profile(payload["health_profile"])
    if health_profile is None:
        return jsonify({"error": "Submit a valid health profile."}), 400

    now = datetime.now(timezone.utc)
    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401

        _preferences_collection().update_one(
            {"user_id": user_id},
            {
                "$set": {
                    "health_profile": health_profile,
                    "updated_at": now,
                },
                "$setOnInsert": {
                    "user_id": user_id,
                    "created_at": now,
                },
            },
            upsert=True,
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify({"health_profile": health_profile})


@user_preferences_blueprint.get("/activity-preferences")
def get_activity_preferences():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401

    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401

        preferences = _preferences_collection().find_one(
            {"user_id": user_id},
            {"_id": 0, "activity_preferences": 1},
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify({
        "activity_preferences": (
            preferences.get("activity_preferences") if preferences else None
        )
    })


@user_preferences_blueprint.put("/activity-preferences")
def save_activity_preferences():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or set(payload) != {
        "activity_preferences"
    }:
        return jsonify({"error": "Submit valid activity preferences."}), 400

    activity_preferences = _validate_activity_preferences(
        payload["activity_preferences"]
    )
    if activity_preferences is None:
        return jsonify({"error": "Submit valid activity preferences."}), 400

    now = datetime.now(timezone.utc)
    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401

        _preferences_collection().update_one(
            {"user_id": user_id},
            {
                "$set": {
                    "activity_preferences": activity_preferences,
                    "updated_at": now,
                },
                "$setOnInsert": {
                    "user_id": user_id,
                    "created_at": now,
                },
            },
            upsert=True,
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify({"activity_preferences": activity_preferences})


@user_preferences_blueprint.get("/pollution-alerts")
def get_pollution_alert_preferences():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401

    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401

        result = _read_pollution_alert_preferences(
            _preferences_collection(),
            user_id,
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify(result)


@user_preferences_blueprint.put("/pollution-alerts/enabled")
def set_pollution_alerts_enabled():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401

    payload = request.get_json(silent=True)
    if (
        not isinstance(payload, dict)
        or set(payload) != {"enabled"}
        or not isinstance(payload["enabled"], bool)
    ):
        return jsonify({"error": "Submit a valid alert setting."}), 400

    now = datetime.now(timezone.utc)
    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401

        preferences = _preferences_collection()
        preferences.update_one(
            {"user_id": user_id},
            {
                "$set": {
                    "alerts_enabled": payload["enabled"],
                    "updated_at": now,
                },
                "$setOnInsert": {
                    "user_id": user_id,
                    "created_at": now,
                },
            },
            upsert=True,
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify({"alerts_enabled": payload["enabled"]})


@user_preferences_blueprint.post("/pollution-alerts/history-events")
def record_pollution_alert_event():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or set(payload) != {"alerts"}:
        return jsonify({"error": "Submit valid alert details."}), 400

    alerts = _validate_alert_items(payload["alerts"])
    if alerts is None:
        return jsonify({"error": "Submit valid alert details."}), 400

    now = datetime.now(timezone.utc)
    signature = "|".join(sorted(alert["id"] for alert in alerts))
    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401

        preferences = _preferences_collection()
        _ensure_alert_preferences_document(preferences, user_id, now)

        update = {
            "$set": {
                "alert_state.history_signature": signature,
                "updated_at": now,
            }
        }
        if alerts:
            history_entry = {
                "id": str(ObjectId()),
                "timestamp": now,
                "title": (
                    alerts[0]["title"]
                    if len(alerts) == 1
                    else f"{len(alerts)} pollution alerts detected"
                ),
                "details": [alert["title"] for alert in alerts],
            }
            update["$push"] = {
                "alert_history": {
                    "$each": [history_entry],
                    "$position": 0,
                    "$slice": ALERT_HISTORY_LIMIT,
                }
            }

        result = preferences.update_one(
            {
                "user_id": user_id,
                "alerts_enabled": {"$ne": False},
                "alert_state.history_signature": {"$ne": signature},
            },
            update,
        )
        current = _read_pollution_alert_preferences(preferences, user_id)
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify({
        **current,
        "recorded": result.modified_count == 1,
    })


@user_preferences_blueprint.post("/pollution-alerts/notification-check")
def check_pollution_alert_notification():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or set(payload) != {"alert_ids"}:
        return jsonify({"error": "Submit valid alert identifiers."}), 400

    alert_ids = _validate_alert_ids(payload["alert_ids"])
    if alert_ids is None:
        return jsonify({"error": "Submit valid alert identifiers."}), 400

    now = datetime.now(timezone.utc)
    signature = "|".join(alert_ids)
    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401

        preferences = _preferences_collection()
        _ensure_alert_preferences_document(preferences, user_id, now)

        if not alert_ids:
            preferences.update_one(
                {"user_id": user_id},
                {
                    "$set": {
                        "alert_state.notification_signature": "",
                        "updated_at": now,
                    }
                },
            )
            should_notify = False
        else:
            result = preferences.update_one(
                {
                    "user_id": user_id,
                    "alerts_enabled": {"$ne": False},
                    "alert_state.notification_signature": {
                        "$ne": signature
                    },
                },
                {
                    "$set": {
                        "alert_state.notification_signature": signature,
                        "updated_at": now,
                    }
                },
            )
            should_notify = result.modified_count == 1
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify({"should_notify": should_notify})


@user_preferences_blueprint.delete("/pollution-alerts/history")
def clear_pollution_alert_history():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401

    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401

        preferences = _preferences_collection()
        preferences.update_one(
            {"user_id": user_id},
            {
                "$set": {
                    "alert_history": [],
                    "updated_at": datetime.now(timezone.utc),
                }
            },
        )
        result = _read_pollution_alert_preferences(preferences, user_id)
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify(result)


@user_preferences_blueprint.delete(
    "/pollution-alerts/history/<entry_id>"
)
def delete_pollution_alert_history_entry(entry_id):
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401
    try:
        ObjectId(entry_id)
    except (InvalidId, TypeError):
        return jsonify({"error": "Invalid alert history entry."}), 400

    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401

        preferences = _preferences_collection()
        preferences.update_one(
            {"user_id": user_id},
            {
                "$pull": {"alert_history": {"id": entry_id}},
                "$set": {"updated_at": datetime.now(timezone.utc)},
            },
        )
        result = _read_pollution_alert_preferences(preferences, user_id)
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify(result)


@user_preferences_blueprint.post("/legacy-migration")
def migrate_legacy_preferences():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401

    payload = request.get_json(silent=True)
    allowed_fields = {
        "expected_account_id",
        "health_profile",
        "activity_preferences",
        "alert_history",
        "history_signature",
        "notification_signature",
    }
    if (
        not isinstance(payload, dict)
        or "expected_account_id" not in payload
        or set(payload) - allowed_fields
        or len(payload) == 1
    ):
        return jsonify({"error": "Submit valid legacy preference data."}), 400
    if payload["expected_account_id"] != str(user_id):
        return jsonify({"error": "The signed-in account changed."}), 409

    normalized = {}
    results = {}
    validators = {
        "health_profile": _validate_health_profile,
        "activity_preferences": _validate_activity_preferences,
        "alert_history": _validate_legacy_alert_history,
        "history_signature": _validate_legacy_alert_signature,
        "notification_signature": _validate_legacy_alert_signature,
    }
    for field in set(payload) - {"expected_account_id"}:
        value = validators[field](payload[field])
        if value is None:
            results[field] = "invalid"
        else:
            normalized[field] = value
    if not normalized:
        return jsonify({"results": results})

    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401

        preferences = _preferences_collection()
        now = datetime.now(timezone.utc)
        preferences.update_one(
            {"user_id": user_id},
            {
                "$setOnInsert": {
                    "user_id": user_id,
                    "created_at": now,
                }
            },
            upsert=True,
        )

        for field in ("health_profile", "activity_preferences"):
            if field in normalized:
                results[field] = _store_legacy_value(
                    preferences,
                    user_id,
                    field,
                    normalized[field],
                    now,
                )

        if "alert_history" in normalized:
            history = normalized["alert_history"]
            stored_history = [
                {"id": str(ObjectId()), **entry}
                for entry in history
            ]
            query = {
                "user_id": user_id,
                "$or": [
                    {"alert_history": {"$exists": False}},
                    {"alert_history": {"$in": [[], None]}},
                ],
            }
            result = preferences.update_one(
                query,
                {
                    "$set": {
                        "alert_history": stored_history,
                        "updated_at": now,
                    }
                },
            )
            current = preferences.find_one({"user_id": user_id}) or {}
            matches = _legacy_history_matches(
                current.get("alert_history"),
                history,
            )
            results["alert_history"] = (
                "migrated"
                if result.modified_count and matches
                else "already_present"
                if matches
                else "conflict"
            )

        for field, database_path in (
            ("history_signature", "alert_state.history_signature"),
            (
                "notification_signature",
                "alert_state.notification_signature",
            ),
        ):
            if field not in normalized:
                continue
            results[field] = _store_legacy_value(
                preferences,
                user_id,
                database_path,
                normalized[field],
                now,
                empty_values=("", None),
            )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify({"results": results})


@user_preferences_blueprint.get("/legacy-migration-state")
def get_legacy_migration_state():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401
    if request.args.get("expected_account_id") != str(user_id):
        return jsonify({"error": "The signed-in account changed."}), 409

    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401
        state = _read_legacy_migration_state(
            _preferences_collection(),
            user_id,
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify(state)
