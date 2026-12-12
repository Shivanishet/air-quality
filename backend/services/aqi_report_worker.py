import html
import hashlib
import logging
import math
import os
import threading
import uuid
from datetime import datetime, timedelta, timezone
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


logger = logging.getLogger(__name__)
OPEN_METEO_AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
REPORT_INTERVAL_SECONDS = 3 * 60 * 60
REPORT_LEASE_ID = "aqi-report-email-scheduler"
REPORT_LEASE_SECONDS = 240
POLLUTANT_FIELDS = (
    ("PM2.5", "pm2_5", "µg/m³"),
    ("PM10", "pm10", "µg/m³"),
    ("NO2", "nitrogen_dioxide", "µg/m³"),
    ("SO2", "sulphur_dioxide", "µg/m³"),
    ("CO", "carbon_monoxide", "µg/m³"),
    ("Ozone", "ozone", "µg/m³"),
)


def _interval_seconds():
    raw = os.environ.get("AQI_REPORT_INTERVAL_SECONDS", "").strip()
    if raw:
        try:
            return max(60, int(raw))
        except ValueError:
            logger.warning("Ignoring invalid AQI_REPORT_INTERVAL_SECONDS.")
    return REPORT_INTERVAL_SECONDS


def _finite_number(value):
    if isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _aqi_category(aqi):
    if aqi <= 50:
        return "Good"
    if aqi <= 100:
        return "Moderate"
    if aqi <= 150:
        return "Unhealthy for sensitive groups"
    if aqi <= 200:
        return "Unhealthy"
    if aqi <= 300:
        return "Very unhealthy"
    return "Hazardous"


def _selected_location(preference):
    location = (
        preference.get("air_quality_location")
        or preference.get("notification_location")
        or preference.get("email_alert_location")
    )
    if not isinstance(location, dict):
        return None
    latitude = _finite_number(location.get("latitude"))
    longitude = _finite_number(location.get("longitude"))
    name = location.get("name")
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
        "timezone": location.get("timezone") or "Asia/Kolkata",
    }


def fetch_latest_reading(location):
    fields = ["us_aqi"] + [field for _, field, _ in POLLUTANT_FIELDS]
    response = requests.get(
        OPEN_METEO_AIR_QUALITY_URL,
        params={
            "latitude": location["latitude"],
            "longitude": location["longitude"],
            "current": ",".join(fields),
            "timezone": location.get("timezone") or "Asia/Kolkata",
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
        raise ValueError("Current US AQI is unavailable.")
    pollutants = {}
    for _, field, _ in POLLUTANT_FIELDS:
        value = _finite_number(current.get(field))
        if value is not None:
            pollutants[field] = value
    return {
        "us_aqi": aqi,
        "timestamp": current["time"],
        "timezone": payload.get("timezone") or location.get("timezone") or "UTC",
        "data_source": "Open-Meteo Air Quality API",
        "pollutants": pollutants,
    }


def _report_key(user_id, location, observed_at):
    material = f"{user_id}:{location['latitude']:.6f}:{location['longitude']:.6f}:{observed_at}"
    return hashlib.sha256(material.encode("utf-8")).hexdigest()


def _frontend_alert_url():
    base_url = (
        os.environ.get("FRONTEND_BASE_URL", "").strip()
        or os.environ.get("FRONTEND_ORIGIN", "").strip()
    ).rstrip("/")
    if not base_url:
        base_url = "http://localhost:5173"
    parsed = urlsplit(base_url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise EmailConfigurationError("FRONTEND_BASE_URL must be a valid frontend origin.")
    return f"{base_url}/alerts"


def _quiet_end(location, now):
    try:
        local = now.astimezone(ZoneInfo(location["timezone"]))
    except (TypeError, ZoneInfoNotFoundError):
        local = now.astimezone(ZoneInfo("Asia/Kolkata"))
    if local.hour >= 22:
        day = local.date() + timedelta(days=1)
    elif local.hour < 7:
        day = local.date()
    else:
        return None
    end = datetime.combine(day, datetime.min.time().replace(hour=7), tzinfo=local.tzinfo)
    return end.astimezone(timezone.utc)


def _build_report(location, reading, preference):
    place = ", ".join(
        value for value in (location["name"], location["admin1"], location["country"]) if value
    )
    aqi = reading["us_aqi"]
    category = _aqi_category(aqi)
    rows = []
    text_rows = []
    for label, field, unit in POLLUTANT_FIELDS:
        value = reading["pollutants"].get(field)
        rows.append(
            f"<li><strong>{html.escape(label)}:</strong> "
            + (f"{value:.2f} {html.escape(unit)}" if value is not None else "Unavailable")
            + "</li>"
        )
        text_rows.append(
            f"{label}: {value:.2f} {unit}" if value is not None else f"{label}: Unavailable"
        )

    recommendations = []
    health = preference.get("health_profile") or {}
    if health.get("respiratory_sensitivity") in {"asthma", "allergies"}:
        recommendations.append("Carry prescribed medication and limit prolonged outdoor exertion.")
    if health.get("age_group") in {"under_18", "above_60"}:
        recommendations.append("Keep children and older adults away from prolonged outdoor exposure.")
    if aqi > 100:
        recommendations.append("Reduce prolonged or intense outdoor activity.")
    elif not recommendations:
        recommendations.append("Normal outdoor activities are generally suitable for most people.")
    if not recommendations:
        recommendations.append("Follow the current local air-quality guidance.")

    link = _frontend_alert_url()
    html_body = (
        "<h1>AIGuard AI - Three-Hour AQI Report</h1>"
        f"<p><strong>Saved monitoring location:</strong> {html.escape(place)}</p>"
        f"<p><strong>US AQI:</strong> {aqi:.0f} ({html.escape(category)})</p>"
        f"<p><strong>Observation time:</strong> {html.escape(reading['timestamp'])} "
        f"({html.escape(reading['timezone'])})</p>"
        f"<p><strong>Data source:</strong> {html.escape(reading['data_source'])}</p>"
        "<h2>Pollutant concentrations</h2><ul>" + "".join(rows) + "</ul>"
        "<h2>Personalized recommendations</h2><ul>"
        + "".join(f"<li>{html.escape(item)}</li>" for item in recommendations)
        + "</ul>"
        f'<p><a href="{html.escape(link, quote=True)}">Open Pollution Alerts</a></p>'
    )
    text_body = (
        "AIGuard AI - Three-Hour AQI Report\n"
        f"Saved monitoring location: {place}\n"
        f"US AQI: {aqi:.0f} ({category})\n"
        f"Observation time: {reading['timestamp']} ({reading['timezone']})\n"
        f"Data source: {reading['data_source']}\n"
        "Pollutant concentrations:\n" + "\n".join(text_rows) + "\n"
        "Personalized recommendations:\n" + "\n".join(f"- {item}" for item in recommendations)
        + f"\nOpen Pollution Alerts: {link}"
    )
    return "AIGuard AI - Three-Hour AQI Report", html_body, text_body


def _ensure_indexes(database):
    events = database["aqi_report_email_events"]
    events.create_index(
        [("user_id", 1), ("report_key", 1)],
        unique=True,
        name="aqi_report_user_report_unique",
    )
    events.create_index("expires_at", expireAfterSeconds=0, name="aqi_report_events_ttl")
    database["worker_leases"].create_index("lease_expires_at", name="worker_leases_expiry")


def _acquire_lease(database, owner, now):
    leases = database["worker_leases"]
    query = {
        "_id": REPORT_LEASE_ID,
        "$or": [
            {"lease_expires_at": {"$lte": now}},
            {"lease_expires_at": {"$exists": False}},
        ],
    }
    result = leases.update_one(
        query,
        {"$set": {"owner": owner, "lease_expires_at": now + timedelta(seconds=REPORT_LEASE_SECONDS)}},
    )
    if result.matched_count:
        return True
    if leases.find_one({"_id": REPORT_LEASE_ID}) is not None:
        return False
    try:
        leases.insert_one({
            "_id": REPORT_LEASE_ID,
            "owner": owner,
            "lease_expires_at": now + timedelta(seconds=REPORT_LEASE_SECONDS),
        })
        return True
    except DuplicateKeyError:
        return False


def run_report_cycle(database=None, *, fetcher=fetch_latest_reading, sender=send_notification_email, now=None):
    if database is None:
      database = get_database()
    now = now or datetime.now(timezone.utc)
    owner = uuid.uuid4().hex
    _ensure_indexes(database)
    if not _acquire_lease(database, owner, now):
        return {"skipped": True, "users_checked": 0, "emails_sent": 0, "failures": 0}

    users_checked = 0
    emails_sent = 0
    failures = 0
    try:
        for preference in database["user_preferences"].find({"aqi_report_emails_enabled": True}):
            database["worker_leases"].update_one(
                {"_id": REPORT_LEASE_ID, "owner": owner},
                {"$set": {"lease_expires_at": datetime.now(timezone.utc) + timedelta(seconds=REPORT_LEASE_SECONDS)}},
            )
            user_id = preference.get("user_id")
            if not isinstance(user_id, ObjectId):
                continue
            user = database["users"].find_one({"_id": user_id}, {"email": 1, "email_verified": 1})
            if (
                user is None
                or user.get("email_verified") is not True
                or not isinstance(user.get("email"), str)
                or not user["email"].strip()
            ):
                continue
            location = _selected_location(preference)
            if location is None:
                continue
            users_checked += 1
            try:
                reading = fetcher(location)
            except (requests.exceptions.RequestException, ValueError, KeyError, TypeError) as error:
                failures += 1
                logger.warning("AQI report retrieval failed for one account (%s).", type(error).__name__)
                continue

            not_before = _quiet_end(location, now)
            report_key = _report_key(user_id, location, reading["timestamp"])
            event = database["aqi_report_email_events"].find_one({
                "user_id": user_id,
                "report_key": report_key,
            })
            if event is not None:
                if event.get("status") != "pending":
                    continue
                deferred_until = event.get("not_before")
                if isinstance(deferred_until, datetime):
                    if deferred_until.tzinfo is None:
                        deferred_until = deferred_until.replace(tzinfo=timezone.utc)
                    if deferred_until > now:
                        continue
            else:
                event = {
                "_id": uuid.uuid4().hex,
                "user_id": user_id,
                "report_key": report_key,
                "recipient_email": user["email"].strip(),
                "notification_type": "aqi_report",
                "location": location,
                "aqi_context": {
                    "us_aqi": reading["us_aqi"],
                    "timestamp": reading["timestamp"],
                    "timezone": reading["timezone"],
                    "data_source": reading["data_source"],
                    "pollutants": reading["pollutants"],
                },
                "status": "pending",
                "created_at": now,
                "expires_at": now + timedelta(days=90),
                }
                if not_before is not None:
                    event["not_before"] = not_before
                try:
                    database["aqi_report_email_events"].insert_one(event)
                except DuplicateKeyError:
                    continue
                if not_before is not None:
                    continue

            subject, html_body, text_body = _build_report(location, reading, preference)
            try:
                provider_response = sender(
                    user_id,
                    subject,
                    html_body,
                    text_body,
                    idempotency_key=f"aqi-report:{report_key}",
                )
                provider_id = provider_response.get("id") if isinstance(provider_response, dict) else None
                database["aqi_report_email_events"].update_one(
                    {"_id": event["_id"]},
                    {"$set": {"status": "accepted", "provider_id": provider_id, "sent_at": now}},
                )
                database["user_preferences"].update_one(
                    {"user_id": user_id},
                    {"$set": {"aqi_report_email_status": {"status": "accepted", "updated_at": now}}},
                )
                emails_sent += 1
            except (
                EmailConfigurationError,
                EmailDeliveryError,
                EmailNotificationsDisabledError,
                requests.exceptions.RequestException,
                PyMongoError,
                RuntimeError,
            ) as error:
                failure_type = getattr(error, "failure_type", type(error).__name__)
                database["aqi_report_email_events"].update_one(
                    {"_id": event["_id"]},
                    {"$set": {"status": "failed", "failure_reason": failure_type, "last_attempt_at": now}},
                )
                database["user_preferences"].update_one(
                    {"user_id": user_id},
                    {"$set": {"aqi_report_email_status": {
                        "status": "failed",
                        "updated_at": now,
                        "error_type": failure_type,
                    }}},
                )
                failures += 1
                logger.warning("AQI report email was not accepted (%s).", failure_type)
    finally:
        database["worker_leases"].update_one(
            {"_id": REPORT_LEASE_ID, "owner": owner},
            {"$set": {"lease_expires_at": datetime.now(timezone.utc)}},
        )
    return {"skipped": False, "users_checked": users_checked, "emails_sent": emails_sent, "failures": failures}


def run_forever(stop_event=None, interval_seconds=None):
    stop_event = stop_event or threading.Event()
    interval = interval_seconds or _interval_seconds()
    logger.info("Starting three-hour AQI report worker (interval=%s seconds).", interval)
    while not stop_event.is_set():
        try:
            database = get_database()
            result = run_report_cycle(database)
            now = datetime.now(timezone.utc)
            database["worker_status"].update_one(
                {"_id": "aqi-report-email-monitor"},
                {"$set": {
                    "worker_id": "aqi-report-email-worker",
                    "status": "running",
                    "heartbeat_at": now,
                    "poll_interval_seconds": interval,
                    "last_cycle_at": now,
                    "last_cycle_result": result,
                }, "$setOnInsert": {"started_at": now}},
                upsert=True,
            )
            if stop_event.wait(interval):
                break
        except (PyMongoError, RuntimeError, requests.exceptions.RequestException):
            logger.exception("AQI report cycle failed with full traceback.")
            if stop_event.wait(interval):
                break


if __name__ == "__main__":
    logging.basicConfig(
        level=os.environ.get("LOG_LEVEL", "INFO").upper(),
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    run_forever()
