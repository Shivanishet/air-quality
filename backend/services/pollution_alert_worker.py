import hashlib
import html
import logging
import math
import os
import threading
import time
import uuid
from datetime import datetime, time as datetime_time, timedelta, timezone
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import requests
from bson import ObjectId
from pymongo.errors import DuplicateKeyError, PyMongoError

from database.connection import get_database
from services.email_service import (
    EmailConfigurationError,
    EmailDeliveryError,
    EmailNotificationsDisabledError,
    send_notification_email,
)
from services.pollution_alert_rules import (
    DEFAULT_EMAIL_ALERT_PREFERENCES,
    _aqi_category,
    evaluate_email_alerts,
    normalize_email_alert_preferences,
)


logger = logging.getLogger(__name__)
OPEN_METEO_AIR_QUALITY_URL = (
    "https://air-quality-api.open-meteo.com/v1/air-quality"
)
POLLUTANT_KEYS = (
    "pm2_5",
    "pm10",
    "carbon_monoxide",
    "nitrogen_dioxide",
    "sulphur_dioxide",
    "ozone",
)
WORKER_LEASE_ID = "pollution-alert-email-monitor"
WORKER_PROCESS_LEASE_ID = "pollution-alert-email-scheduler"
DEFAULT_POLL_INTERVAL_SECONDS = 900
WORKER_LEASE_SECONDS = 300
WORKER_PROCESS_LEASE_SECONDS = 120
EMAIL_EVENT_TTL = timedelta(days=90)
ALERT_HISTORY_LIMIT = 100
MAX_READING_AGE = timedelta(hours=3)
EMAIL_QUIET_HOURS_START = datetime_time(22, 0)
EMAIL_QUIET_HOURS_END = datetime_time(7, 0)


def _email_quiet_hours_end(location_timezone, now):
    try:
        local_now = now.astimezone(ZoneInfo(location_timezone))
    except (TypeError, ValueError, ZoneInfoNotFoundError) as error:
        raise RuntimeError(
            "The saved alert location has an invalid timezone."
        ) from error

    local_time = local_now.timetz().replace(tzinfo=None)
    if local_time >= EMAIL_QUIET_HOURS_START:
        end_date = local_now.date() + timedelta(days=1)
    elif local_time < EMAIL_QUIET_HOURS_END:
        end_date = local_now.date()
    else:
        return None

    quiet_end = datetime.combine(
        end_date,
        EMAIL_QUIET_HOURS_END,
        tzinfo=local_now.tzinfo,
    )
    return quiet_end.astimezone(timezone.utc)


def _finite_number(value):
    if isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def fetch_monitoring_reading(location):
    response = requests.get(
        OPEN_METEO_AIR_QUALITY_URL,
        params={
            "latitude": location["latitude"],
            "longitude": location["longitude"],
            "current": ",".join(("us_aqi", *POLLUTANT_KEYS)),
            "timezone": location.get("timezone") or "auto",
        },
        timeout=20,
    )
    response.raise_for_status()
    payload = response.json()
    current = payload.get("current")
    if not isinstance(current, dict) or not isinstance(current.get("time"), str):
        raise ValueError("Current air-quality data is unavailable.")

    aqi = _finite_number(current.get("us_aqi"))
    if aqi is None:
        raise ValueError("Current AQI is unavailable.")
    pollutants = {
        key: value
        for key in POLLUTANT_KEYS
        if (value := _finite_number(current.get(key))) is not None
    }
    return {
        "us_aqi": aqi,
        "pollutants": pollutants,
        "timestamp": current["time"],
        "timezone": payload.get("timezone") or location.get("timezone") or "UTC",
        "data_source": "Open-Meteo Air Quality API",
    }


def _reading_is_fresh(reading, now):
    try:
        observed_at = datetime.fromisoformat(
            reading["timestamp"].replace("Z", "+00:00")
        )
    except (KeyError, TypeError, ValueError):
        return False
    if observed_at.tzinfo is None:
        try:
            observed_at = observed_at.replace(
                tzinfo=ZoneInfo(reading.get("timezone") or "UTC")
            )
        except ZoneInfoNotFoundError:
            return False
    current_time = now or datetime.now(timezone.utc)
    if current_time.tzinfo is None:
        current_time = current_time.replace(tzinfo=timezone.utc)
    age = current_time.astimezone(timezone.utc) - observed_at.astimezone(
        timezone.utc
    )
    return timedelta(minutes=-10) <= age <= MAX_READING_AGE


def _selected_alert_location(preferences):
    location = (
        preferences.get("notification_location")
        or preferences.get("email_alert_location")
        or preferences.get("air_quality_location")
        or (preferences.get("health_profile") or {}).get("main_location")
    )
    if not isinstance(location, dict):
        return None
    name = location.get("name")
    latitude = _finite_number(location.get("latitude"))
    longitude = _finite_number(location.get("longitude"))
    if (
        not isinstance(name, str)
        or not name.strip()
        or latitude is None
        or not -90 <= latitude <= 90
        or longitude is None
        or not -180 <= longitude <= 180
    ):
        return None
    return {
        "name": name.strip()[:120],
        "admin1": str(location.get("admin1") or "")[:100],
        "country": str(location.get("country") or "")[:80],
        "latitude": latitude,
        "longitude": longitude,
        "timezone": location.get("timezone") or "auto",
    }


def _location_key(location):
    coordinates = f"{location['latitude']:.6f},{location['longitude']:.6f}"
    return hashlib.sha256(coordinates.encode("utf-8")).hexdigest()


def _frontend_alert_url():
    base_url = (
        os.environ.get("FRONTEND_BASE_URL", "").strip()
        or os.environ.get("FRONTEND_ORIGIN", "").strip()
    ).rstrip("/")
    if not base_url and os.environ.get("FLASK_ENV", "").strip().lower() != "production":
        base_url = "http://localhost:5173"
    parsed = urlsplit(base_url)
    if (
        parsed.scheme not in {"http", "https"}
        or not parsed.netloc
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
    ):
        raise EmailConfigurationError(
            "FRONTEND_BASE_URL must be a valid frontend origin."
        )
    if (
        os.environ.get("FLASK_ENV", "").strip().lower() == "production"
        and parsed.scheme != "https"
    ):
        raise EmailConfigurationError(
            "FRONTEND_BASE_URL must use HTTPS in production."
        )
    return f"{base_url}/alerts"


def _build_email(location, reading, alert):
    place = ", ".join(
        value
        for value in (location["name"], location["admin1"], location["country"])
        if value
    )
    aqi = float(reading["us_aqi"])
    category = _aqi_category(aqi)
    timestamp = reading["timestamp"]
    link = _frontend_alert_url()
    title = alert["title"]
    metric_line = (
        f"{alert['metric']}: {alert['value']:.2f} {alert['unit']} "
        f"(configured threshold: {alert['threshold']:g} {alert['unit']})"
        if alert["unit"] != "AQI"
        else f"Threshold crossed: {alert['threshold']:g} AQI"
    )
    html_body = (
        "<h1>AIGuard pollution alert</h1>"
        f"<h2>{html.escape(title)}</h2>"
        f"<p><strong>Selected location:</strong> {html.escape(place)}</p>"
        f"<p><strong>Current AQI:</strong> {aqi:.0f} "
        f"({html.escape(category)})</p>"
        f"<p><strong>{html.escape(metric_line)}</strong></p>"
        f"<p>{html.escape(alert['reason'])}</p>"
        f"<p><strong>Data timestamp:</strong> {html.escape(timestamp)} "
        f"({html.escape(str(reading['timezone']))})</p>"
        f"<p>{html.escape(alert['precaution'])}</p>"
        "<p>These are Open-Meteo regional model estimates, not "
        "monitoring-station measurements or street-level readings.</p>"
        f'<p><a href="{html.escape(link, quote=True)}">Open AIGuard AI alerts</a></p>'
    )
    text_body = (
        f"AIGuard pollution alert: {title}\n"
        f"Selected location: {place}\n"
        f"Current AQI: {aqi:.0f} ({category})\n"
        f"{metric_line}\n"
        f"Why you received this alert: {alert['reason']}\n"
        f"Data timestamp: {timestamp} ({reading['timezone']})\n"
        f"Precaution: {alert['precaution']}\n"
        "These are Open-Meteo regional model estimates, not "
        "monitoring-station measurements or street-level readings.\n"
        f"Open AIGuard AI alerts: {link}"
    )
    return f"AIGuard pollution alert: {title}", html_body, text_body


def _ensure_worker_indexes(database):
    database["pollution_alert_email_events"].create_index(
        "expires_at",
        expireAfterSeconds=0,
        name="pollution_alert_email_events_ttl",
    )
    database["pollution_alert_email_events"].create_index(
        [("user_id", 1), ("location_key", 1), ("alert_id", 1), ("status", 1)],
        name="pollution_alert_pending_lookup",
    )
    database["pollution_alert_notifications"].create_index(
        [("user_id", 1), ("location_key", 1), ("alert_id", 1)],
        unique=True,
        partialFilterExpression={"condition_active": True},
        name="pollution_alert_one_active_notification",
    )
    database["pollution_alert_notifications"].create_index(
        [("user_id", 1), ("created_at", -1)],
        name="pollution_alert_notification_history",
    )


def _acquire_lease(database, owner, now, lease_seconds):
    leases = database["worker_leases"]
    query = {
        "_id": WORKER_LEASE_ID,
        "$or": [
            {"lease_expires_at": {"$lte": now}},
            {"lease_expires_at": {"$exists": False}},
        ],
    }
    result = leases.update_one(
        query,
        {"$set": {
            "owner": owner,
            "lease_expires_at": now + timedelta(seconds=lease_seconds),
        }},
    )
    if result.matched_count:
        return True
    if leases.find_one({"_id": WORKER_LEASE_ID}) is not None:
        return False
    try:
        leases.insert_one({
            "_id": WORKER_LEASE_ID,
            "owner": owner,
            "lease_expires_at": now + timedelta(seconds=lease_seconds),
        })
        return True
    except DuplicateKeyError:
        return False


def _acquire_process_lease(database, owner, now):
    leases = database["worker_leases"]
    query = {
        "_id": WORKER_PROCESS_LEASE_ID,
        "$or": [
            {"lease_expires_at": {"$lte": now}},
            {"lease_expires_at": {"$exists": False}},
        ],
    }
    result = leases.update_one(
        query,
        {"$set": {
            "owner": owner,
            "lease_expires_at": now + timedelta(
                seconds=WORKER_PROCESS_LEASE_SECONDS
            ),
        }},
    )
    if result.matched_count:
        return True
    if leases.find_one({"_id": WORKER_PROCESS_LEASE_ID}) is not None:
        return False
    try:
        leases.insert_one({
            "_id": WORKER_PROCESS_LEASE_ID,
            "owner": owner,
            "lease_expires_at": now + timedelta(
                seconds=WORKER_PROCESS_LEASE_SECONDS
            ),
        })
        return True
    except DuplicateKeyError:
        return False


def _renew_process_lease(database, owner, now):
    return database["worker_leases"].update_one(
        {
            "_id": WORKER_PROCESS_LEASE_ID,
            "owner": owner,
        },
        {"$set": {
            "lease_expires_at": now + timedelta(
                seconds=WORKER_PROCESS_LEASE_SECONDS
            ),
        }},
    ).matched_count == 1


def _release_process_lease(database, owner, now):
    database["worker_leases"].update_one(
        {"_id": WORKER_PROCESS_LEASE_ID, "owner": owner},
        {"$set": {"lease_expires_at": now}},
    )


def _renew_lease(database, owner, now, lease_seconds):
    renewed = database["worker_leases"].update_one(
        {"_id": WORKER_LEASE_ID, "owner": owner},
        {"$set": {
            "lease_expires_at": now + timedelta(seconds=lease_seconds),
        }},
    ).matched_count == 1
    if renewed:
        process_lease = database["worker_leases"].find_one({
            "_id": WORKER_PROCESS_LEASE_ID,
        })
        if process_lease is not None:
            process_owner = process_lease.get("owner")
            if _renew_process_lease(database, process_owner, now):
                database["worker_status"].update_one(
                    {
                        "_id": WORKER_LEASE_ID,
                        "worker_id": process_owner,
                    },
                    {"$set": {"heartbeat_at": now}},
                )
    return renewed


def _release_lease(database, owner, now):
    database["worker_leases"].update_one(
        {"_id": WORKER_LEASE_ID, "owner": owner},
        {"$set": {"lease_expires_at": now}},
    )


def _event_key(user_id, location_key, alert_id, event_id):
    material = f"{user_id}:{location_key}:{alert_id}:{event_id}"
    return hashlib.sha256(material.encode("utf-8")).hexdigest()


def _history_entry(event, location, reading, alert):
    return {
        "id": event["history_id"],
        "timestamp": event["created_at"],
        "title": alert["title"],
        "details": [
            alert["reason"],
            f"Location: {location['name']}",
            f"Data timestamp: {reading['timestamp']}",
        ],
        "channel": "email",
        "location": location["name"],
        "delivery_status": "sent",
    }


def _create_or_get_notification(
    database,
    user_id,
    location,
    location_key,
    reading,
    alert,
    in_app_enabled,
    email_enabled,
    now,
):
    notifications = database["pollution_alert_notifications"]
    query = {
        "user_id": user_id,
        "location_key": location_key,
        "alert_id": alert["id"],
        "condition_active": True,
    }
    notification = notifications.find_one(query)
    if notification is not None:
        notifications.update_one(
            {"_id": notification["_id"]},
            {"$set": {"in_app_enabled": in_app_enabled}},
        )
        return notification

    notification_id = str(ObjectId())
    place = ", ".join(
        value
        for value in (location["name"], location["admin1"], location["country"])
        if value
    )
    notification = {
        "_id": notification_id,
        "user_id": user_id,
        "location_key": location_key,
        "alert_id": alert["id"],
        "condition_active": True,
        "in_app_enabled": in_app_enabled,
        "read_at": None,
        "title": alert["title"],
        "details": [
            alert["reason"],
            f"Location: {place}",
            f"Current AQI: {float(reading['us_aqi']):.0f} "
            f"({alert.get('category') or _aqi_category(float(reading['us_aqi']))})",
            f"{alert['metric']}: {alert['value']:.2f} {alert['unit']} "
            f"(threshold: {alert['threshold']:g} {alert['unit']})",
            f"Provider data timestamp: {reading['timestamp']} "
            f"({reading['timezone']})",
        ],
        "location": place,
        "aqi": float(reading["us_aqi"]),
        "category": _aqi_category(float(reading["us_aqi"])),
        "pollutant": (
            {
                "metric": alert["metric"],
                "value": alert["value"],
                "unit": alert["unit"],
            }
            if alert["unit"] != "AQI"
            else None
        ),
        "threshold": {
            "metric": alert["metric"],
            "value": alert["threshold"],
            "unit": alert["unit"],
        },
        "explanation": alert["reason"],
        "precaution": alert["precaution"],
        "provider_timestamp": reading["timestamp"],
        "provider_timezone": reading["timezone"],
        "data_source": reading.get("data_source"),
        "email_status": "pending" if email_enabled else "disabled",
        "email_sent_at": None,
        "created_at": now,
    }
    try:
        notifications.insert_one(notification)
    except DuplicateKeyError:
        existing = notifications.find_one(query)
        if existing is None:
            raise
        return existing
    return notification


def _set_notification_email_status(
    database,
    notification_id,
    status,
    now,
    error_type=None,
):
    values = {
        "email_status": status,
        "email_last_attempt_at": now,
    }
    if status == "sent":
        values["email_sent_at"] = now
        values.pop("email_last_attempt_at", None)
    if error_type:
        values["email_error_type"] = error_type
    else:
        values["email_error_type"] = None
    database["pollution_alert_notifications"].update_one(
        {"_id": notification_id},
        {"$set": values},
    )


def _record_history_once(database, user_id, entry):
    preferences = database["user_preferences"]
    current = preferences.find_one(
        {"user_id": user_id},
        {"alert_history": 1},
    ) or {}
    history = current.get("alert_history", [])
    if any(item.get("id") == entry["id"] for item in history):
        return
    preferences.update_one(
        {"user_id": user_id},
        {"$push": {
            "alert_history": {
                "$each": [entry],
                "$position": 0,
                "$slice": ALERT_HISTORY_LIMIT,
            }
        }},
    )


def _deliver_alert(
    database,
    user_id,
    location,
    location_key,
    reading,
    alert,
    sender,
    now,
    notification_id,
    quiet_until=None,
):
    events = database["pollution_alert_email_events"]
    event = events.find_one({
        "user_id": user_id,
        "location_key": location_key,
        "alert_id": alert["id"],
        "status": "pending",
    })
    if event is None:
        event_id = uuid.uuid4().hex
        event = {
            "_id": event_id,
            "history_id": notification_id,
            "user_id": user_id,
            "location_key": location_key,
            "alert_id": alert["id"],
            "status": "pending",
            "created_at": now,
            "expires_at": now + EMAIL_EVENT_TTL,
        }
        try:
            events.insert_one(event)
        except DuplicateKeyError:
            event = events.find_one({
                "user_id": user_id,
                "location_key": location_key,
                "alert_id": alert["id"],
                "status": "pending",
            })
            if event is None:
                raise

    if quiet_until is not None:
        events.update_one(
            {"_id": event["_id"], "status": "pending"},
            {"$set": {"not_before": quiet_until}},
        )
        return False

    not_before = event.get("not_before")
    if isinstance(not_before, datetime):
        if not_before.tzinfo is None:
            not_before = not_before.replace(tzinfo=timezone.utc)
        if not_before > now:
            return False
        events.update_one(
            {"_id": event["_id"], "status": "pending"},
            {"$unset": {"not_before": ""}},
        )

    subject, html_body, text_body = _build_email(location, reading, alert)
    idempotency_key = _event_key(
        user_id,
        location_key,
        alert["id"],
        event["_id"],
    )
    try:
        provider_response = sender(
            user_id,
            subject,
            html_body,
            text_body,
            idempotency_key=idempotency_key,
        )
    except (
        EmailConfigurationError,
        EmailDeliveryError,
        EmailNotificationsDisabledError,
        requests.exceptions.RequestException,
        PyMongoError,
        RuntimeError,
    ) as error:
        failure_type = getattr(error, "failure_type", type(error).__name__)
        events.update_one(
            {"_id": event["_id"], "status": "pending"},
            {"$set": {
                "last_attempt_at": now,
                "last_error_type": failure_type,
            }},
        )
        _set_notification_email_status(
            database,
            notification_id,
            "failed",
            now,
            error_type=failure_type,
        )
        database["user_preferences"].update_one(
            {"user_id": user_id},
            {"$set": {
                "pollution_alert_email_status": {
                    "status": "failed",
                    "updated_at": now,
                    "error_type": failure_type,
                }
            }},
        )
        logger.warning(
            "Pollution alert email was not accepted (%s).",
            failure_type,
        )
        return False

    events.update_one(
        {"_id": event["_id"], "status": "pending"},
        {"$set": {
            "status": "sent",
            "sent_at": now,
            "condition_active": True,
            "provider_id": (
                provider_response.get("id")
                if isinstance(provider_response, dict)
                else None
            ),
        }},
    )
    _record_history_once(
        database,
        user_id,
        _history_entry(event, location, reading, alert),
    )
    _set_notification_email_status(
        database,
        notification_id,
        "sent",
        now,
    )
    database["user_preferences"].update_one(
        {"user_id": user_id},
        {"$set": {
            "pollution_alert_email_status": {
                "status": "sent",
                "updated_at": now,
            }
        }},
    )
    return True


def _cancel_inactive_pending_events(database, user_id, location_key, active_ids):
    events = database["pollution_alert_email_events"]
    inactive_query = {
        "user_id": user_id,
        "location_key": location_key,
        "alert_id": {"$nin": list(active_ids)},
    }
    events.update_many(
        {
            **inactive_query,
            "status": "pending",
        },
        {"$set": {"status": "cancelled"}},
    )
    events.update_many(
        {
            **inactive_query,
            "status": "sent",
            "condition_active": True,
        },
        {"$set": {"condition_active": False}},
    )
    database["pollution_alert_notifications"].update_many(
        {
            "user_id": user_id,
            "location_key": location_key,
            "alert_id": {"$nin": list(active_ids)},
            "condition_active": True,
        },
        {"$set": {"condition_active": False}},
    )


def _active_alerts_for_user(
    database,
    user_preferences,
    location,
    reading,
    sender,
    now,
    *,
    in_app_enabled,
    email_enabled,
):
    user_id = user_preferences["user_id"]
    location_key = _location_key(location)
    stored_settings = user_preferences.get("email_alert_preferences")
    settings = normalize_email_alert_preferences(stored_settings)
    if settings is None:
        settings = DEFAULT_EMAIL_ALERT_PREFERENCES
    alerts = evaluate_email_alerts(reading, settings)
    quiet_until = (
        _email_quiet_hours_end(location["timezone"], now)
        if email_enabled
        else None
    )
    current_ids = {alert["id"] for alert in alerts}
    _cancel_inactive_pending_events(
        database,
        user_id,
        location_key,
        current_ids,
    )
    emails_sent = 0
    for alert in alerts:
        notification = _create_or_get_notification(
            database,
            user_id,
            location,
            location_key,
            reading,
            alert,
            in_app_enabled,
            email_enabled,
            now,
        )
        events = database["pollution_alert_email_events"]
        pending_event = events.find_one({
            "user_id": user_id,
            "location_key": location_key,
            "alert_id": alert["id"],
            "status": "pending",
        })
        sent_for_active_condition = events.find_one({
            "user_id": user_id,
            "location_key": location_key,
            "alert_id": alert["id"],
            "status": "sent",
            "condition_active": True,
        })
        if not email_enabled:
            if notification.get("email_status") not in {"sent", "failed"}:
                _set_notification_email_status(
                    database,
                    notification["_id"],
                    "disabled",
                    now,
                )
        elif pending_event is not None:
            if _deliver_alert(
                database,
                user_id,
                location,
                location_key,
                reading,
                alert,
                sender,
                now,
                notification["_id"],
                quiet_until=quiet_until,
            ):
                emails_sent += 1
        elif sent_for_active_condition:
            _set_notification_email_status(
                database,
                notification["_id"],
                "sent",
                sent_for_active_condition.get("sent_at") or now,
            )
        else:
            if _deliver_alert(
                database,
                user_id,
                location,
                location_key,
                reading,
                alert,
                sender,
                now,
                notification["_id"],
                quiet_until=quiet_until,
            ):
                emails_sent += 1

    return emails_sent, len(alerts)


def run_monitoring_cycle(
    database=None,
    *,
    fetcher=fetch_monitoring_reading,
    sender=send_notification_email,
    now=None,
    lease_seconds=WORKER_LEASE_SECONDS,
):
    database = database or get_database()
    cycle_time = now or datetime.now(timezone.utc)
    owner = uuid.uuid4().hex
    _ensure_worker_indexes(database)
    if not _acquire_lease(database, owner, cycle_time, lease_seconds):
        return {"skipped": True, "users_checked": 0, "emails_sent": 0}

    users_checked = 0
    emails_sent = 0
    reading_cache = {}
    try:
        settings_collection = database["user_preferences"]
        for preference in settings_collection.find({
            "$or": [
                {"email_alerts_enabled": True},
                {"alerts_enabled": {"$ne": False}},
            ],
        }):
            if not _renew_lease(
                database,
                owner,
                datetime.now(timezone.utc),
                lease_seconds,
            ):
                logger.warning("Pollution alert worker lost its MongoDB lease.")
                break
            user_id = preference.get("user_id")
            if not isinstance(user_id, ObjectId):
                continue
            user = database["users"].find_one(
                {"_id": user_id},
                {"email_verified": 1, "email": 1},
            )
            if user is None:
                continue

            in_app_enabled = preference.get("alerts_enabled") is not False
            email_enabled = (
                preference.get("email_alerts_enabled") is True
                and user.get("email_verified") is True
                and isinstance(user.get("email"), str)
                and bool(user["email"].strip())
            )
            if not in_app_enabled and not email_enabled:
                continue

            location = _selected_alert_location(preference)
            if location is None:
                logger.warning("An enabled pollution alert has no valid saved location.")
                continue
            location_key = (
                location["latitude"],
                location["longitude"],
                location["timezone"],
            )
            if location_key not in reading_cache:
                try:
                    reading_cache[location_key] = fetcher(location)
                except (
                    requests.exceptions.RequestException,
                    ValueError,
                    KeyError,
                    TypeError,
                ) as error:
                    logger.warning(
                        "Could not fetch pollution data for an alert location (%s).",
                        type(error).__name__,
                    )
                    reading_cache[location_key] = None
            reading = reading_cache[location_key]
            if reading is None or not _reading_is_fresh(reading, cycle_time):
                continue

            users_checked += 1
            try:
                delivered, _ = _active_alerts_for_user(
                    database,
                    preference,
                    location,
                    reading,
                    sender,
                    cycle_time,
                    in_app_enabled=in_app_enabled,
                    email_enabled=email_enabled,
                )
                emails_sent += delivered
            except (
                PyMongoError,
                RuntimeError,
                EmailConfigurationError,
                EmailDeliveryError,
                EmailNotificationsDisabledError,
            ) as error:
                logger.error(
                    "Could not process pollution alerts for one account (%s).",
                    type(error).__name__,
                )
    finally:
        _release_lease(database, owner, datetime.now(timezone.utc))

    return {
        "skipped": False,
        "users_checked": users_checked,
        "emails_sent": emails_sent,
    }


def _poll_interval_seconds():
    raw_value = os.environ.get(
        "POLLUTION_ALERT_POLL_INTERVAL_SECONDS",
        str(DEFAULT_POLL_INTERVAL_SECONDS),
    )
    try:
        interval = int(raw_value)
    except ValueError:
        raise RuntimeError(
            "POLLUTION_ALERT_POLL_INTERVAL_SECONDS must be an integer."
        ) from None
    if interval < 60 or interval > 86400:
        raise RuntimeError(
            "POLLUTION_ALERT_POLL_INTERVAL_SECONDS must be between 60 and 86400."
        )
    return interval


def _wait_for_next_cycle(stop_event, database, worker_id, interval):
    deadline = time.monotonic() + interval
    while not stop_event.is_set():
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            return True
        if stop_event.wait(min(30, remaining)):
            return False
        heartbeat = datetime.now(timezone.utc)
        if not _renew_process_lease(database, worker_id, heartbeat):
            return False
        database["worker_status"].update_one(
            {"_id": WORKER_LEASE_ID, "worker_id": worker_id},
            {"$set": {"heartbeat_at": heartbeat}},
        )
    return False


def run_forever(stop_event=None, interval_seconds=None):
    stop_event = stop_event or threading.Event()
    interval = interval_seconds or _poll_interval_seconds()
    logger.info(
        "Starting independent pollution alert monitor (interval=%s seconds).",
        interval,
    )
    worker_id = uuid.uuid4().hex
    database = None
    try:
        while not stop_event.is_set():
            try:
                database = get_database()
                heartbeat = datetime.now(timezone.utc)
                if not _acquire_process_lease(database, worker_id, heartbeat):
                    if stop_event.wait(30):
                        break
                    continue
                status_collection = database["worker_status"]
                status_collection.update_one(
                    {"_id": WORKER_LEASE_ID},
                    {"$set": {
                        "worker_id": worker_id,
                        "status": "running",
                        "heartbeat_at": heartbeat,
                        "poll_interval_seconds": interval,
                        "last_error_type": None,
                    }, "$setOnInsert": {"started_at": heartbeat}},
                    upsert=True,
                )
                result = run_monitoring_cycle()
                completed_at = datetime.now(timezone.utc)
                status_collection.update_one(
                    {"_id": WORKER_LEASE_ID, "worker_id": worker_id},
                    {"$set": {
                        "status": "running",
                        "heartbeat_at": completed_at,
                        "last_cycle_at": completed_at,
                        "last_cycle_result": {
                            "users_checked": result["users_checked"],
                            "emails_sent": result["emails_sent"],
                        },
                        "last_error_type": None,
                    }},
                )
                if not result["skipped"]:
                    logger.info(
                        "Pollution alert cycle complete (users_checked=%s, emails_sent=%s).",
                        result["users_checked"],
                        result["emails_sent"],
                    )
                if not _wait_for_next_cycle(
                    stop_event,
                    database,
                    worker_id,
                    interval,
                ):
                    break
            except (
                PyMongoError,
                RuntimeError,
                requests.exceptions.RequestException,
            ) as error:
                if database is not None:
                    try:
                        database["worker_status"].update_one(
                            {"_id": WORKER_LEASE_ID, "worker_id": worker_id},
                            {"$set": {
                                "status": "error",
                                "heartbeat_at": datetime.now(timezone.utc),
                                "last_error_type": type(error).__name__,
                            }},
                        )
                    except PyMongoError:
                        logger.error("Could not save pollution alert worker status.")
                logger.error(
                    "Pollution alert monitoring cycle failed (%s).",
                    type(error).__name__,
                )
                if database is None:
                    if stop_event.wait(interval):
                        break
                else:
                    try:
                        if not _wait_for_next_cycle(
                            stop_event,
                            database,
                            worker_id,
                            interval,
                        ):
                            break
                    except PyMongoError:
                        logger.error("Could not refresh pollution alert worker heartbeat.")
                        if stop_event.wait(interval):
                            break
    finally:
        if database is not None:
            try:
                _release_process_lease(
                    database,
                    worker_id,
                    datetime.now(timezone.utc),
                )
                database["worker_status"].update_one(
                    {"_id": WORKER_LEASE_ID, "worker_id": worker_id},
                    {"$set": {
                        "status": "stopped",
                        "heartbeat_at": datetime.now(timezone.utc),
                    }},
                )
            except PyMongoError:
                logger.error("Could not save pollution alert worker shutdown status.")


if __name__ == "__main__":
    logging.basicConfig(
        level=os.environ.get("LOG_LEVEL", "INFO").upper(),
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    run_forever()
