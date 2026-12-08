from datetime import date, datetime, timedelta, timezone
import html
import math
import os
import re
import uuid

from bson import ObjectId
from bson.errors import InvalidId
from flask import Blueprint, current_app, jsonify, request, session
from pymongo.errors import PyMongoError
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from database.connection import get_database
from services.personalization_engine import (
    build_household_personal_guidance,
    get_profile_completion as get_personalization_profile_completion,
)
from services.pollution_alert_rules import (
    DEFAULT_EMAIL_ALERT_PREFERENCES,
    normalize_email_alert_preferences,
)
from services.email_service import (
    EmailConfigurationError,
    EmailDeliveryError,
    EmailNotificationsDisabledError,
    is_email_delivery_configured,
    send_notification_email,
)
from services.pollution_alert_worker import (
    WORKER_LEASE_ID,
    WORKER_PROCESS_LEASE_ID,
    _frontend_alert_url,
)


user_preferences_blueprint = Blueprint(
    "user_preferences",
    __name__,
    url_prefix="/api/preferences",
)
USER_PREFERENCES_INDEX_NAME = "user_preferences_user_id_unique"

HEALTH_PROFILE_FIELDS = {
    "age_group": {"under_18", "18_60", "above_60"},
    "respiratory_sensitivity": {"unknown", "none", "asthma", "allergies"},
    "activity_level": {"low", "moderate", "high"},
}
ACTIVITY_PREFERENCES_ACTIVITIES = {
    "walking",
    "running",
    "cycling",
    "outdoor_work",
    "jogging",
    "outdoor_exercise",
}
ACTIVITY_PREFERENCES_SCHEDULE_ACTIVITIES = (
    ACTIVITY_PREFERENCES_ACTIVITIES | {"custom"}
)
ACTIVITY_PREFERENCES_SCHEDULE_ACTIVITY_NAME_MAX_LENGTH = 80
ACTIVITY_PREFERENCES_SCHEDULE_NOTES_MAX_LENGTH = 500
ACTIVITY_PREFERENCES_DURATIONS = {1, 2, 3}
ACTIVITY_PREFERENCES_SCHEDULE_DAYS = {
    "monday", "tuesday", "wednesday", "thursday",
    "friday", "saturday", "sunday",
}
HEALTH_OPTIONAL_STRING_FIELDS = {
    "occupation": {"indoor", "outdoor", "mixed", "prefer_not_to_say"},
    "commute_type": {"none", "walking", "cycling", "public_transport", "car", "mixed", "other"},
}
HEALTH_RESPIRATORY_CONDITIONS = {
    "none", "asthma", "copd", "allergies", "chronic_bronchitis",
    "allergic_rhinitis", "sinusitis", "other",
}
HEALTH_CONDITION_OPTIONS = {
    "respiratory": {
        "none", "asthma", "copd", "chronic_bronchitis", "allergic_rhinitis",
        "sinusitis", "other",
    },
    "skin": {
        "none", "eczema", "psoriasis", "atopic_dermatitis",
        "contact_dermatitis", "urticaria", "rosacea", "sensitive_skin",
        "other",
    },
    "eye_nose_throat": {
        "none", "dry_sensitive_eyes", "allergic_conjunctivitis",
        "frequent_sneezing", "throat_irritation", "chronic_sinus_problems",
        "other",
    },
    "cardiovascular": {
        "none", "heart_disease", "high_blood_pressure", "other",
    },
    "other": {
        "none", "diabetes", "migraine", "reduced_immunity",
        "sleep_related_breathing", "pregnancy", "other",
    },
}
PROFILE_SENSITIVITIES = {
    "dust", "pollen", "smoke", "pet_dander", "mould", "chemical_fumes",
    "fragrances", "other", "none",
}
PROFILE_SYMPTOMS = {
    "coughing", "wheezing", "breathlessness", "headaches",
    "skin_irritation", "itching", "dry_watery_eyes", "sneezing",
    "throat_irritation", "other", "none",
}
PROFILE_ACTIVITY_OPTIONS = {
    "walking", "running", "cycling", "gym", "yoga", "sports",
    "gardening", "other",
}
PROFILE_RECOMMENDATION_OPTIONS = {
    "activity_timing", "exposure_reduction", "commute", "symptom_awareness",
    "forecast", "brief_explanations",
}
PROFILE_LANGUAGE_OPTIONS = {
    "en", "hi", "kn", "ta", "te", "ml", "bn", "mr", "other",
}
PROFILE_LOCATION_TYPES = {
    "home", "workplace", "college", "park", "frequently_visited", "other",
}
PROFILE_FAMILY_RELATIONSHIPS = {
    "child", "parent", "grandparent", "other",
}
HOUSEHOLD_COOKING_FUELS = {
    "lpg", "png", "electricity", "firewood", "coal", "charcoal",
    "kerosene", "other",
}
HOUSEHOLD_COOKING_FREQUENCIES = {
    "multiple_daily", "once_daily", "several_weekly", "weekly", "rarely",
}
HOUSEHOLD_SOURCES = {
    "mosquito_coil", "incense", "camphor", "tobacco_smoke", "candles",
    "cleaning_chemicals", "dust", "mould", "pet_dander",
    "construction_dust", "other",
}
HOUSEHOLD_EXPOSURE_FREQUENCIES = {
    "multiple_daily", "daily", "several_weekly", "weekly", "rarely",
}
HOUSEHOLD_YES_NO_OPTIONS = {"yes", "no", "sometimes", "not_sure"}
HOUSEHOLD_VENTILATION_OPTIONS = {
    "chimney", "exhaust_fan", "windows", "natural", "no_proper_ventilation",
}
HOUSEHOLD_ENVIRONMENT_OPTIONS = {
    "air_purifier": {"yes", "no", "not_sure"},
    "kitchen_chimney": {"yes", "no", "not_sure"},
    "exhaust_fan": {"yes", "no", "not_sure"},
    "air_conditioning": {"yes", "no", "not_sure"},
    "air_conditioning_usage": {
        "daily", "several_weekly", "occasionally", "rarely", "never", "not_sure",
    },
    "windows": {"usually_open", "usually_closed", "varies", "not_sure"},
    "ventilation_practice": {"often", "sometimes", "rarely", "not_sure"},
}
ALERT_HISTORY_LIMIT = 10
ALERT_ENABLED_DEFAULT = True
ALERT_ID_PATTERN = re.compile(r"^[a-z0-9_-]{1,80}$")
ALERT_TITLE_MAX_LENGTH = 160
NOTIFICATION_HISTORY_LIMIT = 100
TEST_EMAIL_COOLDOWN = timedelta(minutes=5)
HOUSEHOLD_ACTIVITY_CATEGORIES = {
    "cooking", "mosquito_coil", "incense", "cleaning",
    "tobacco_smoke", "windows", "exhaust", "dust", "mould",
    "pet_dander", "outdoor_entry", "other",
}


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


def get_authenticated_preference_document(fields=None):
    """Load preference data only for the authenticated MongoDB account."""
    user_id = _current_user_id()
    if user_id is None:
        return None

    database = get_database()
    if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
        session.clear()
        return None

    projection = {"_id": 0}
    if fields:
        projection.update({field: 1 for field in fields})
    return _preferences_collection().find_one(
        {"user_id": user_id},
        projection,
    ) or {}


def _validate_text(value, maximum, allow_empty=False):
    if value is None:
        return None
    if not isinstance(value, str):
        return False
    value = value.strip()
    if len(value) > maximum or (not allow_empty and not value):
        return False
    return value


def _validate_string_list(value, allowed, maximum=30):
    if (
        not isinstance(value, list)
        or len(value) > maximum
        or any(not isinstance(item, str) or item not in allowed for item in value)
        or len(set(value)) != len(value)
    ):
        return None
    return value


def _validate_optional_integer(value, minimum, maximum):
    if value is None:
        return None
    if isinstance(value, bool):
        return False
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return False
    if str(parsed) != str(value).strip() or not minimum <= parsed <= maximum:
        return False
    return parsed


def _validate_household_profile(profile):
    if not isinstance(profile, dict) or set(profile) - {
        "cooking", "sources", "indoor_hours", "environment",
        "other_sources", "other_protection",
    }:
        return None

    cooking = profile.get("cooking", {})
    if not isinstance(cooking, dict) or set(cooking) - {
        "fuels", "duration_minutes", "frequency", "visible_smoke",
        "smoke_spreads", "discomfort", "ventilation",
    }:
        return None
    fuels = _validate_string_list(
        cooking.get("fuels", []), HOUSEHOLD_COOKING_FUELS, 8
    )
    ventilation = _validate_string_list(
        cooking.get("ventilation", []), HOUSEHOLD_VENTILATION_OPTIONS, 5
    )
    if (
        fuels is None
        or ventilation is None
        or (
            "no_proper_ventilation" in ventilation
            and len(ventilation) > 1
        )
    ):
        return None
    normalized_cooking = {
        "fuels": fuels,
        "ventilation": ventilation,
    }

    duration = _validate_optional_integer(
        cooking.get("duration_minutes"), 0, 1440
    )
    if duration is False:
        return None
    normalized_cooking["duration_minutes"] = duration

    if "frequency" in cooking:
        frequency = cooking["frequency"]
        if frequency is not None and (
            not isinstance(frequency, str)
            or frequency not in HOUSEHOLD_COOKING_FREQUENCIES
        ):
            return None
        normalized_cooking["frequency"] = frequency
    else:
        normalized_cooking["frequency"] = None

    for field in ("visible_smoke", "smoke_spreads", "discomfort"):
        value = cooking.get(field)
        if value is not None and (
            not isinstance(value, str)
            or value not in HOUSEHOLD_YES_NO_OPTIONS
        ):
            return None
        normalized_cooking[field] = value

    sources = profile.get("sources", [])
    if not isinstance(sources, list) or len(sources) > len(HOUSEHOLD_SOURCES):
        return None
    normalized_sources = []
    seen_sources = set()
    for source in sources:
        if not isinstance(source, dict) or set(source) != {
            "type", "frequency", "duration_minutes",
        }:
            return None
        source_type = source["type"]
        frequency = source["frequency"]
        duration = _validate_optional_integer(
            source["duration_minutes"], 0, 1440
        )
        if (
            not isinstance(source_type, str)
            or source_type not in HOUSEHOLD_SOURCES
            or source_type in seen_sources
            or not isinstance(frequency, str)
            or frequency not in HOUSEHOLD_EXPOSURE_FREQUENCIES
            or duration is False
        ):
            return None
        seen_sources.add(source_type)
        normalized_sources.append({
            "type": source_type,
            "frequency": frequency,
            "duration_minutes": duration,
        })

    indoor_hours = profile.get("indoor_hours")
    if indoor_hours is not None:
        if isinstance(indoor_hours, bool):
            return None
        try:
            indoor_hours = float(indoor_hours)
        except (TypeError, ValueError):
            return None
        if not math.isfinite(indoor_hours) or not 0 <= indoor_hours <= 24:
            return None

    environment = profile.get("environment", {})
    if not isinstance(environment, dict) or set(environment) - set(
        HOUSEHOLD_ENVIRONMENT_OPTIONS
    ):
        return None
    normalized_environment = {}
    for field, allowed in HOUSEHOLD_ENVIRONMENT_OPTIONS.items():
        value = environment.get(field)
        if value is not None and (
            not isinstance(value, str) or value not in allowed
        ):
            return None
        normalized_environment[field] = value

    other_sources = _validate_text(
        profile.get("other_sources", ""), 300, allow_empty=True
    )
    other_protection = _validate_text(
        profile.get("other_protection", ""), 400, allow_empty=True
    )
    if other_sources is False or other_protection is False:
        return None

    return {
        "cooking": normalized_cooking,
        "sources": normalized_sources,
        "indoor_hours": indoor_hours,
        "environment": normalized_environment,
        "other_sources": other_sources or "",
        "other_protection": other_protection or "",
    }


def _validate_household_activity(activity, existing_id=None):
    if not isinstance(activity, dict):
        return None
    allowed = {
        "name", "category", "start_time", "end_time", "duration_minutes",
        "room", "notes", "id",
    }
    if set(activity) - allowed:
        return None
    name = _validate_text(activity.get("name"), 80)
    category = activity.get("category")
    start_time = _validate_text(activity.get("start_time"), 30)
    end_time = activity.get("end_time")
    room = _validate_text(activity.get("room"), 80, allow_empty=True)
    notes = _validate_text(activity.get("notes"), 300, allow_empty=True)
    if (
        not name
        or not isinstance(category, str)
        or category not in HOUSEHOLD_ACTIVITY_CATEGORIES
        or not start_time
        or room is False
        or notes is False
    ):
        return None
    if not re.match(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}", start_time):
        return None

    normalized_end = None
    if end_time not in (None, ""):
        normalized_end = _validate_text(end_time, 30)
        if not normalized_end or not re.match(
            r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}",
            normalized_end,
        ):
            return None
    duration = _validate_optional_integer(
        activity.get("duration_minutes"), 1, 1440
    )
    if duration is False:
        return None
    if duration is None and normalized_end:
        try:
            start_dt = datetime.fromisoformat(start_time)
            end_dt = datetime.fromisoformat(normalized_end)
            duration = int((end_dt - start_dt).total_seconds() // 60)
        except (TypeError, ValueError):
            return None
        if duration < 1:
            return None
    if duration is None:
        return None

    return {
        "id": existing_id or str(uuid.uuid4()),
        "name": name,
        "category": category,
        "start_time": start_time,
        "end_time": normalized_end,
        "duration_minutes": duration,
        "room": room or "",
        "notes": notes or "",
    }


def _validate_location(location):
    if not isinstance(location, dict) or set(location) - {
        "name", "country", "admin1", "latitude", "longitude", "timezone",
        "type", "id",
    }:
        return None
    name = _validate_text(location.get("name"), 120)
    if not name:
        return None
    normalized = {"name": name}
    for field, maximum in (("country", 80), ("admin1", 100), ("timezone", 80), ("type", 40), ("id", 80)):
        if field in location:
            value = _validate_text(location[field], maximum, allow_empty=True)
            if value is False:
                return None
            normalized[field] = value
    for field, minimum, maximum in (
        ("latitude", -90, 90),
        ("longitude", -180, 180),
    ):
        if field in location:
            value = location[field]
            if isinstance(value, bool):
                return None
            try:
                value = float(value)
            except (TypeError, ValueError):
                return None
            if not math.isfinite(value) or not minimum <= value <= maximum:
                return None
            normalized[field] = value
    if ("latitude" in normalized) != ("longitude" in normalized):
        return None
    return normalized


def _validate_air_quality_location(location):
    if not isinstance(location, dict) or set(location) - {
        "name", "country", "admin1", "latitude", "longitude", "timezone",
        "source", "selectionType", "locationMode", "location_mode", "updatedAt",
    }:
        return None

    source = location.get("source")
    if source not in {"manual", "device"}:
        return None

    normalized = _validate_location({
        key: value
        for key, value in location.items()
        if key != "source"
    })
    if (
        normalized is None
        or "latitude" not in normalized
        or "longitude" not in normalized
    ):
        return None

    normalized["latitude"] = round(normalized["latitude"], 6)
    normalized["longitude"] = round(normalized["longitude"], 6)
    normalized["source"] = source
    normalized["location_mode"] = "current" if source == "device" else "manual"
    return normalized


def _validate_email_alert_location(location):
    if not isinstance(location, dict) or set(location) - {
        "name", "country", "admin1", "latitude", "longitude", "timezone",
        "source", "selectionType", "updatedAt",
    }:
        return None
    normalized = _validate_location({
        key: value
        for key, value in location.items()
        if key in {
            "name", "country", "admin1", "latitude", "longitude", "timezone",
        }
    })
    if (
        normalized is None
        or "latitude" not in normalized
        or "longitude" not in normalized
    ):
        return None
    normalized["latitude"] = round(normalized["latitude"], 6)
    normalized["longitude"] = round(normalized["longitude"], 6)
    return normalized


def _validate_health_conditions(conditions):
    if not isinstance(conditions, dict) or set(conditions) - set(HEALTH_CONDITION_OPTIONS):
        return None
    normalized = {}
    for category, selected in conditions.items():
        values = _validate_string_list(selected, HEALTH_CONDITION_OPTIONS[category], 20)
        if values is None or ("none" in values and len(values) > 1):
            return None
        normalized[category] = values
    return normalized


def _validate_family_profiles(profiles):
    if not isinstance(profiles, list) or len(profiles) > 20:
        return None
    normalized = []
    seen_ids = set()
    for item in profiles:
        if not isinstance(item, dict) or set(item) - {
            "id", "name", "relationship", "exact_age", "health_conditions",
            "sensitivities", "preferences",
        }:
            return None
        profile_id = _validate_text(item.get("id"), 80)
        name = _validate_text(item.get("name"), 100)
        relationship = item.get("relationship")
        age = item.get("exact_age")
        conditions = _validate_health_conditions(
            item.get("health_conditions", {})
        )
        sensitivities = _validate_string_list(
            item.get("sensitivities", []), PROFILE_SENSITIVITIES
        )
        preferences = item.get("preferences", {})
        if (
            not profile_id or profile_id in seen_ids or not name
            or not isinstance(relationship, str) or relationship not in PROFILE_FAMILY_RELATIONSHIPS
            or isinstance(age, bool) or not isinstance(age, int) or not 1 <= age <= 120
            or conditions is None or sensitivities is None
            or not isinstance(preferences, dict)
            or set(preferences) - {"preferred_exercise_times", "preferred_language"}
        ):
            return None
        normalized_preferences = {}
        if "preferred_exercise_times" in preferences:
            times = _validate_string_list(
                preferences["preferred_exercise_times"],
                {"morning", "afternoon", "evening", "no_preference"},
                4,
            )
            if times is None:
                return None
            normalized_preferences["preferred_exercise_times"] = times
        if "preferred_language" in preferences:
            language = preferences["preferred_language"]
            if not isinstance(language, str) or language not in PROFILE_LANGUAGE_OPTIONS:
                return None
            normalized_preferences["preferred_language"] = language
        seen_ids.add(profile_id)
        normalized.append({
            "id": profile_id,
            "name": name,
            "relationship": relationship,
            "exact_age": age,
            "health_conditions": conditions,
            "sensitivities": sensitivities,
            "preferences": normalized_preferences,
        })
    return normalized


def _validate_health_profile(profile, require_exact_age=False):
    if not isinstance(profile, dict):
        return None

    optional_fields = {
        "age_group", "respiratory_sensitivity", "activity_level", "exposure_hours",
        "exact_age", "respiratory_conditions", "other_respiratory_sensitivity",
        "occupation", "occupation_title", "commute_type", "commute_minutes",
        "outdoor_activities", "outdoor_exposure_minutes", "full_name", "gender",
        "gender_description", "preferred_language", "preferred_language_other",
        "main_location", "health_conditions",
        "other_health_conditions", "sensitivities", "other_sensitivities",
        "symptoms", "other_symptoms", "symptom_frequency", "symptom_severity",
        "symptom_triggers", "symptom_context", "reaction_aqi", "previous_reactions",
        "medications", "health_precautions", "activity_restrictions",
        "usual_wake_time", "usual_sleep_time", "exercise_times", "commute_times",
        "locations", "environment", "protection", "family_profiles",
        "preferences",
    }
    if set(profile) - optional_fields:
        return None
    if require_exact_age and (
        "exact_age" not in profile or profile["exact_age"] is None
    ):
        return None

    normalized = {}
    for field, allowed_values in HEALTH_PROFILE_FIELDS.items():
        if field not in profile:
            continue
        value = profile.get(field)
        if not isinstance(value, str) or value not in allowed_values:
            return None
        normalized[field] = value

    if "exposure_hours" in profile:
        exposure_hours = profile["exposure_hours"]
        if isinstance(exposure_hours, bool):
            return None
        try:
            exposure_hours = float(exposure_hours)
        except (TypeError, ValueError):
            return None
        if not math.isfinite(exposure_hours) or not 0 <= exposure_hours <= 24:
            return None
        normalized["exposure_hours"] = exposure_hours

    if "exact_age" in profile:
        exact_age = profile["exact_age"]
        if exact_age is not None:
            if isinstance(exact_age, bool):
                return None
            try:
                exact_age = int(exact_age)
            except (TypeError, ValueError):
                return None
            if str(exact_age) != str(profile["exact_age"]).strip() or not 1 <= exact_age <= 120:
                return None
        normalized["exact_age"] = exact_age
        if exact_age is not None:
            normalized["age_group"] = (
                "under_18"
                if exact_age < 18
                else "18_60"
                if exact_age <= 60
                else "above_60"
            )

    if "respiratory_conditions" in profile:
        conditions = profile["respiratory_conditions"]
        if (
            not isinstance(conditions, list)
            or len(conditions) > 5
            or any(not isinstance(condition, str) for condition in conditions)
            or len(set(conditions)) != len(conditions)
            or any(condition not in HEALTH_RESPIRATORY_CONDITIONS for condition in conditions)
        ):
            return None
        normalized["respiratory_conditions"] = conditions

    if "other_respiratory_sensitivity" in profile:
        other = profile["other_respiratory_sensitivity"]
        if other is not None and (
            not isinstance(other, str)
            or len(other.strip()) > 200
        ):
            return None
        normalized["other_respiratory_sensitivity"] = (
            other.strip() if isinstance(other, str) and other.strip() else None
        )

    for field, allowed in HEALTH_OPTIONAL_STRING_FIELDS.items():
        if field in profile:
            value = profile[field]
            if value is not None and (not isinstance(value, str) or value not in allowed):
                return None
            normalized[field] = value

    for field, maximum in (
        ("commute_minutes", 180),
        ("outdoor_exposure_minutes", 1440),
    ):
        if field in profile:
            value = profile[field]
            if value is not None:
                if isinstance(value, bool):
                    return None
                try:
                    value = int(value)
                except (TypeError, ValueError):
                    return None
                if not 0 <= value <= maximum:
                    return None
            normalized[field] = value

    if "outdoor_activities" in profile:
        activities = profile["outdoor_activities"]
        allowed = PROFILE_ACTIVITY_OPTIONS
        if (
            not isinstance(activities, list)
            or len(activities) > 10
            or any(not isinstance(activity, str) for activity in activities)
            or len(set(activities)) != len(activities)
            or any(activity not in allowed for activity in activities)
        ):
            return None
        normalized["outdoor_activities"] = activities

    if "gender" in profile:
        gender = profile["gender"]
        if isinstance(gender, str):
            gender = gender.strip().lower()
        legacy_gender_map = {
            "woman": "female",
            "man": "male",
            "self_described": "prefer_not_to_say",
            "non-binary": "non_binary",
            "prefer not to say": "prefer_not_to_say",
        }
        gender = legacy_gender_map.get(gender, gender)
        if gender not in {"female", "male", "non_binary", "prefer_not_to_say", ""}:
            return None
        normalized["gender"] = gender or None

    text_fields = {
        "full_name": 100,
        "gender_description": 80,
        "preferred_language_other": 60,
        "occupation_title": 100,
        "other_health_conditions": 300,
        "other_sensitivities": 300,
        "other_symptoms": 300,
        "symptom_frequency": 100,
        "symptom_severity": 40,
        "symptom_triggers": 500,
        "previous_reactions": 1000,
        "health_precautions": 1000,
        "activity_restrictions": 500,
        "usual_wake_time": 10,
        "usual_sleep_time": 10,
        "commute_times": 100,
    }
    for field, maximum in text_fields.items():
        if field in profile:
            value = _validate_text(profile[field], maximum, allow_empty=True)
            if value is False:
                return None
            normalized[field] = value

    if "preferred_language" in profile:
        language = profile["preferred_language"]
        if not isinstance(language, str) or language not in PROFILE_LANGUAGE_OPTIONS:
            return None
        normalized["preferred_language"] = language

    if "main_location" in profile:
        location = (
            None
            if profile["main_location"] is None
            else _validate_location(profile["main_location"])
        )
        if profile["main_location"] is None:
            normalized["main_location"] = None
        elif location is None:
            return None
        else:
            normalized["main_location"] = location

    if "health_conditions" in profile:
        conditions = _validate_health_conditions(profile["health_conditions"])
        if conditions is None:
            return None
        normalized["health_conditions"] = conditions

    for field, allowed in (
        ("sensitivities", PROFILE_SENSITIVITIES),
        ("symptoms", PROFILE_SYMPTOMS),
        ("exercise_times", {"morning", "afternoon", "evening", "no_preference"}),
    ):
        if field in profile:
            values = _validate_string_list(profile[field], allowed)
            if values is None or ("none" in values and len(values) > 1):
                return None
            normalized[field] = values

    if "symptom_context" in profile:
        context = profile["symptom_context"]
        allowed = {"indoors", "outdoors", "both", "unknown"}
        if context is not None and (
            not isinstance(context, str) or context not in allowed
        ):
            return None
        normalized["symptom_context"] = context

    if "reaction_aqi" in profile:
        value = profile["reaction_aqi"]
        if value is not None:
            if isinstance(value, bool):
                return None
            try:
                value = int(value)
            except (TypeError, ValueError):
                return None
            if not 0 <= value <= 500:
                return None
        normalized["reaction_aqi"] = value

    for field in ("medications",):
        if field in profile:
            values = profile[field]
            if (
                not isinstance(values, list)
                or len(values) > 20
                or any(not isinstance(item, str) or len(item.strip()) > 120 for item in values)
            ):
                return None
            normalized[field] = [item.strip() for item in values if item.strip()]

    if "locations" in profile:
        locations = profile["locations"]
        if not isinstance(locations, list) or len(locations) > 20:
            return None
        normalized_locations = []
        seen_locations = set()
        for item in locations:
            location = _validate_location(item)
            if (
                location is None
                or not isinstance(location.get("type"), str)
                or location.get("type") not in PROFILE_LOCATION_TYPES
            ):
                return None
            identity = (location["type"], location["name"].casefold())
            if identity in seen_locations:
                return None
            seen_locations.add(identity)
            normalized_locations.append(location)
        normalized["locations"] = normalized_locations

    object_fields = {
        "environment": {
            "ventilation": {"good", "limited", "unknown"},
            "windows": {"usually_open", "usually_closed", "varies", "unknown"},
            "air_conditioning": {"yes", "no", "unknown"},
            "work_environment": {"indoors", "outdoors", "mixed", "unknown"},
        },
        "protection": {
            "n95_usage": {"regularly", "sometimes", "never", "unknown"},
            "air_purifier": {"yes", "no", "unknown"},
            "kitchen_exhaust": {"yes", "no", "unknown"},
        },
        "preferences": {
            "alert_frequency": {"high", "standard", "low", "off"},
            "explanation_style": {"brief", "detailed", "simple"},
        },
    }
    for field, allowed_fields in object_fields.items():
        if field not in profile:
            continue
        value = profile[field]
        if not isinstance(value, dict) or set(value) - (
            set(allowed_fields) | {
                "recommendation_preferences", "preferred_exercise_times",
                "other_equipment",
            }
        ):
            return None
        normalized_object = {}
        for key, allowed in allowed_fields.items():
            if key in value:
                if not isinstance(value[key], str) or value[key] not in allowed:
                    return None
                normalized_object[key] = value[key]
        if "other_equipment" in value:
            equipment = _validate_text(value["other_equipment"], 300, allow_empty=True)
            if equipment is False:
                return None
            normalized_object["other_equipment"] = equipment
        for key in ("recommendation_preferences", "preferred_exercise_times"):
            if key in value:
                allowed = (
                    PROFILE_RECOMMENDATION_OPTIONS
                    if key == "recommendation_preferences"
                    else {"morning", "afternoon", "evening", "no_preference"}
                )
                values = _validate_string_list(value[key], allowed, 10)
                if values is None:
                    return None
                normalized_object[key] = values
        normalized[field] = normalized_object

    if "family_profiles" in profile:
        family_profiles = _validate_family_profiles(profile["family_profiles"])
        if family_profiles is None:
            return None
        normalized["family_profiles"] = family_profiles
    return normalized


def _validate_activity_preferences(preferences):
    if not isinstance(preferences, dict):
        return None

    if set(preferences) == {"activity", "duration"}:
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

    if set(preferences) != {"schedule"}:
        return None
    schedule = preferences["schedule"]
    if not isinstance(schedule, list) or len(schedule) > 21:
        return None

    normalized = []
    seen = set()
    seen_ids = set()
    for item in schedule:
        required_fields = {
            "day", "activity", "start_hour", "end_hour", "duration_minutes"
        }
        recommendation_fields = {
            "scheduled_date", "start_time", "end_time", "time_zone"
        }
        optional_fields = {
            "custom_activity_name",
            "notes",
            "id",
            "created_at",
            "updated_at",
        } | recommendation_fields
        if (
            not isinstance(item, dict)
            or not required_fields.issubset(item)
            or not set(item).issubset(required_fields | optional_fields)
        ):
            return None
        day = (
            item["day"].strip().lower()
            if isinstance(item["day"], str)
            else item["day"]
        )
        activity = item["activity"]
        start_hour = item["start_hour"]
        end_hour = item["end_hour"]
        duration = item["duration_minutes"]
        recommendation_field_count = sum(
            field in item for field in recommendation_fields
        )
        scheduled_date = item.get("scheduled_date")
        start_time_value = item.get("start_time")
        end_time_value = item.get("end_time")
        time_zone = item.get("time_zone")
        if (
            not isinstance(day, str)
            or day not in ACTIVITY_PREFERENCES_SCHEDULE_DAYS
        ):
            return None
        if (
            not isinstance(activity, str)
            or activity not in ACTIVITY_PREFERENCES_SCHEDULE_ACTIVITIES
        ):
            return None
        custom_activity_name = item.get("custom_activity_name")
        if activity == "custom":
            if (
                not isinstance(custom_activity_name, str)
                or not custom_activity_name.strip()
                or len(custom_activity_name.strip())
                > ACTIVITY_PREFERENCES_SCHEDULE_ACTIVITY_NAME_MAX_LENGTH
            ):
                return None
            custom_activity_name = custom_activity_name.strip()
        elif custom_activity_name is not None:
            return None
        notes = item.get("notes")
        if notes is not None and (
            not isinstance(notes, str)
            or len(notes) > ACTIVITY_PREFERENCES_SCHEDULE_NOTES_MAX_LENGTH
        ):
            return None
        if (
            isinstance(start_hour, bool)
            or not isinstance(start_hour, int)
            or not 0 <= start_hour <= 23
            or isinstance(end_hour, bool)
            or not isinstance(end_hour, int)
            or not 1 <= end_hour <= 24
            or end_hour <= start_hour
            or isinstance(duration, bool)
            or not isinstance(duration, int)
            or not 1 <= duration <= 360
            or duration > (end_hour - start_hour) * 60
        ):
            return None
        if recommendation_field_count not in (0, len(recommendation_fields)):
            return None
        if recommendation_field_count:
            if (
                not isinstance(scheduled_date, str)
                or not isinstance(time_zone, str)
                or not time_zone.strip()
                or len(time_zone) > 100
                or not isinstance(start_time_value, str)
                or not isinstance(end_time_value, str)
                or not re.search(r"(?:Z|[+-]\d{2}:\d{2})$", start_time_value)
                or not re.search(r"(?:Z|[+-]\d{2}:\d{2})$", end_time_value)
            ):
                return None
            try:
                date_value = date.fromisoformat(scheduled_date)
                start_value = datetime.fromisoformat(
                    start_time_value[:-1] + "+00:00"
                    if start_time_value.endswith("Z")
                    else start_time_value
                )
                end_value = datetime.fromisoformat(
                    end_time_value[:-1] + "+00:00"
                    if end_time_value.endswith("Z")
                    else end_time_value
                )
                schedule_zone = ZoneInfo(time_zone.strip())
            except (ValueError, ZoneInfoNotFoundError):
                return None
            local_start = start_value.astimezone(schedule_zone)
            local_end = end_value.astimezone(schedule_zone)
            expected_end_hour = (
                24
                if local_end.date() != date_value
                else local_end.hour + (1 if local_end.minute else 0)
            )
            expected_end_hour = min(
                24,
                max(local_start.hour + 1, expected_end_hour),
            )
            if (
                date_value.isoformat() != scheduled_date
                or start_value.tzinfo is None
                or start_value.utcoffset() is None
                or end_value.tzinfo is None
                or end_value.utcoffset() is None
                or local_start.date() != date_value
                or local_start.strftime("%A").lower() != day
                or start_hour != local_start.hour
                or end_hour != expected_end_hour
                or end_value <= start_value
                or (end_value - start_value).total_seconds() != duration * 60
                or start_value.astimezone(timezone.utc) <= datetime.now(timezone.utc)
            ):
                return None
        key = (
            day,
            activity,
            custom_activity_name.lower() if activity == "custom" else "",
            start_hour,
            end_hour,
            duration,
            scheduled_date if recommendation_field_count else None,
            start_time_value if recommendation_field_count else None,
            end_time_value if recommendation_field_count else None,
        )
        if key in seen:
            return None
        seen.add(key)
        entry_id = item.get("id")
        if entry_id is not None and (
            not isinstance(entry_id, str)
            or not entry_id.strip()
            or len(entry_id) > 64
            or entry_id in seen_ids
        ):
            return None
        entry_id = entry_id or str(uuid.uuid4())
        seen_ids.add(entry_id)
        now_text = datetime.now(timezone.utc).isoformat()
        created_at = item.get("created_at", now_text)
        updated_at = item.get("updated_at", created_at)
        for timestamp in (created_at, updated_at):
            if not isinstance(timestamp, str):
                return None
            try:
                parsed_timestamp = datetime.fromisoformat(
                    timestamp[:-1] + "+00:00"
                    if timestamp.endswith("Z")
                    else timestamp
                )
            except ValueError:
                return None
            if parsed_timestamp.tzinfo is None or parsed_timestamp.utcoffset() is None:
                return None
        normalized_item = {
            "id": entry_id,
            "day": day,
            "activity": activity,
            "start_hour": start_hour,
            "end_hour": end_hour,
            "duration_minutes": duration,
            "created_at": created_at,
            "updated_at": updated_at,
        }
        if activity == "custom":
            normalized_item["custom_activity_name"] = custom_activity_name
        if isinstance(notes, str) and notes.strip():
            normalized_item["notes"] = notes.strip()
        if recommendation_field_count:
            normalized_item.update({
                "scheduled_date": scheduled_date,
                "start_time": start_time_value,
                "end_time": end_time_value,
                "time_zone": time_zone.strip(),
            })
        normalized.append(normalized_item)
    if _activity_schedule_has_conflicts(normalized):
        return None
    return {"schedule": normalized}


def _activity_schedule_has_conflicts(schedule):
    def interval(item):
        if not item.get("scheduled_date"):
            return {
                "day": item["day"],
                "date": None,
                "start": item["start_hour"] * 60,
                "end": (
                    item["start_hour"] * 60 + item["duration_minutes"]
                ),
                "utc": None,
            }
        start = datetime.fromisoformat(
            item["start_time"][:-1] + "+00:00"
            if item["start_time"].endswith("Z")
            else item["start_time"]
        )
        end = datetime.fromisoformat(
            item["end_time"][:-1] + "+00:00"
            if item["end_time"].endswith("Z")
            else item["end_time"]
        )
        zone = ZoneInfo(item["time_zone"])
        local_start = start.astimezone(zone)
        local_end = end.astimezone(zone)
        return {
            "day": item["day"],
            "date": item["scheduled_date"],
            "start": local_start.hour * 60 + local_start.minute,
            "end": 24 * 60
            if local_end.date() != local_start.date()
            else local_end.hour * 60 + local_end.minute,
            "utc": (start, end),
        }

    intervals = [interval(item) for item in schedule]
    for index, first in enumerate(intervals):
        for second in intervals[index + 1:]:
            if first["day"] != second["day"]:
                continue
            if first["date"] and second["date"]:
                if first["date"] != second["date"]:
                    continue
                if first["utc"][0] < second["utc"][1] and \
                        second["utc"][0] < first["utc"][1]:
                    return True
                continue
            if first["start"] < second["end"] and \
                    second["start"] < first["end"]:
                return True
    return False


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


def _activity_schedule_entry_metadata(entry, now):
    normalized = dict(entry)
    if not isinstance(normalized.get("id"), str) or not normalized["id"].strip():
        normalized["id"] = str(uuid.uuid4())
    if not isinstance(normalized.get("created_at"), str):
        normalized["created_at"] = now.isoformat()
    if not isinstance(normalized.get("updated_at"), str):
        normalized["updated_at"] = normalized["created_at"]
    return normalized


def _get_activity_schedule(collection, user_id, initialize=False):
    for _ in range(3):
        document = collection.find_one(
            {"user_id": user_id},
            {"_id": 0, "activity_preferences": 1},
        )
        current = document.get("activity_preferences") if document else None
        if current is None:
            if not initialize:
                return None, None
            target = {"schedule": []}
        elif isinstance(current, dict) and isinstance(current.get("schedule"), list):
            now = datetime.now(timezone.utc)
            target_schedule = []
            used_ids = set()
            for entry in current["schedule"]:
                if not isinstance(entry, dict):
                    return None, "Your saved activity schedule contains invalid data."
                normalized = _activity_schedule_entry_metadata(entry, now)
                if isinstance(normalized.get("day"), str):
                    normalized["day"] = normalized["day"].strip().lower()
                if normalized["id"] in used_ids:
                    normalized["id"] = str(uuid.uuid4())
                used_ids.add(normalized["id"])
                target_schedule.append(normalized)
            target = {"schedule": target_schedule}
        elif (
            isinstance(current, dict)
            and current.get("activity") in ACTIVITY_PREFERENCES_ACTIVITIES
            and isinstance(current.get("duration"), int)
        ):
            now = datetime.now(timezone.utc)
            target = {
                "schedule": [_activity_schedule_entry_metadata({
                    "day": "monday",
                    "activity": current["activity"],
                    "start_hour": 6,
                    "end_hour": 8,
                    "duration_minutes": current["duration"] * 60,
                }, now)]
            }
        else:
            return None, "Your saved activity schedule could not be loaded."

        if current == target:
            return target, None
        now = datetime.now(timezone.utc)
        result = collection.update_one(
            {"user_id": user_id, "activity_preferences": current},
            {
                "$set": {
                    "activity_preferences": target,
                    "updated_at": now,
                },
                "$setOnInsert": {
                    "user_id": user_id,
                    "created_at": now,
                },
            },
            upsert=document is None,
        )
        if result.matched_count or result.upserted_id is not None:
            return target, None
    return None, "Your saved activity schedule changed. Reload and try again."


def _validated_schedule_entry(entry, entry_id=None, now=None):
    validated = _validate_activity_preferences({"schedule": [entry]})
    if validated is None:
        return None
    normalized = validated["schedule"][0]
    timestamp = (now or datetime.now(timezone.utc)).isoformat()
    normalized["id"] = entry_id or str(uuid.uuid4())
    if isinstance(entry, dict) and isinstance(entry.get("created_at"), str):
        normalized["created_at"] = entry["created_at"]
    else:
        normalized["created_at"] = timestamp
    normalized["updated_at"] = timestamp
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
            "browser_alerts_enabled": 1,
            "alert_history": 1,
            "email_alerts_enabled": 1,
            "email_alert_preferences": 1,
            "email_alert_location": 1,
            "notification_location": 1,
            "pollution_alert_email_status": 1,
            "aqi_report_emails_enabled": 1,
            "aqi_report_email_status": 1,
            "air_quality_location": 1,
        },
    )
    if document is None:
        document = {}
    email_settings = normalize_email_alert_preferences(
        document.get("email_alert_preferences")
    ) or DEFAULT_EMAIL_ALERT_PREFERENCES
    email_alerts_enabled = document.get("email_alerts_enabled") is True
    return {
        "alerts_enabled": document.get(
            "alerts_enabled",
            ALERT_ENABLED_DEFAULT,
        ),
        "alerts_enabled_configured": "alerts_enabled" in document,
        "browser_alerts_enabled": document.get("browser_alerts_enabled") is True,
        "browser_alerts_enabled_configured": "browser_alerts_enabled" in document,
        "alert_history": [
            {
                **entry,
                "timestamp": _format_alert_timestamp(entry.get("timestamp")),
            }
            for entry in document.get("alert_history", [])
        ],
        "email_alerts_enabled": email_alerts_enabled,
        "email_alerts_enabled_configured": "email_alerts_enabled" in document,
        "email_alert_preferences": email_settings,
        "email_alert_preferences_configured": (
            normalize_email_alert_preferences(
                document.get("email_alert_preferences")
            ) is not None
        ),
        "email_alert_location": document.get("email_alert_location"),
        "monitoring_location": (
            document.get("notification_location")
            or document.get("email_alert_location")
        ),
        "email_delivery_status": _format_notification_status(
            document.get("pollution_alert_email_status")
        ),
        "aqi_report_emails_enabled": document.get(
            "aqi_report_emails_enabled"
        ) is True,
        "aqi_report_emails_enabled_configured":
            "aqi_report_emails_enabled" in document,
        "aqi_report_email_status": _format_notification_status(
            document.get("aqi_report_email_status")
        ),
        "aqi_report_location": document.get("air_quality_location"),
        "email_delivery_configured": is_email_delivery_configured(),
    }


def _format_notification_status(status):
    if not isinstance(status, dict):
        return None
    return {
        **status,
        "updated_at": _format_alert_timestamp(status.get("updated_at")),
    }


def _notification_payload(notification):
    result = {
        key: value
        for key, value in notification.items()
        if key not in {"_id", "user_id", "location_key"}
    }
    result["id"] = str(notification.get("_id", ""))
    for field in ("created_at", "read_at", "email_sent_at", "email_last_attempt_at"):
        result[field] = _format_alert_timestamp(notification.get(field))
    return result


def _notification_center_data(database, user_id):
    collection = database["pollution_alert_notifications"]
    cursor = collection.find({"user_id": user_id})
    if isinstance(cursor, list):
        documents = cursor
        documents.sort(
            key=lambda item: (
                _format_alert_timestamp(item.get("created_at")) or ""
            ),
            reverse=True,
        )
        unread_count = sum(
            1
            for item in documents
            if item.get("in_app_enabled") is True and not item.get("read_at")
        )
        documents = documents[:NOTIFICATION_HISTORY_LIMIT]
    else:
        documents = list(
            cursor.sort("created_at", -1).limit(NOTIFICATION_HISTORY_LIMIT)
        )
        unread_count = collection.count_documents({
            "user_id": user_id,
            "in_app_enabled": True,
            "read_at": None,
        })
    return {
        "notifications": [_notification_payload(item) for item in documents],
        "unread_count": unread_count,
    }


def _worker_status_data(database, now=None):
    status_doc = database["worker_status"].find_one({
        "_id": WORKER_LEASE_ID,
    })
    if status_doc is None:
        return {
            "status": "unavailable",
            "last_heartbeat_at": None,
            "last_cycle_at": None,
            "last_error_type": None,
            "poll_interval_seconds": None,
        }

    heartbeat = status_doc.get("heartbeat_at")
    raw_interval = status_doc.get("poll_interval_seconds")
    try:
        interval = int(raw_interval)
    except (TypeError, ValueError):
        interval = 900
    current_time = now or datetime.now(timezone.utc)
    if current_time.tzinfo is None:
        current_time = current_time.replace(tzinfo=timezone.utc)
    process_lease = database["worker_leases"].find_one({
        "_id": WORKER_PROCESS_LEASE_ID,
    })
    lease_expires_at = (
        process_lease.get("lease_expires_at")
        if process_lease is not None
        else None
    )
    if isinstance(lease_expires_at, datetime) and lease_expires_at.tzinfo is None:
        lease_expires_at = lease_expires_at.replace(tzinfo=timezone.utc)
    lease_is_active = bool(
        process_lease
        and process_lease.get("owner") == status_doc.get("worker_id")
        and isinstance(lease_expires_at, datetime)
        and lease_expires_at.astimezone(timezone.utc)
        > current_time.astimezone(timezone.utc)
    )
    if isinstance(heartbeat, datetime):
        if heartbeat.tzinfo is None:
            heartbeat = heartbeat.replace(tzinfo=timezone.utc)
        heartbeat_age = current_time.astimezone(timezone.utc) - heartbeat.astimezone(
            timezone.utc
        )
        fresh = (
            lease_is_active
            and timedelta(seconds=-60) <= heartbeat_age <= timedelta(seconds=120)
        )
    else:
        fresh = False

    return {
        "status": (
            "error"
            if fresh and status_doc.get("status") == "error"
            else "active"
            if fresh and status_doc.get("status") == "running"
            else "unavailable"
        ),
        "last_heartbeat_at": _format_alert_timestamp(heartbeat),
        "last_cycle_at": _format_alert_timestamp(status_doc.get("last_cycle_at")),
        "last_error_type": (
            status_doc.get("last_error_type") if fresh else None
        ),
        "poll_interval_seconds": interval,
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
        ),
        "profile_completion": get_personalization_profile_completion(
            (preferences or {}).get("health_profile")
        ),
    })


@user_preferences_blueprint.get("/air-quality-location")
def get_air_quality_location():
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
            {"_id": 0, "air_quality_location": 1, "location_mode": 1},
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify({
        "air_quality_location": (
            preferences.get("air_quality_location") if preferences else None
        ),
        "location_mode": (
            preferences.get("location_mode")
            if preferences and preferences.get("location_mode") in {"current", "manual"}
            else None
        ),
    })


@user_preferences_blueprint.put("/air-quality-location")
def save_air_quality_location():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or set(payload) != {"location"}:
        return jsonify({"error": "Submit a valid air-quality location."}), 400

    location = _validate_air_quality_location(payload["location"])
    if location is None:
        return jsonify({"error": "Submit a valid air-quality location."}), 400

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
                    "air_quality_location": location,
                    "location_mode": location["location_mode"],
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

    return jsonify({"air_quality_location": location})


@user_preferences_blueprint.delete("/air-quality-location")
def delete_air_quality_location():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401

    now = datetime.now(timezone.utc)
    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401

        _preferences_collection().update_one(
            {"user_id": user_id},
            {
                "$unset": {
                    "air_quality_location": "",
                    "location_mode": "",
                },
                "$set": {"updated_at": now},
            },
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify({"air_quality_location": None})


@user_preferences_blueprint.put("/health-profile")
def save_health_profile():
    return _save_health_profile(require_exact_age=False)


@user_preferences_blueprint.get("/household-exposure")
def get_household_exposure():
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
            {
                "_id": 0,
                "household_profile": 1,
                "household_updated_at": 1,
                "health_profile": 1,
            },
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify({
        "household_profile": (
            preferences.get("household_profile") if preferences else None
        ),
        "updated_at": (
            _format_alert_timestamp(preferences.get("household_updated_at"))
            if preferences else None
        ),
        "personalized_guidance": build_household_personal_guidance(
            (preferences or {}).get("household_profile"),
            (preferences or {}).get("health_profile"),
        ),
    })


@user_preferences_blueprint.put("/household-exposure")
def save_household_exposure():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or set(payload) != {"household_profile"}:
        return jsonify({"error": "Submit valid household details."}), 400

    household_profile = _validate_household_profile(payload["household_profile"])
    if household_profile is None:
        return jsonify({"error": "Submit valid household details."}), 400

    now = datetime.now(timezone.utc)
    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401
        preferences = _preferences_collection()
        existing = preferences.find_one(
            {"user_id": user_id},
            {"_id": 0, "health_profile": 1},
        ) or {}
        preferences.update_one(
            {"user_id": user_id},
            {
                "$set": {
                    "household_profile": household_profile,
                    "household_updated_at": now,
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

    return jsonify({
        "household_profile": household_profile,
        "updated_at": _format_alert_timestamp(now),
        "personalized_guidance": build_household_personal_guidance(
            household_profile,
            existing.get("health_profile"),
        ),
    })


@user_preferences_blueprint.delete("/household-exposure")
def delete_household_exposure():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401

    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401
        _preferences_collection().update_one(
            {"user_id": user_id},
            {
                "$unset": {
                    "household_profile": "",
                    "household_updated_at": "",
                },
                "$set": {"updated_at": datetime.now(timezone.utc)},
            },
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify({"household_profile": None, "updated_at": None})


@user_preferences_blueprint.get("/household-activities")
def get_household_activities():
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
            {"_id": 0, "household_activities": 1},
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)
    activities = (preferences or {}).get("household_activities") or []
    activities.sort(
        key=lambda item: str(item.get("start_time", "")),
        reverse=True,
    )
    return jsonify({"activities": activities})


@user_preferences_blueprint.post("/household-activities")
def create_household_activity():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or set(payload) != {"activity"}:
        return jsonify({"error": "Submit one valid household activity."}), 400
    activity = _validate_household_activity(payload["activity"])
    if activity is None:
        return jsonify({"error": "Submit valid household activity details."}), 400
    now = datetime.now(timezone.utc)
    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401
        preferences = _preferences_collection()
        existing = preferences.find_one(
            {"user_id": user_id},
            {"_id": 0, "household_activities": 1},
        ) or {}
        activities = existing.get("household_activities") or []
        if len(activities) >= 500:
            return jsonify({"error": "Household activity history has reached its limit."}), 400
        activities.append(activity)
        preferences.update_one(
            {"user_id": user_id},
            {
                "$set": {
                    "household_activities": activities,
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
    return jsonify({"activity": activity}), 201


@user_preferences_blueprint.put("/household-activities/<activity_id>")
def update_household_activity(activity_id):
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or set(payload) != {"activity"}:
        return jsonify({"error": "Submit one valid household activity."}), 400
    activity = _validate_household_activity(payload["activity"], existing_id=activity_id)
    if activity is None:
        return jsonify({"error": "Submit valid household activity details."}), 400
    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401
        preferences = _preferences_collection()
        existing = preferences.find_one(
            {"user_id": user_id},
            {"_id": 0, "household_activities": 1},
        ) or {}
        activities = existing.get("household_activities") or []
        updated = []
        found = False
        for item in activities:
            if item.get("id") == activity_id:
                updated.append(activity)
                found = True
            else:
                updated.append(item)
        if not found:
            return jsonify({"error": "Household activity was not found."}), 404
        preferences.update_one(
            {"user_id": user_id},
            {
                "$set": {
                    "household_activities": updated,
                    "updated_at": datetime.now(timezone.utc),
                }
            },
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)
    return jsonify({"activity": activity})


@user_preferences_blueprint.delete("/household-activities/<activity_id>")
def delete_household_activity(activity_id):
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401
    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401
        preferences = _preferences_collection()
        existing = preferences.find_one(
            {"user_id": user_id},
            {"_id": 0, "household_activities": 1},
        ) or {}
        activities = existing.get("household_activities") or []
        remaining = [item for item in activities if item.get("id") != activity_id]
        if len(remaining) == len(activities):
            return jsonify({"error": "Household activity was not found."}), 404
        preferences.update_one(
            {"user_id": user_id},
            {
                "$set": {
                    "household_activities": remaining,
                    "updated_at": datetime.now(timezone.utc),
                }
            },
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)
    return jsonify({"deleted": True})




@user_preferences_blueprint.put("/health-profile/onboarding")
def complete_health_profile_onboarding():
    return _save_health_profile(require_exact_age=True)


@user_preferences_blueprint.get("/profile-completion")
def get_profile_completion():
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
            {
                "_id": 0,
                "profile_prompt_dismissed": 1,
                "health_profile": 1,
            },
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify({
        "dismissed": bool(
            preferences and preferences.get("profile_prompt_dismissed", False)
        ),
        "profile_completion": get_personalization_profile_completion(
            (preferences or {}).get("health_profile")
        ),
    })


@user_preferences_blueprint.put("/profile-completion")
def dismiss_profile_completion():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or set(payload) != {"dismissed"} or payload["dismissed"] is not True:
        return jsonify({"error": "Submit a valid profile completion choice."}), 400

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
                    "profile_prompt_dismissed": True,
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

    return jsonify({"dismissed": True})


def _save_health_profile(require_exact_age):
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401

    payload = request.get_json(silent=True)
    if (
        not isinstance(payload, dict)
        or set(payload) - {"health_profile", "clear_fields"}
        or "health_profile" not in payload
    ):
        return jsonify({"error": "Submit a valid health profile."}), 400

    clear_fields = payload.get("clear_fields", [])
    allowed_profile_fields = {
        "age_group", "respiratory_sensitivity", "activity_level", "exposure_hours",
        "exact_age", "respiratory_conditions", "other_respiratory_sensitivity",
        "occupation", "occupation_title", "commute_type", "commute_minutes",
        "outdoor_activities", "outdoor_exposure_minutes", "full_name", "gender",
        "gender_description", "preferred_language", "preferred_language_other",
        "main_location", "health_conditions", "other_health_conditions",
        "sensitivities", "other_sensitivities", "symptoms", "other_symptoms",
        "symptom_frequency", "symptom_severity", "symptom_triggers",
        "symptom_context", "reaction_aqi", "previous_reactions", "medications",
        "health_precautions", "activity_restrictions", "usual_wake_time",
        "usual_sleep_time", "exercise_times", "commute_times", "locations",
        "environment", "protection", "family_profiles", "preferences",
    }
    if (
        not isinstance(clear_fields, list)
        or any(not isinstance(field, str) or field not in allowed_profile_fields for field in clear_fields)
        or len(clear_fields) != len(set(clear_fields))
        or set(clear_fields).intersection(payload["health_profile"] if isinstance(payload["health_profile"], dict) else {})
    ):
        return jsonify({"error": "Submit valid profile fields to clear."}), 400

    health_profile = _validate_health_profile(
        payload["health_profile"],
        require_exact_age=require_exact_age,
    )
    if health_profile is None:
        candidate = payload["health_profile"]
        invalid_fields = []
        if isinstance(candidate, dict):
            invalid_fields = [
                field for field, value in candidate.items()
                if _validate_health_profile({field: value}) is None
            ]
        detail = (
            f"Invalid health profile field(s): {', '.join(invalid_fields)}."
            if invalid_fields
            else "Submit values that match the health profile schema."
        )
        return jsonify({
            "error": "Submit a valid health profile.",
            "details": detail,
            "invalid_fields": invalid_fields,
        }), 400

    now = datetime.now(timezone.utc)
    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401

        preferences = _preferences_collection()
        existing_document = preferences.find_one(
            {"user_id": user_id},
            {"health_profile": 1, "_id": 0},
        ) or {}
        existing_profile = existing_document.get("health_profile")
        if not isinstance(existing_profile, dict):
            existing_profile = {}
        merged_profile = {**existing_profile, **health_profile}
        for field in clear_fields:
            merged_profile.pop(field, None)
        preferences.update_one(
            {"user_id": user_id},
            {
                "$set": {
                    "health_profile": merged_profile,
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

    return jsonify({
        "health_profile": merged_profile,
        "profile_completion": get_personalization_profile_completion(merged_profile),
    })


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

        activity_preferences, schedule_error = _get_activity_schedule(
            _preferences_collection(),
            user_id,
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)
    if schedule_error:
        return jsonify({"error": schedule_error}), 409

    return jsonify({
        "activity_preferences": activity_preferences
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

        result = _preferences_collection().update_one(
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
        if result.matched_count == 0 and result.upserted_id is None:
            return _database_unavailable(
                RuntimeError("Activity preferences were not persisted.")
            )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify({"activity_preferences": activity_preferences})


@user_preferences_blueprint.post("/activity-preferences/schedule")
def create_activity_schedule_entry():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or set(payload) != {"activity"}:
        return jsonify({"error": "Submit one valid scheduled activity."}), 400
    now = datetime.now(timezone.utc)
    entry = _validated_schedule_entry(payload["activity"], now=now)
    if entry is None:
        return jsonify({"error": "Submit valid activity name, date, time, duration, and notes."}), 400

    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401
        preferences = _preferences_collection()
        schedule, schedule_error = _get_activity_schedule(
            preferences,
            user_id,
            initialize=True,
        )
        if schedule_error:
            return jsonify({"error": schedule_error}), 409
        if len(schedule["schedule"]) >= 21:
            return jsonify({"error": "Your schedule can contain no more than 21 activities."}), 400
        if any(
            _activity_schedule_has_conflicts([entry, existing])
            for existing in schedule["schedule"]
        ):
            return jsonify({"error": "This activity overlaps another saved activity."}), 409
        result = preferences.update_one(
            {
                "user_id": user_id,
                "activity_preferences.schedule": schedule["schedule"],
            },
            {
                "$push": {"activity_preferences.schedule": entry},
                "$set": {"updated_at": now},
            },
        )
        if result.matched_count == 0:
            return jsonify({"error": "Your schedule changed. Reload and try again."}), 409
        saved = preferences.find_one(
            {"user_id": user_id},
            {"_id": 0, "activity_preferences": 1},
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)
    return jsonify({
        "activity": entry,
        "activity_preferences": saved.get("activity_preferences"),
    }), 201


@user_preferences_blueprint.put("/activity-preferences/schedule/<entry_id>")
def update_activity_schedule_entry(entry_id):
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or set(payload) != {"activity"}:
        return jsonify({"error": "Submit one valid scheduled activity."}), 400
    now = datetime.now(timezone.utc)
    entry = _validated_schedule_entry(
        payload["activity"],
        entry_id=entry_id,
        now=now,
    )
    if entry is None:
        return jsonify({"error": "Submit valid activity name, date, time, duration, and notes."}), 400

    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401
        preferences = _preferences_collection()
        schedule, schedule_error = _get_activity_schedule(preferences, user_id)
        if schedule_error:
            return jsonify({"error": schedule_error}), 409
        if schedule is None:
            return jsonify({"error": "Scheduled activity was not found."}), 404
        current_schedule = schedule["schedule"]
        entry_index = next(
            (index for index, item in enumerate(current_schedule)
             if item.get("id") == entry_id),
            None,
        )
        if entry_index is None:
            return jsonify({"error": "Scheduled activity was not found."}), 404
        if any(
            _activity_schedule_has_conflicts([entry, existing])
            for index, existing in enumerate(current_schedule)
            if index != entry_index
        ):
            return jsonify({"error": "This activity overlaps another saved activity."}), 409
        result = preferences.update_one(
            {
                "user_id": user_id,
                "activity_preferences.schedule": current_schedule,
            },
            {
                "$set": {
                    f"activity_preferences.schedule.{entry_index}": entry,
                    "updated_at": now,
                },
            },
        )
        if result.matched_count == 0:
            return jsonify({"error": "Your schedule changed. Reload and try again."}), 409
        saved = preferences.find_one(
            {"user_id": user_id},
            {"_id": 0, "activity_preferences": 1},
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)
    return jsonify({
        "activity": entry,
        "activity_preferences": saved.get("activity_preferences"),
    })


@user_preferences_blueprint.delete("/activity-preferences/schedule/<entry_id>")
def delete_activity_schedule_entry(entry_id):
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401
    now = datetime.now(timezone.utc)
    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401
        preferences = _preferences_collection()
        schedule, schedule_error = _get_activity_schedule(preferences, user_id)
        if schedule_error:
            return jsonify({"error": schedule_error}), 409
        if schedule is None:
            return jsonify({"error": "Scheduled activity was not found."}), 404
        current_schedule = schedule["schedule"]
        if not any(item.get("id") == entry_id for item in current_schedule):
            return jsonify({"error": "Scheduled activity was not found."}), 404
        result = preferences.update_one(
            {
                "user_id": user_id,
                "activity_preferences.schedule": current_schedule,
            },
            {
                "$pull": {"activity_preferences.schedule": {"id": entry_id}},
                "$set": {"updated_at": now},
            },
        )
        if result.matched_count == 0:
            return jsonify({"error": "Your schedule changed. Reload and try again."}), 409
        saved = preferences.find_one(
            {"user_id": user_id},
            {"_id": 0, "activity_preferences": 1},
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)
    return jsonify({
        "deleted": True,
        "activity_preferences": saved.get("activity_preferences"),
    })


@user_preferences_blueprint.get("/pollution-alerts")
def get_pollution_alert_preferences():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401

    try:
        database = get_database()
        user = database["users"].find_one(
            {"_id": user_id},
            {"email": 1, "email_verified": 1},
        )
        if user is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401

        result = _read_pollution_alert_preferences(
            _preferences_collection(),
            user_id,
        )
        result.update(_notification_center_data(database, user_id))
        result["worker_status"] = _worker_status_data(database)
        email_verified = user.get("email_verified") is True
        result.update({
            "registered_email": user.get("email"),
            "email_verified": email_verified,
            "email_alert_status": (
                "disabled"
                if not result["email_alerts_enabled"]
                else "verification_required"
                if not email_verified
                else "location_required"
                if not result.get("email_alert_location")
                else "enabled"
            ),
        })
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify(result)


@user_preferences_blueprint.get("/pollution-alerts/notifications")
def get_pollution_alert_notifications():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401
    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401
        result = _notification_center_data(database, user_id)
        result["worker_status"] = _worker_status_data(database)
        result["email_delivery_configured"] = is_email_delivery_configured()
        preferences = _preferences_collection().find_one(
            {"user_id": user_id},
            {"_id": 0, "pollution_alert_email_status": 1},
        ) or {}
        result["email_delivery_status"] = _format_notification_status(
            preferences.get("pollution_alert_email_status")
        )
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)
    return jsonify(result)


@user_preferences_blueprint.put(
    "/pollution-alerts/notifications/<notification_id>/read"
)
def mark_pollution_notification_read(notification_id):
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401
    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401
        result = database["pollution_alert_notifications"].update_one(
            {
                "_id": notification_id,
                "user_id": user_id,
                "in_app_enabled": True,
            },
            {"$set": {"read_at": datetime.now(timezone.utc)}},
        )
        if result.matched_count == 0:
            return jsonify({"error": "Notification was not found."}), 404
        return jsonify(_notification_center_data(database, user_id))
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)


@user_preferences_blueprint.put("/pollution-alerts/notifications/read-all")
def mark_all_pollution_notifications_read():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401
    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401
        database["pollution_alert_notifications"].update_many(
            {
                "user_id": user_id,
                "in_app_enabled": True,
                "read_at": None,
            },
            {"$set": {"read_at": datetime.now(timezone.utc)}},
        )
        return jsonify(_notification_center_data(database, user_id))
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)


@user_preferences_blueprint.delete(
    "/pollution-alerts/notifications/<notification_id>"
)
def delete_pollution_notification(notification_id):
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401
    try:
        database = get_database()
        if database["users"].find_one({"_id": user_id}, {"_id": 1}) is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401
        result = database["pollution_alert_notifications"].delete_one({
            "_id": notification_id,
            "user_id": user_id,
        })
        if result.deleted_count == 0:
            return jsonify({"error": "Notification was not found."}), 404
        _preferences_collection().update_one(
            {"user_id": user_id},
            {"$pull": {"alert_history": {"id": notification_id}}},
        )
        return jsonify(_notification_center_data(database, user_id))
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)


@user_preferences_blueprint.post("/pollution-alerts/test-email")
def send_pollution_alert_test_email():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401
    now = datetime.now(timezone.utc)
    try:
        database = get_database()
        user = database["users"].find_one(
            {"_id": user_id},
            {"email": 1, "email_verified": 1},
        )
        if user is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401
        if (
            user.get("email_verified") is not True
            or not isinstance(user.get("email"), str)
            or not user["email"].strip()
        ):
            return jsonify({
                "error": "Verify your registered email before sending a test notification.",
            }), 409

        preferences = _preferences_collection()
        preferences.update_one(
            {"user_id": user_id},
            {"$setOnInsert": {
                "user_id": user_id,
                "created_at": now,
            }},
            upsert=True,
        )
        attempt_result = preferences.update_one(
            {
                "user_id": user_id,
                "$or": [
                    {"test_email_last_attempt_at": {"$exists": False}},
                    {
                        "test_email_last_attempt_at": {
                            "$lte": now - TEST_EMAIL_COOLDOWN,
                        }
                    },
                ],
            },
            {"$set": {
                    "test_email_last_attempt_at": now,
                    "pollution_alert_email_status": {
                        "status": "sending",
                        "updated_at": now,
                    },
            }},
        )
        if attempt_result.matched_count == 0:
            current = preferences.find_one(
                {"user_id": user_id},
                {"test_email_last_attempt_at": 1},
            ) or {}
            last_attempt = current.get("test_email_last_attempt_at")
            seconds_remaining = TEST_EMAIL_COOLDOWN.total_seconds()
            if isinstance(last_attempt, datetime):
                if last_attempt.tzinfo is None:
                    last_attempt = last_attempt.replace(tzinfo=timezone.utc)
                seconds_remaining -= (
                    now - last_attempt.astimezone(timezone.utc)
                ).total_seconds()
            return jsonify({
                "error": "Please wait before sending another test email.",
                "retry_after_seconds": max(1, int(seconds_remaining) + 1),
            }), 429
        link = _frontend_alert_url()
        safe_link = html.escape(link, quote=True)
        html_body = (
            "<h1>AIGuard notification test</h1>"
            "<p>This test confirms that Resend accepted an email "
            "notification request for your verified account.</p>"
            f'<p><a href="{safe_link}">Open AIGuard pollution alerts</a></p>'
        )
        text_body = (
            "AIGuard notification test\n"
            "This test confirms that Resend accepted an email notification "
            "request for your verified account.\n"
            f"Open AIGuard pollution alerts: {link}"
        )
        send_notification_email(
            user_id,
            "AIGuard pollution alert email test",
            html_body,
            text_body,
            idempotency_key=f"pollution-alert-test-{user_id}-{int(now.timestamp())}",
        )
        preferences.update_one(
            {"user_id": user_id},
            {"$set": {
                "pollution_alert_email_status": {
                    "status": "sent",
                    "updated_at": now,
                }
            }},
        )
    except EmailNotificationsDisabledError:
        return jsonify({
            "error": "Verify your registered email before sending a test notification.",
        }), 409
    except (EmailConfigurationError, EmailDeliveryError) as error:
        current_app.logger.warning(
            "Pollution alert test email failed (%s).",
            type(error).__name__,
        )
        try:
            _preferences_collection().update_one(
                {"user_id": user_id},
                {"$set": {
                    "pollution_alert_email_status": {
                        "status": "failed",
                        "updated_at": now,
                        "error_type": getattr(
                            error,
                            "failure_type",
                            type(error).__name__,
                        ),
                    }
                }},
            )
        except (PyMongoError, RuntimeError):
            current_app.logger.error(
                "Could not persist pollution alert test email status."
            )
        return jsonify({
            "error": "The email provider did not accept the test message. Try again later.",
        }), 502
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify({
        "accepted": True,
        "message": "The email provider accepted the test message.",
    })


@user_preferences_blueprint.put("/pollution-alerts/notification-settings")
def save_pollution_notification_settings():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401

    payload = request.get_json(silent=True)
    allowed_fields = {
        "alerts_enabled",
        "email_alerts_enabled",
        "email_alert_preferences",
        "location",
        "browser_alerts_enabled",
    }
    if (
        not isinstance(payload, dict)
        or not set(payload).issubset(allowed_fields)
        or not {"alerts_enabled", "email_alerts_enabled", "email_alert_preferences", "location"}.issubset(payload)
        or not isinstance(payload["alerts_enabled"], bool)
        or not isinstance(payload["email_alerts_enabled"], bool)
        or ("browser_alerts_enabled" in payload and not isinstance(payload["browser_alerts_enabled"], bool))
    ):
        return jsonify({"error": "Submit valid notification settings."}), 400

    settings = normalize_email_alert_preferences(
        payload["email_alert_preferences"]
    )
    location = (
        _validate_email_alert_location(payload["location"])
        if payload["location"] is not None
        else None
    )
    if (
        settings is None
        or (
            (payload["alerts_enabled"] or payload["email_alerts_enabled"] or payload.get("browser_alerts_enabled", False))
            and location is None
        )
    ):
        return jsonify({"error": "Submit valid thresholds and a monitoring location."}), 400

    now = datetime.now(timezone.utc)
    try:
        database = get_database()
        user = database["users"].find_one(
            {"_id": user_id},
            {"email": 1, "email_verified": 1},
        )
        if user is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401
        if (
            payload["email_alerts_enabled"]
            and user.get("email_verified") is not True
        ):
            return jsonify({
                "error": "Verify your registered email before enabling email notifications.",
            }), 409

        preferences = _preferences_collection()
        existing = preferences.find_one({"user_id": user_id}) or {}
        previous_settings = normalize_email_alert_preferences(
            existing.get("email_alert_preferences")
        ) or DEFAULT_EMAIL_ALERT_PREFERENCES
        previous_location = _validate_email_alert_location(
            existing.get("notification_location")
            or existing.get("email_alert_location")
        )
        monitoring_changed = (
            previous_settings != settings
            or previous_location != location
        )
        email_settings_changed = (
            monitoring_changed
            or existing.get("email_alerts_enabled")
            is not payload["email_alerts_enabled"]
        )
        update = {
            "$set": {
                "alerts_enabled": payload["alerts_enabled"],
                "email_alerts_enabled": payload["email_alerts_enabled"],
                "email_alert_preferences": settings,
                "notification_location": location,
                "browser_alerts_enabled": payload.get(
                    "browser_alerts_enabled",
                    existing.get("browser_alerts_enabled") is True,
                ),
                "updated_at": now,
            },
            "$setOnInsert": {
                "user_id": user_id,
                "created_at": now,
            },
        }
        if payload["email_alerts_enabled"]:
            update["$set"]["email_alert_location"] = location
        else:
            update["$unset"] = {"email_alert_location": ""}
        if email_settings_changed:
            update.setdefault("$unset", {})["email_alert_state"] = ""
        preferences.update_one(
            {"user_id": user_id},
            update,
            upsert=True,
        )
        if email_settings_changed:
            database["pollution_alert_email_events"].update_many(
                {"user_id": user_id, "status": "pending"},
                {"$set": {"status": "cancelled"}},
            )
            database["pollution_alert_email_events"].update_many(
                {
                    "user_id": user_id,
                    "status": "sent",
                    "condition_active": True,
                },
                {"$set": {"condition_active": False}},
            )
        if monitoring_changed:
            database["pollution_alert_notifications"].update_many(
                {"user_id": user_id, "condition_active": True},
                {"$set": {"condition_active": False}},
            )

        result = _read_pollution_alert_preferences(preferences, user_id)
        result.update(_notification_center_data(database, user_id))
        result["worker_status"] = _worker_status_data(database)
        email_verified = user.get("email_verified") is True
        result.update({
            "registered_email": user.get("email"),
            "email_verified": email_verified,
            "email_alert_status": (
                "disabled"
                if not result["email_alerts_enabled"]
                else "verification_required"
                if not email_verified
                else "enabled"
            ),
        })
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    return jsonify(result)


@user_preferences_blueprint.put("/pollution-alerts/email-settings")
def save_pollution_email_alert_settings():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401

    payload = request.get_json(silent=True)
    if (
        not isinstance(payload, dict)
        or set(payload) != {
            "enabled",
            "email_alert_preferences",
            "location",
        }
        or not isinstance(payload["enabled"], bool)
    ):
        return jsonify({"error": "Submit valid email alert settings."}), 400

    settings = normalize_email_alert_preferences(
        payload["email_alert_preferences"]
    )
    location = (
        _validate_email_alert_location(payload["location"])
        if payload["enabled"]
        else None
    )
    if settings is None or (payload["enabled"] and location is None):
        return jsonify({"error": "Submit valid email alert settings."}), 400

    now = datetime.now(timezone.utc)
    try:
        database = get_database()
        user = database["users"].find_one(
            {"_id": user_id},
            {"email": 1, "email_verified": 1},
        )
        if user is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401
        if payload["enabled"] and user.get("email_verified") is not True:
            return jsonify({
                "error": "Verify your registered email before enabling email notifications.",
            }), 409

        update = {
            "$set": {
                "email_alerts_enabled": payload["enabled"],
                "email_alert_preferences": settings,
                "updated_at": now,
            },
            "$setOnInsert": {
                "user_id": user_id,
                "created_at": now,
            },
        }
        if payload["enabled"]:
            update["$set"]["email_alert_location"] = location
        else:
            update["$unset"] = {"email_alert_location": ""}

        preferences = _preferences_collection()
        existing = preferences.find_one({"user_id": user_id}) or {}
        existing_settings = normalize_email_alert_preferences(
            existing.get("email_alert_preferences")
        ) or DEFAULT_EMAIL_ALERT_PREFERENCES
        existing_location = _validate_email_alert_location(
            existing.get("email_alert_location")
        )
        settings_changed = (
            existing.get("email_alerts_enabled") is not payload["enabled"]
            or existing_settings != settings
            or existing_location != location
        )
        if settings_changed:
            update.setdefault("$unset", {})["email_alert_state"] = ""
        preferences.update_one({"user_id": user_id}, update, upsert=True)
        if settings_changed:
            events = database["pollution_alert_email_events"]
            events.update_many(
                {"user_id": user_id, "status": "pending"},
                {"$set": {"status": "cancelled"}},
            )
            events.update_many(
                {
                    "user_id": user_id,
                    "status": "sent",
                    "condition_active": True,
                },
                {"$set": {"condition_active": False}},
            )
        result = _read_pollution_alert_preferences(preferences, user_id)
        user = database["users"].find_one(
            {"_id": user_id},
            {"email": 1, "email_verified": 1},
        ) or {}
    except (PyMongoError, RuntimeError) as error:
        return _database_unavailable(error)

    email_verified = user.get("email_verified") is True
    result.update({
        "registered_email": user.get("email"),
        "email_verified": email_verified,
        "email_alert_status": (
            "disabled"
            if not result["email_alerts_enabled"]
            else "verification_required"
            if not email_verified
            else "enabled"
        ),
    })
    return jsonify(result)


@user_preferences_blueprint.put("/pollution-alerts/aqi-report-email-settings")
def save_aqi_report_email_settings():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401

    payload = request.get_json(silent=True)
    if (
        not isinstance(payload, dict)
        or set(payload) != {"enabled"}
        or not isinstance(payload["enabled"], bool)
    ):
        return jsonify({"error": "Submit a valid AQI report email setting."}), 400

    try:
        database = get_database()
        user = database["users"].find_one(
            {"_id": user_id},
            {"email": 1, "email_verified": 1},
        )
        if user is None:
            session.clear()
            return jsonify({"error": "Please sign in to continue."}), 401
        if payload["enabled"] and user.get("email_verified") is not True:
            return jsonify({
                "error": "Verify your registered email before enabling AQI report emails.",
            }), 409

        now = datetime.now(timezone.utc)
        preferences = _preferences_collection()
        preferences.update_one(
            {"user_id": user_id},
            {
                "$set": {
                    "aqi_report_emails_enabled": payload["enabled"],
                    "updated_at": now,
                },
                "$setOnInsert": {
                    "user_id": user_id,
                    "created_at": now,
                },
            },
            upsert=True,
        )
        result = _read_pollution_alert_preferences(preferences, user_id)
        result.update({
            "registered_email": user.get("email"),
            "email_verified": user.get("email_verified") is True,
            "email_delivery_configured": is_email_delivery_configured(),
        })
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


@user_preferences_blueprint.put("/pollution-alerts/browser-enabled")
def set_pollution_browser_alerts_enabled():
    user_id = _current_user_id()
    if user_id is None:
        return jsonify({"error": "Please sign in to continue."}), 401

    payload = request.get_json(silent=True)
    if (
        not isinstance(payload, dict)
        or set(payload) != {"enabled"}
        or not isinstance(payload["enabled"], bool)
    ):
        return jsonify({"error": "Submit a valid browser notification setting."}), 400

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
                    "browser_alerts_enabled": payload["enabled"],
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

    return jsonify({
        "browser_alerts_enabled": payload["enabled"],
        "browser_alerts_enabled_configured": True,
    })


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
    if (
        not isinstance(payload, dict)
        or set(payload) - {"alert_ids", "location", "channel"}
        or "alert_ids" not in payload
    ):
        return jsonify({"error": "Submit valid alert identifiers."}), 400

    channel = payload.get("channel", "in_app")
    if channel not in {"in_app", "browser"}:
        return jsonify({"error": "Submit a supported notification channel."}), 400
    signature_field = (
        "alert_state.browser_notification_signature"
        if channel == "browser"
        else "alert_state.notification_signature"
    )

    alert_ids = _validate_alert_ids(payload["alert_ids"])
    if alert_ids is None:
        return jsonify({"error": "Submit valid alert identifiers."}), 400

    now = datetime.now(timezone.utc)
    signature = "|".join(alert_ids)
    location = payload.get("location")
    if location is not None:
        if not isinstance(location, dict) or set(location) - {
            "name", "admin1", "country", "latitude", "longitude",
        }:
            return jsonify({"error": "Submit a valid notification location."}), 400
        name = location.get("name")
        if not isinstance(name, str) or not name.strip() or len(name) > 120:
            return jsonify({"error": "Submit a valid notification location."}), 400
        try:
            latitude = float(location["latitude"])
            longitude = float(location["longitude"])
        except (KeyError, TypeError, ValueError):
            return jsonify({"error": "Submit a valid notification location."}), 400
        if (
            not math.isfinite(latitude)
            or not -90 <= latitude <= 90
            or not math.isfinite(longitude)
            or not -180 <= longitude <= 180
        ):
            return jsonify({"error": "Submit a valid notification location."}), 400
        location_signature = (
            f"{name.strip()}|{round(latitude, 2)}|{round(longitude, 2)}"
        )
        signature = f"{location_signature}|{signature}"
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
                        signature_field: "",
                        "updated_at": now,
                    }
                },
            )
            should_notify = False
        else:
            eligibility = (
                {"browser_alerts_enabled": True}
                if channel == "browser"
                else {"alerts_enabled": {"$ne": False}}
            )
            result = preferences.update_one(
                {
                    "user_id": user_id,
                    **eligibility,
                    signature_field: {"$ne": signature},
                },
                {
                    "$set": {
                        signature_field: signature,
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
        database["pollution_alert_notifications"].delete_many(
            {"user_id": user_id}
        )
        result = _read_pollution_alert_preferences(preferences, user_id)
        result.update(_notification_center_data(database, user_id))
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
        result.update(_notification_center_data(database, user_id))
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
