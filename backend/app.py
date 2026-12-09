
from flask import Flask, jsonify, request, session
from flask_cors import CORS
import pandas as pd
import numpy as np
import joblib
import requests
import os
import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
import uuid

from auth import auth_blueprint, is_current_session
from email_webhooks import email_webhooks_blueprint
from database.connection import check_database_connection, get_database
from user_preferences import (
    _validate_health_profile,
    get_authenticated_preference_document,
    user_preferences_blueprint,
)
from rag.answer import generate_answer
from exposure.calculator import calculate_exposure
from services.personalization_engine import (
    build_activity_guidance,
    build_air_quality_alerts,
    build_household_insights,
    build_household_source_intelligence,
    build_exposure_guidance,
    build_household_personal_guidance,
    build_question_personal_context,
    build_relevant_pollutants,
    get_activity_aqi_threshold as get_personalized_activity_threshold,
    get_profile_completion,
)
from services.pollutant_assessment import build_live_pollutant_assessments
from pymongo.errors import PyMongoError

app = Flask(__name__)


# =====================================
# CONFIGURATION
# =====================================

BASE_DIR = Path(__file__).resolve().parent

session_secret = os.environ.get("SECRET_KEY", "").strip()
if not session_secret:
    raise RuntimeError("SECRET_KEY must be configured in backend/.env.")

frontend_origin = os.environ.get("FRONTEND_ORIGIN", "").strip()
cookie_same_site = os.environ.get(
    "SESSION_COOKIE_SAMESITE",
    "None" if frontend_origin else "Lax",
).strip()
cookie_secure = os.environ.get(
    "AIGUARD_COOKIE_SECURE",
    "true"
    if os.environ.get("FLASK_ENV") == "production"
    or cookie_same_site.lower() == "none"
    else "false",
).lower() == "true"
if cookie_same_site.lower() not in {"lax", "strict", "none"}:
    raise RuntimeError("SESSION_COOKIE_SAMESITE must be Lax, Strict, or None.")
if cookie_same_site.lower() == "none" and not cookie_secure:
    raise RuntimeError("SameSite=None session cookies require Secure.")

app.secret_key = session_secret
app.config["PERMANENT_SESSION_LIFETIME"] = timedelta(days=14)
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = cookie_same_site
app.config["SESSION_COOKIE_SECURE"] = cookie_secure

if frontend_origin:
    CORS(
        app,
        resources={r"/api/*": {"origins": [frontend_origin]}},
        supports_credentials=True,
    )

app.register_blueprint(auth_blueprint)
app.register_blueprint(user_preferences_blueprint)
app.register_blueprint(email_webhooks_blueprint)


@app.before_request
def require_signed_in_user():
    if (
        request.path.startswith("/api/")
        and request.method != "OPTIONS"
        and request.path not in {"/api/health", "/api/database/health"}
        and request.path != "/api/webhooks/resend"
        and request.blueprint != "auth"
    ):
        if not session.get("user_id"):
            return jsonify({"error": "Please sign in to continue."}), 401
        try:
            if not is_current_session():
                return jsonify({"error": "Please sign in to continue."}), 401
        except (PyMongoError, RuntimeError) as error:
            app.logger.error(
                "Could not validate the current session (%s).",
                type(error).__name__,
            )
            return jsonify({
                "error": "The account service is temporarily unavailable.",
            }), 503


def load_personalization_preferences():
    try:
        preferences = get_authenticated_preference_document({
            "health_profile",
            "household_profile",
            "activity_preferences",
        })
    except (PyMongoError, RuntimeError) as error:
        app.logger.error(
            "Could not load personalization preferences (%s).",
            type(error).__name__,
        )
        return None, (jsonify({
            "error": "Personalized guidance is temporarily unavailable."
        }), 503)

    if preferences is None:
        return None, (jsonify({
            "error": "Please sign in to continue."
        }), 401)
    return preferences, None


def _assistant_conversations_collection():
    conversations = get_database()["assistant_conversations"]
    conversations.create_index(
        "user_id",
        unique=True,
        name="assistant_conversations_user_id_unique",
    )
    return conversations


def _serialize_assistant_messages(messages):
    serialized = []
    for message in messages:
        timestamp = message.get("timestamp")
        serialized.append({
            "id": f'{message.get("request_id", "")}-{message.get("role", "")}',
            "request_id": message.get("request_id"),
            "role": message.get("role"),
            "content": message.get("content", ""),
            "timestamp": timestamp.isoformat()
            if isinstance(timestamp, datetime)
            else timestamp,
            "personalization": message.get("personalization"),
        })
    return serialized


def _assistant_messages_for_request(messages, request_id):
    return [
        message for message in messages
        if message.get("request_id") == request_id
    ]

MODEL_PATH = BASE_DIR / "models" / "extra_trees_aqi_model.pkl"
HISTORY_PATH = BASE_DIR / "data" / "processed" / "bengaluru_openmeteo_cleaned.csv"

API_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"

LATITUDE = 12.9716
LONGITUDE = 77.5946
TIMEZONE = "Asia/Kolkata"
MAX_ACTIVITY_DURATION_MINUTES = 1440
MAX_CUSTOM_ACTIVITY_NAME_LENGTH = 80

POLLUTANTS = [
    "pm2_5",
    "pm10",
    "carbon_monoxide",
    "nitrogen_dioxide",
    "sulphur_dioxide",
    "ozone"
]

LAGS = [1, 3, 6, 12, 24]


def parse_location(source):
    has_latitude = "latitude" in source
    has_longitude = "longitude" in source
    location_source = "explicit" if has_latitude else "fallback"
    if has_latitude != has_longitude:
        return None, (jsonify({
            "error": "Latitude and longitude must be supplied together."
        }), 400)

    persisted_location = None
    if not has_latitude and session.get("user_id"):
        try:
            preferences = get_authenticated_preference_document({
                "air_quality_location",
                "health_profile",
            })
        except (PyMongoError, RuntimeError) as error:
            app.logger.error(
                "Could not load the saved AQI location (%s).",
                type(error).__name__,
            )
            return None, (jsonify({
                "error": "Your saved AQI location is temporarily unavailable."
            }), 503)
        if preferences is not None:
            persisted_location = preferences.get("air_quality_location")
            if persisted_location is not None:
                if (
                    not isinstance(persisted_location, dict)
                    or "latitude" not in persisted_location
                    or "longitude" not in persisted_location
                ):
                    return None, (jsonify({
                        "error": (
                            "Your saved AQI location is invalid. Choose a "
                            "location again from the location menu."
                        )
                    }), 503)
                source = persisted_location
                has_latitude = True
                has_longitude = True
                location_source = "saved"
            else:
                persisted_location = (
                    (preferences.get("health_profile") or {}).get("main_location")
                )
                if (
                    isinstance(persisted_location, dict)
                    and "latitude" in persisted_location
                    and "longitude" in persisted_location
                ):
                    source = persisted_location
                    has_latitude = True
                    has_longitude = True
                    location_source = "profile"

    if has_latitude:
        raw_latitude = source.get("latitude")
        raw_longitude = source.get("longitude")
        if isinstance(raw_latitude, bool) or isinstance(raw_longitude, bool):
            return None, (jsonify({
                "error": "Valid latitude and longitude are required."
            }), 400)
        try:
            latitude = float(raw_latitude)
            longitude = float(raw_longitude)
        except (TypeError, ValueError):
            return None, (jsonify({
                "error": "Valid latitude and longitude are required."
            }), 400)
        if (
            not np.isfinite(latitude)
            or not -90 <= latitude <= 90
        ):
            return None, (jsonify({"error": "Invalid latitude."}), 400)
        if (
            not np.isfinite(longitude)
            or not -180 <= longitude <= 180
        ):
            return None, (jsonify({"error": "Invalid longitude."}), 400)
        default_timezone = "auto"
    else:
        latitude = LATITUDE
        longitude = LONGITUDE
        default_timezone = TIMEZONE

    timezone = source.get("timezone", default_timezone) or default_timezone
    if not isinstance(timezone, str) or len(timezone) > 80:
        return None, (jsonify({"error": "Invalid timezone."}), 400)
    if timezone != "auto":
        try:
            pd.Timestamp.now(tz=timezone)
        except (TypeError, ValueError):
            return None, (jsonify({"error": "Invalid timezone."}), 400)

    city = source.get("city") or source.get("name") or "Bengaluru"
    admin1 = source.get("admin1") or ""
    country = source.get("country") or "India"
    if (
        not isinstance(city, str)
        or not city.strip()
        or len(city) > 120
        or not isinstance(admin1, str)
        or len(admin1) > 100
        or not isinstance(country, str)
        or len(country) > 80
    ):
        return None, (jsonify({"error": "Invalid location name."}), 400)

    return {
        "latitude": latitude,
        "longitude": longitude,
        "timezone": timezone,
        "city": city.strip(),
        "admin1": admin1.strip(),
        "country": country.strip(),
        "source": location_source,
    }, None


def has_location_coordinates(source):
    return "latitude" in source or "longitude" in source


# =====================================
# LOAD TRAINED MODEL
# =====================================

print("Loading Extra Trees model...")

model = joblib.load(MODEL_PATH)

FEATURES = list(model.feature_names_in_)

print("Model loaded successfully!")
print("Expected features:", len(FEATURES))
print("Individual trees:", len(model.estimators_))


# =====================================
# VALIDATE MODEL FEATURES
# =====================================

EXPECTED_FEATURES = POLLUTANTS.copy()

for col in POLLUTANTS:
    for lag in LAGS:
        EXPECTED_FEATURES.append(f"{col}_lag_{lag}")

EXPECTED_FEATURES += [
    "hour",
    "day_of_week",
    "month"
]

if len(FEATURES) != 39 or set(FEATURES) != set(EXPECTED_FEATURES):
    raise ValueError("Model features do not match training features.")


# =====================================
# LOAD HISTORICAL DATASET
# =====================================

print("Loading historical AQI dataset...")

history_data = pd.read_csv(HISTORY_PATH)

REQUIRED_COLUMNS = [
    "time",
    "pm2_5",
    "pm10",
    "carbon_monoxide",
    "nitrogen_dioxide",
    "sulphur_dioxide",
    "ozone",
    "us_aqi",
    "european_aqi"
]

if not set(REQUIRED_COLUMNS).issubset(history_data.columns):
    raise ValueError("Historical dataset is missing required columns.")

history_data["time"] = pd.to_datetime(
    history_data["time"],
    errors="coerce"
)

for col in REQUIRED_COLUMNS[1:]:
    history_data[col] = pd.to_numeric(
        history_data[col],
        errors="coerce"
    )

history_data = history_data.dropna(
    subset=["time", "us_aqi"]
)

history_data = (
    history_data.sort_values("time")
    .drop_duplicates(subset=["time"], keep="last")
    .reset_index(drop=True)
)

print("Historical dataset loaded successfully!")
print("Valid historical records:", len(history_data))


# =====================================
# FETCH LIVE DATA
# =====================================

def fetch_live_data(
    latitude=LATITUDE,
    longitude=LONGITUDE,
    timezone=TIMEZONE
):
    print("Fetching live Open-Meteo data...")

    params = {
        "latitude": latitude,
        "longitude": longitude,
        "hourly": ",".join(POLLUTANTS + ["us_aqi"]),
        "past_hours": 72,
        "forecast_hours": 1,
        "timezone": timezone
    }

    response = requests.get(
        API_URL,
        params=params,
        timeout=30
    )

    response.raise_for_status()

    result = response.json()

    if "hourly" not in result:
        raise ValueError("Hourly data not returned by Open-Meteo.")

    resolved_timezone = (
        result.get("timezone") or TIMEZONE
        if timezone == "auto"
        else timezone
    )
    data = pd.DataFrame(result["hourly"])

    data["time"] = pd.to_datetime(data["time"])

    if data["time"].dt.tz is not None:
        data["time"] = (
            data["time"]
            .dt.tz_convert(resolved_timezone)
            .dt.tz_localize(None)
        )

    now = (
        pd.Timestamp.now(tz=resolved_timezone)
        .tz_localize(None)
        .floor("h")
    )

    data = data[data["time"] <= now].copy()

    data = (
        data.sort_values("time")
        .drop_duplicates(subset=["time"], keep="last")
        .reset_index(drop=True)
    )

    for col in POLLUTANTS:
        data[col] = pd.to_numeric(
            data[col],
            errors="coerce"
        )

    data["us_aqi"] = pd.to_numeric(
        data["us_aqi"],
        errors="coerce"
    )

    recent = data.tail(48).copy()

    if len(recent) < 48:
        raise ValueError(
            f"Only {len(recent)} observations received. Need 48."
        )

    gaps = (
        recent["time"]
        .diff()
        .dropna()
        .ne(pd.Timedelta(hours=1))
        .sum()
    )

    if gaps > 0:
        raise ValueError(
            "Live data contains non-hourly timestamp gaps."
        )

    if recent[POLLUTANTS].isnull().any().any():
        missing = recent[POLLUTANTS].isnull().sum()

        raise ValueError(
            f"Missing pollutant measurements: {missing.to_dict()}"
        )

    print("Live data fetched successfully!")
    print("Observations:", len(recent))
    print("Latest timestamp:", recent["time"].iloc[-1])

    recent.attrs["timezone"] = resolved_timezone
    recent.attrs["model_grid_latitude"] = result.get("latitude")
    recent.attrs["model_grid_longitude"] = result.get("longitude")
    return recent


def fetch_historical_location_data(latitude, longitude, timezone):
    params = {
        "latitude": latitude,
        "longitude": longitude,
        "hourly": ",".join(POLLUTANTS + ["us_aqi", "european_aqi"]),
        "past_days": 92,
        "forecast_days": 0,
        "timezone": timezone,
    }
    response = requests.get(API_URL, params=params, timeout=30)
    response.raise_for_status()
    result = response.json()
    if "hourly" not in result:
        raise ValueError("Hourly historical data not returned by Open-Meteo.")

    data = pd.DataFrame(result["hourly"])
    data["time"] = pd.to_datetime(data["time"])
    for column in POLLUTANTS + ["us_aqi", "european_aqi"]:
        if column not in data:
            data[column] = np.nan
        data[column] = pd.to_numeric(data[column], errors="coerce")
    return data.dropna(subset=["time", "us_aqi"]).reset_index(drop=True)


def live_data_status(recent):
    timezone = recent.attrs.get("timezone", TIMEZONE)
    if timezone == "auto":
        timezone = TIMEZONE
    latest = pd.Timestamp(recent["time"].iloc[-1])
    now = pd.Timestamp.now(tz=timezone)
    if latest.tzinfo is None:
        now = now.tz_localize(None)
    return (
        "stale"
        if now - latest > pd.Timedelta(hours=3)
        else "current"
    )


# =====================================
# FEATURE ENGINEERING
# =====================================

def create_features(recent):

    features = recent[POLLUTANTS].copy()

    for col in POLLUTANTS:
        for lag in LAGS:
            features[f"{col}_lag_{lag}"] = (
                recent[col].shift(lag)
            )

    future_time = (
        recent["time"] + pd.Timedelta(hours=24)
    )

    features["hour"] = future_time.dt.hour
    features["day_of_week"] = future_time.dt.day_of_week
    features["month"] = future_time.dt.month

    X = features.iloc[-24:].copy()

    forecast_times = future_time.iloc[-24:]

    X = X[FEATURES]

    if X.isnull().any().any():
        raise ValueError(
            "Generated features contain missing values."
        )

    return X, forecast_times


# =====================================
# AQI CLASSIFICATION
# =====================================

def get_aqi_category(aqi):

    if aqi <= 50:
        return {
            "category": "Good",
            "health_message": "Air quality is satisfactory.",
            "recommendation": "Enjoy normal outdoor activities."
        }

    elif aqi <= 100:
        return {
            "category": "Moderate",
            "health_message": "Air quality is acceptable.",
            "recommendation": "Unusually sensitive people should consider reducing prolonged outdoor exertion."
        }

    elif aqi <= 150:
        return {
            "category": "Unhealthy for Sensitive Groups",
            "health_message": "Sensitive groups may experience health effects.",
            "recommendation": "Children, older adults and people with heart or lung conditions should reduce prolonged outdoor exertion."
        }

    elif aqi <= 200:
        return {
            "category": "Unhealthy",
            "health_message": "Everyone may begin to experience health effects.",
            "recommendation": "Reduce prolonged outdoor exertion."
        }

    elif aqi <= 300:
        return {
            "category": "Very Unhealthy",
            "health_message": "Health alert: risk of health effects is increased.",
            "recommendation": "Avoid prolonged outdoor exertion and consider staying indoors."
        }

    else:
        return {
            "category": "Hazardous",
            "health_message": "Health warning: everyone may experience serious health effects.",
            "recommendation": "Avoid outdoor activity and follow local public-health guidance."
        }


# =====================================
# ACTIVITY-BASED RECOMMENDATIONS
# =====================================

def get_activity_aqi_threshold(
    activity,
    age_group,
    respiratory_sensitivity,
    activity_level,
    duration_minutes,
    health_profile=None,
):
    thresholds = {
        "walking": 100,
        "running": 75,
        "cycling": 75,
        "outdoor_work": 75,
        "indoor": 150,
    }
    threshold = thresholds[activity]

    if age_group in ["under_18", "above_60"]:
        threshold -= 10

    threshold -= {
        "unknown": 0,
        "none": 0,
        "asthma": 20,
        "allergies": 10,
    }[respiratory_sensitivity]
    threshold -= {
        "low": 5,
        "moderate": 0,
        "high": 10,
    }[activity_level]

    if duration_minutes > 60:
        threshold -= min(20, ((duration_minutes - 60) // 60 + 1) * 5)

    profile = health_profile or {}
    conditions = profile.get("health_conditions", {})
    respiratory = conditions.get("respiratory", [])
    cardiovascular = conditions.get("cardiovascular", [])
    skin = conditions.get("skin", [])
    sensitivities = profile.get("sensitivities", [])
    symptoms = profile.get("symptoms", [])
    if activity != "indoor":
        if any(value in respiratory for value in ("asthma", "copd", "chronic_bronchitis")):
            threshold -= 10
        elif any(value in cardiovascular for value in ("heart_disease", "high_blood_pressure")):
            threshold -= 10
        elif any(value in respiratory for value in ("allergic_rhinitis", "sinusitis")):
            threshold -= 5
        if any(value in sensitivities for value in ("dust", "pollen", "smoke")):
            threshold -= 5
        if any(value in symptoms for value in ("wheezing", "breathlessness")):
            threshold -= 5

    if float(profile.get("outdoor_exposure_minutes") or 0) >= 120:
        threshold -= 5
    if profile.get("occupation") == "outdoor":
        threshold -= 5
    if activity != "indoor" and profile.get("commute_type") in {"walking", "cycling"}:
        threshold -= 3

    return max(0, threshold)


def get_activity_recommendation(
    aqi,
    activity,
    age_group,
    respiratory_sensitivity,
    activity_level,
    duration_minutes,
    health_profile=None,
):

    recommendations = []

    if aqi <= 50:
        alert = "Air quality is good."

        recommendations = [
            "Air quality is suitable for normal outdoor activities.",
            "Enjoy your planned outdoor activity.",
            "Continue monitoring air quality."
        ]

    elif aqi <= 100:
        alert = "Air quality is moderate."

        recommendations = [
            "Most people can continue normal outdoor activities.",
            "Unusually sensitive individuals should consider reducing prolonged outdoor exertion.",
            "Monitor air quality if spending extended time outdoors."
        ]

    elif aqi <= 150:
        alert = "Air quality is unhealthy for sensitive groups."

        recommendations = [
            "Children, older adults and people with heart or lung conditions should reduce prolonged outdoor exertion.",
            "Consider taking breaks during outdoor activities.",
            "Sensitive individuals should consider moving activities indoors."
        ]

    elif aqi <= 200:
        alert = "Air quality is unhealthy."

        recommendations = [
            "Reduce prolonged or intense outdoor exertion.",
            "Consider indoor alternatives for exercise.",
            "Sensitive individuals should avoid outdoor exertion."
        ]

    elif aqi <= 300:
        alert = "Air quality is very unhealthy."

        recommendations = [
            "Avoid prolonged outdoor activities.",
            "Prefer indoor exercise instead of outdoor exercise.",
            "Follow local public-health guidance."
        ]

    else:
        alert = "Air quality is hazardous."

        recommendations = [
            "Avoid outdoor physical activity.",
            "Remain indoors where possible and reduce outdoor exposure.",
            "Follow official public-health alerts and guidance."
        ]

    activity_suggestions = {
        "walking": (
            "Walking is generally lower-intensity than running; choose a "
            "comfortable pace and consider an indoor route if conditions worsen."
        ),
        "running": (
            "Running increases breathing rate; reduce pace or move the session "
            "indoors when air quality is elevated."
        ),
        "cycling": (
            "Cycling can involve sustained exertion and roadside exposure; "
            "consider an indoor alternative or a less polluted route."
        ),
        "outdoor_work": (
            "Outdoor work may involve prolonged exposure; follow workplace "
            "air-quality safety guidance and use available cleaner-air breaks."
        ),
        "indoor": (
            "Indoor activity can reduce outdoor exposure, but indoor air "
            "quality may differ; continue monitoring local conditions."
        ),
    }

    threshold = get_activity_aqi_threshold(
        activity,
        age_group,
        respiratory_sensitivity,
        activity_level,
        duration_minutes,
        health_profile,
    )
    activity_suggestion = activity_suggestions[activity]
    if aqi > threshold:
        activity_suggestion += (
            f" The current AQI exceeds the conservative planning threshold "
            f"of {threshold} for your selected profile; consider shortening, "
            "reducing the intensity of, or moving this activity indoors."
        )
    else:
        activity_suggestion += (
            f" The current AQI is within the conservative planning threshold "
            f"of {threshold} for your selected profile, but AQI alone cannot "
            "establish that an activity is completely safe."
        )

    activity_labels = {
        "walking": "walking",
        "running": "running",
        "cycling": "cycling",
        "outdoor_work": "outdoor work",
        "indoor": "indoor activity",
    }
    recommendations.append(
        f"This guidance is for {duration_minutes} minutes of "
        f"{activity_labels[activity]}."
    )

    if age_group == "under_18":
        recommendations.append(
            "Children and teenagers may be more affected by air pollution; "
            "reduce outdoor exertion when air quality is elevated."
        )
    elif age_group == "above_60":
        recommendations.append(
            "Older adults may be more affected by air pollution; consider "
            "shorter or indoor activity when air quality is elevated."
        )

    health_profile = health_profile or {}
    condition_groups = health_profile.get("health_conditions", {})
    respiratory_conditions = condition_groups.get("respiratory", [])
    cardiovascular_conditions = condition_groups.get("cardiovascular", [])
    sensitivities = health_profile.get("sensitivities", [])
    symptoms = health_profile.get("symptoms", [])
    skin_conditions = condition_groups.get("skin", [])

    if respiratory_sensitivity == "asthma":
        recommendations.append(
            "Because you reported asthma, use extra caution during elevated "
            "pollution and follow your clinician's existing action plan."
        )
    elif any(
        condition in respiratory_conditions
        for condition in ("asthma", "copd", "chronic_bronchitis")
    ):
        recommendations.append(
            "Because you reported a respiratory condition, use extra caution during elevated "
            "pollution and follow your clinician's existing action plan."
        )
    elif respiratory_sensitivity == "allergies" or any(
        condition in respiratory_conditions
        for condition in ("allergic_rhinitis", "sinusitis")
    ):
        recommendations.append(
            "Because you reported allergies, consider symptoms and local "
            "conditions when deciding whether to continue outdoors."
        )

    if any(
        condition in cardiovascular_conditions
        for condition in ("heart_disease", "high_blood_pressure")
    ):
        recommendations.append(
            "You reported a cardiovascular condition; consider a lower-intensity "
            "or indoor option when air quality is elevated and follow your "
            "healthcare professional's existing advice."
        )

    if any(item in sensitivities for item in ("dust", "pollen", "smoke")):
        reported = [
            label
            for value, label in (
                ("dust", "dust"),
                ("pollen", "pollen"),
                ("smoke", "smoke"),
            )
            if value in sensitivities
        ]
        recommendations.append(
            f"You noted sensitivity to {', '.join(reported)}; check relevant "
            "local conditions and consider a less exposed route."
        )

    if any(item in skin_conditions for item in ("sensitive_skin", "eczema", "rosacea")):
        recommendations.append(
            "You noted skin sensitivity; avoid direct contact with dusty or smoky "
            "environments where practical and follow your existing care advice."
        )

    if symptoms:
        recommendations.append(
            "You have recorded symptoms in your profile. Consider noting when "
            "they occur alongside air conditions; this cannot establish what caused them."
        )

    if health_profile.get("occupation") == "outdoor":
        recommendations.append(
            "Your profile indicates regular outdoor work; where practical, plan "
            "cleaner-air breaks and follow workplace safety guidance."
        )
    if (
        health_profile.get("commute_type") in {"walking", "cycling"}
        and int(health_profile.get("commute_minutes") or 0) >= 30
    ):
        recommendations.append(
            "Your reported active commute may add time near traffic; consider "
            "a quieter route or cleaner-air timing when available."
        )

    if activity_level == "low":
        recommendations.append(
            "Your activity level is set to low; keep the effort comfortable "
            "and build intensity gradually."
        )
    elif activity_level == "high":
        recommendations.append(
            "Higher exertion can increase breathing rate and exposure; reduce "
            "intensity when AQI rises."
        )

    if duration_minutes > 60 and aqi > 50:
        recommendations.append(
            "A session longer than one hour can increase time outdoors; "
            "consider shortening it or taking breaks in cleaner air."
        )

    return {
        "alert": alert,
        "activity_suggestion": activity_suggestion,
        "recommendations": recommendations,
        "recommended_aqi_threshold": threshold,
    }


# =====================================
# HOME
# =====================================

@app.route("/")
def home():

    return jsonify({
        "message": "AIGuard AI AQI Prediction API",
        "status": "running"
    })


# =====================================
# HEALTH CHECK
# =====================================

@app.route("/api/health")
def health():

    return jsonify({
        "status": "healthy",
        "model": "Extra Trees",
        "features": len(FEATURES)
    })


@app.route("/api/database/health")
def database_health():
    try:
        check_database_connection()
    except (PyMongoError, RuntimeError, ValueError) as error:
        app.logger.warning(
            "MongoDB health check failed (%s).",
            type(error).__name__,
        )
        return jsonify({
            "status": "unavailable",
            "database": "disconnected",
        }), 503

    return jsonify({
        "status": "healthy",
        "database": "connected",
    })


# =====================================
# CITY SEARCH API
# =====================================


@app.route("/api/search-city")
def search_city():
    try:
        city_name = request.args.get("name", "").strip()

        if not city_name:
            return jsonify({
                "error": "Please provide a city name."
            }), 400

        if len(city_name) > 100:
            return jsonify({
                "error": "City name is too long."
            }), 400

        has_latitude = "latitude" in request.args
        has_longitude = "longitude" in request.args

        if has_latitude != has_longitude:
            return jsonify({
                "error": "Provide both search latitude and longitude.",
            }), 400

        search_latitude = request.args.get("latitude", type=float)
        search_longitude = request.args.get("longitude", type=float)

        if has_latitude and (
            search_latitude is None
            or not np.isfinite(search_latitude)
            or not -90 <= search_latitude <= 90
            or search_longitude is None
            or not np.isfinite(search_longitude)
            or not -180 <= search_longitude <= 180
        ):
            return jsonify({
                "error": "Invalid search coordinates.",
            }), 400

        search_params = {
            "q": city_name,
            "limit": 10,
            "lang": "en"
        }

        if has_latitude:
            search_params.update({
                "lat": search_latitude,
                "lon": search_longitude,
                "zoom": 10,
            })

        # PRIMARY PROVIDER: PHOTON
        try:
            response = requests.get(
                "https://photon.komoot.io/api/",
                params=search_params,
                headers={
                    "User-Agent": (
                        "AIGuardAI/1.0 "
                        "(https://github.com/Shivanishet/air-quality)"
                    ),
                    "Accept": "application/geo+json, application/json",
                },
                timeout=15,
            )

            response.raise_for_status()
            data = response.json()

        # FALLBACK: NOMINATIM
        except (
            requests.exceptions.Timeout,
            requests.exceptions.ConnectionError,
        ) as photon_error:

            app.logger.warning(
                "Photon unavailable; trying Nominatim fallback. Error=%s",
                type(photon_error).__name__,
            )

            try:
                fallback = requests.get(
                    "https://nominatim.openstreetmap.org/search",
                    params={
                        "q": city_name,
                        "format": "jsonv2",
                        "addressdetails": 1,
                        "limit": 10,
                    },
                    headers={
                        "User-Agent": (
                            "AIGuardAI/1.0 "
                            "(https://github.com/Shivanishet/air-quality)"
                        ),
                    },
                    timeout=20,
                )

                fallback.raise_for_status()
                nominatim_results = fallback.json()

                if not isinstance(nominatim_results, list):
                    raise ValueError(
                        "Invalid Nominatim response."
                    )

                features = []

                for item in nominatim_results:
                    if not isinstance(item, dict):
                        continue

                    address = item.get("address") or {}

                    if not isinstance(address, dict):
                        address = {}

                    try:
                        latitude = float(item["lat"])
                        longitude = float(item["lon"])
                    except (
                        KeyError,
                        TypeError,
                        ValueError,
                        OverflowError,
                    ):
                        continue

                    if (
                        not np.isfinite(latitude)
                        or not np.isfinite(longitude)
                        or not -90 <= latitude <= 90
                        or not -180 <= longitude <= 180
                    ):
                        continue

                    features.append({
                        "properties": {
                            "name": (
                                item.get("name")
                                or address.get("road")
                                or city_name
                            ),
                            "locality": (
                                address.get("neighbourhood")
                                or address.get("suburb")
                                or address.get("quarter")
                                or ""
                            ),
                            "district": (
                                address.get("state_district")
                                or address.get("county")
                                or address.get("city_district")
                                or ""
                            ),
                            "city": (
                                address.get("city")
                                or address.get("town")
                                or address.get("village")
                                or address.get("municipality")
                                or ""
                            ),
                            "country": address.get("country") or "",
                            "state": address.get("state") or "",
                            "type": (
                                item.get("type")
                                or item.get("category")
                                or ""
                            ),
                        },
                        "geometry": {
                            "coordinates": [
                                longitude,
                                latitude
                            ],
                        },
                    })

                data = {
                    "features": features
                }

                app.logger.info(
                    "Nominatim fallback returned %s results.",
                    len(features),
                )

            except (
                requests.exceptions.RequestException,
                ValueError,
            ):
                app.logger.warning(
                    "Nominatim fallback also failed for location search."
                )
                raise photon_error

        # VALIDATE PROVIDER RESPONSE
        if (
            not isinstance(data, dict)
            or not isinstance(data.get("features"), list)
        ):
            app.logger.error(
                "Location search provider returned an invalid response shape."
            )
            return jsonify({
                "error": "Location search service returned an invalid response.",
                "details": (
                    "The geocoding provider did not return "
                    "a valid feature collection."
                ),
            }), 502

        # NORMALIZE RESULTS
        cities = []
        seen = set()

        for feature in data["features"]:
            if not isinstance(feature, dict):
                continue

            properties = feature.get("properties")
            geometry = feature.get("geometry")

            if (
                not isinstance(properties, dict)
                or not isinstance(geometry, dict)
            ):
                continue

            coordinates = geometry.get("coordinates")

            if not isinstance(coordinates, (list, tuple)):
                continue

            if len(coordinates) < 2:
                continue

            place_name = (
                properties.get("name")
                or properties.get("street")
                or properties.get("locality")
            )

            try:
                latitude = float(coordinates[1])
                longitude = float(coordinates[0])
            except (
                TypeError,
                ValueError,
                OverflowError,
            ):
                continue

            if (
                not isinstance(place_name, str)
                or not place_name.strip()
                or not np.isfinite(latitude)
                or not np.isfinite(longitude)
                or not -90 <= latitude <= 90
                or not -180 <= longitude <= 180
            ):
                continue

            key = (
                place_name.casefold(),
                round(latitude, 6),
                round(longitude, 6),
            )

            if key in seen:
                continue

            seen.add(key)

            cities.append({
                "name": place_name.strip(),
                "locality": (
                    properties.get("locality")
                    or properties.get("suburb")
                    or properties.get("neighbourhood")
                    or ""
                ),
                "district": (
                    properties.get("district")
                    or properties.get("county")
                    or ""
                ),
                "city": properties.get("city") or "",
                "country": properties.get("country") or "",
                "admin1": properties.get("state") or "",
                "latitude": round(latitude, 6),
                "longitude": round(longitude, 6),
                "timezone": "auto",
                "type": (
                    properties.get("type")
                    or properties.get("osm_value")
                    or ""
                ),
            })

        return jsonify({
            "query": city_name,
            "total_results": len(cities),
            "cities": cities
        }), 200

    except requests.exceptions.RequestException as error:
        status_code = getattr(
            getattr(error, "response", None),
            "status_code",
            None,
        )

        if isinstance(error, requests.exceptions.Timeout):
            detail = "Photon geocoder request timed out."
        elif status_code is not None:
            detail = f"Photon geocoder returned HTTP {status_code}."
        else:
            detail = "Could not connect to the Photon geocoder."

        app.logger.warning(
            "Photon location search failed (status=%s, error=%s).",
            status_code,
            type(error).__name__,
        )

        return jsonify({
            "error": "Location search service unavailable.",
            "details": detail,
        }), 502


        cities = []
        seen = set()
        for feature in data["features"]:
            if not isinstance(feature, dict):
                continue
            properties = feature.get("properties")
            geometry = feature.get("geometry")
            if not isinstance(properties, dict) or not isinstance(geometry, dict):
                continue
            coordinates = geometry.get("coordinates")
            if not isinstance(coordinates, (list, tuple)):
                continue
            if len(coordinates) < 2:
                continue
            place_name = (
                properties.get("name")
                or properties.get("street")
                or properties.get("locality")
            )
            try:
                latitude, longitude = float(coordinates[1]), float(coordinates[0])
            except (TypeError, ValueError, OverflowError):
                continue
            if (
                not isinstance(place_name, str)
                or not place_name.strip()
                or not np.isfinite(latitude)
                or not np.isfinite(longitude)
                or not -90 <= latitude <= 90
                or not -180 <= longitude <= 180
            ):
                continue
            key = (place_name.casefold(), round(latitude, 6), round(longitude, 6))
            if key in seen:
                continue
            seen.add(key)
            cities.append({
                "name": place_name.strip(),
                "locality": (
                    properties.get("locality")
                    or properties.get("suburb")
                    or properties.get("neighbourhood")
                    or ""
                ),
                "district": properties.get("district") or properties.get("county") or "",
                "city": properties.get("city") or "",
                "country": properties.get("country") or "",
                "admin1": properties.get("state") or "",
                "latitude": round(float(latitude), 6),
                "longitude": round(float(longitude), 6),
                "timezone": "auto",
                "type": properties.get("type") or properties.get("osm_value") or "",
            })
        return jsonify({
            "query": city_name,
            "total_results": len(cities),
            "cities": cities
        })
    except requests.exceptions.RequestException as error:
        status_code = getattr(getattr(error, "response", None), "status_code", None)
        if isinstance(error, requests.exceptions.Timeout):
            detail = "Photon geocoder request timed out."
        elif status_code is not None:
            detail = f"Photon geocoder returned HTTP {status_code}."
        else:
            detail = "Could not connect to the Photon geocoder."
        app.logger.warning(
            "Photon location search failed (status=%s, error=%s).",
            status_code,
            type(error).__name__,
        )
        return jsonify({
            "error": "Location search service unavailable.",
            "details": detail,
        }), 502


@app.route("/api/reverse-geocode")
def reverse_geocode():
    latitude = request.args.get("latitude", type=float)
    longitude = request.args.get("longitude", type=float)
    if latitude is None or not np.isfinite(latitude) or not -90 <= latitude <= 90:
        return jsonify({"error": "Invalid latitude."}), 400
    if longitude is None or not np.isfinite(longitude) or not -180 <= longitude <= 180:
        return jsonify({"error": "Invalid longitude."}), 400

    try:
        response = requests.get(
            "https://nominatim.openstreetmap.org/reverse",
            params={
                "lat": round(latitude, 2),
                "lon": round(longitude, 2),
                "format": "jsonv2",
                "zoom": 10,
                "addressdetails": 1,
            },
            headers={"User-Agent": "AIGuardAI/1.0 air-quality-location"},
            timeout=15,
        )
        response.raise_for_status()
        address = response.json().get("address", {})
        locality = next(
            (
                address[key]
                for key in (
                    "city",
                    "town",
                    "village",
                    "municipality",
                    "suburb",
                    "city_district",
                    "county",
                )
                if address.get(key)
            ),
            None,
        )
        if not locality:
            return jsonify({
                "error": "No locality could be identified for this area. Search for a nearby city instead."
            }), 404

        return jsonify({
            "location": {
                "name": locality,
                "admin1": address.get("state", ""),
                "country": address.get("country", ""),
                "latitude": round(latitude, 6),
                "longitude": round(longitude, 6),
                "timezone": "auto",
                "source": "device",
            },
            "data_source": "OpenStreetMap Nominatim",
        })
    except requests.exceptions.RequestException as error:
        return jsonify({
            "error": "Reverse-geocoding service unavailable.",
            "details": str(error),
        }), 502


@app.route("/api/location-conditions")
def location_conditions():
    latitude = request.args.get("latitude", type=float)
    longitude = request.args.get("longitude", type=float)

    if latitude is None or not np.isfinite(latitude) or not -90 <= latitude <= 90:
        return jsonify({"error": "Invalid latitude."}), 400

    if longitude is None or not np.isfinite(longitude) or not -180 <= longitude <= 180:
        return jsonify({"error": "Invalid longitude."}), 400

    try:
        response = requests.get(
            "https://api.open-meteo.com/v1/forecast",
            params={
                "latitude": latitude,
                "longitude": longitude,
                "current": (
                    "temperature_2m,relative_humidity_2m,is_day,"
                    "precipitation,weather_code,wind_speed_10m"
                ),
                "timezone": "auto",
            },
            timeout=15,
        )
        response.raise_for_status()
        return jsonify(response.json())
    except requests.exceptions.RequestException as e:
        return jsonify({
            "error": "Weather service unavailable.",
            "details": str(e),
        }), 502


def _route_road_names(route):
    names = []
    legs = route.get("legs")
    if not isinstance(legs, list):
        return names
    for leg in legs:
        if not isinstance(leg, dict):
            continue
        steps = leg.get("steps")
        if not isinstance(steps, list):
            continue
        for step in steps:
            if not isinstance(step, dict):
                continue
            name = step.get("name")
            if isinstance(name, str) and name.strip() and name.strip() not in names:
                names.append(name.strip())
    return names


def _is_valid_route_geometry(geometry):
    return (
        isinstance(geometry, list)
        and len(geometry) > 1
        and all(
            isinstance(point, (list, tuple))
            and len(point) >= 2
            and isinstance(point[0], (int, float))
            and np.isfinite(point[0])
            and -180 <= point[0] <= 180
            and isinstance(point[1], (int, float))
            and np.isfinite(point[1])
            and -90 <= point[1] <= 90
            for point in geometry
        )
    )


def _normalize_osrm_routes(routes):
    if not isinstance(routes, list):
        return []
    normalized_routes = []
    for route in routes[:3]:
        if not isinstance(route, dict):
            continue
        route_geometry = route.get("geometry")
        geometry = (
            route_geometry.get("coordinates")
            if isinstance(route_geometry, dict)
            else None
        )
        try:
            distance_meters = float(route.get("distance"))
            duration_seconds = float(route.get("duration"))
        except (TypeError, ValueError):
            continue
        if (
            not _is_valid_route_geometry(geometry)
            or not np.isfinite(distance_meters)
            or distance_meters <= 0
            or not np.isfinite(duration_seconds)
            or duration_seconds <= 0
        ):
            continue
        normalized_routes.append({
            "route_index": len(normalized_routes),
            "distance_meters": distance_meters,
            "duration_seconds": duration_seconds,
            "geometry": geometry,
            "road_names": _route_road_names(route),
        })
    return normalized_routes


@app.route("/api/route")
def location_route():
    coordinate_names = (
        "origin_latitude",
        "origin_longitude",
        "destination_latitude",
        "destination_longitude",
    )
    coordinates = {
        name: request.args.get(name, type=float)
        for name in coordinate_names
    }

    if any(value is None or not np.isfinite(value) for value in coordinates.values()):
        return jsonify({"error": "Valid origin and destination coordinates are required."}), 400

    if not -90 <= coordinates["origin_latitude"] <= 90:
        return jsonify({"error": "Invalid origin latitude."}), 400
    if not -180 <= coordinates["origin_longitude"] <= 180:
        return jsonify({"error": "Invalid origin longitude."}), 400
    if not -90 <= coordinates["destination_latitude"] <= 90:
        return jsonify({"error": "Invalid destination latitude."}), 400
    if not -180 <= coordinates["destination_longitude"] <= 180:
        return jsonify({"error": "Invalid destination longitude."}), 400

    try:
        response = requests.get(
            "https://router.project-osrm.org/route/v1/driving/"
            f"{coordinates['origin_longitude']},{coordinates['origin_latitude']};"
            f"{coordinates['destination_longitude']},{coordinates['destination_latitude']}",
            params={
                "overview": "full",
                "geometries": "geojson",
                "steps": "true",
                "alternatives": "true",
            },
            timeout=20,
        )
        response.raise_for_status()
        data = response.json()
        routes = data.get("routes", []) if isinstance(data, dict) else []
        if not isinstance(data, dict) or data.get("code") != "Ok" or not routes:
            return jsonify({"error": "No driving route was found."}), 404

        normalized_routes = _normalize_osrm_routes(routes)
        if not normalized_routes:
            return jsonify({
                "error": "Routing provider returned no valid road geometry."
            }), 502

        route = normalized_routes[0]
        return jsonify({
            **route,
            "routes": normalized_routes,
            "data_source": "OpenStreetMap via OSRM",
            "duration_basis": "OSRM duration estimate; live traffic is not included.",
        })
    except requests.exceptions.RequestException as e:
        return jsonify({
            "error": "Route service unavailable.",
            "details": str(e),
        }), 502


@app.route("/api/commute/recommendation", methods=["POST"])
def smart_commute_recommendation():
    data = request.get_json(silent=True) or {}
    origin = data.get("origin")
    destination = data.get("destination")
    if not isinstance(origin, dict) or not isinstance(destination, dict):
        return jsonify({
            "error": "Valid origin and destination locations are required."
        }), 400

    try:
        origin_latitude = float(origin["latitude"])
        origin_longitude = float(origin["longitude"])
        destination_latitude = float(destination["latitude"])
        destination_longitude = float(destination["longitude"])
    except (KeyError, TypeError, ValueError):
        return jsonify({
            "error": "Valid origin and destination coordinates are required."
        }), 400

    if not (
        -90 <= origin_latitude <= 90
        and -180 <= origin_longitude <= 180
        and -90 <= destination_latitude <= 90
        and -180 <= destination_longitude <= 180
    ):
        return jsonify({"error": "Origin and destination coordinates are invalid."}), 400

    preferences, error_response = load_personalization_preferences()
    if error_response:
        return error_response

    try:
        route_response = requests.get(
            "https://router.project-osrm.org/route/v1/driving/"
            f"{origin_longitude},{origin_latitude};"
            f"{destination_longitude},{destination_latitude}",
            params={
                "overview": "full",
                "geometries": "geojson",
                "steps": "true",
                "alternatives": "true",
            },
            timeout=20,
        )
        route_response.raise_for_status()
        route_payload = route_response.json()
    except requests.exceptions.RequestException as error:
        return jsonify({
            "error": "Route alternatives are unavailable.",
            "details": str(error),
        }), 502

    routes = (
        route_payload.get("routes", [])
        if isinstance(route_payload, dict) and route_payload.get("code") == "Ok"
        else []
    )
    if not routes:
        return jsonify({
            "recommendation_available": False,
            "reason": "No driving route was found, so a reliable commute estimate cannot be generated.",
            "data_availability": "Route data unavailable",
        }), 200

    normalized_routes = _normalize_osrm_routes(routes)
    if not normalized_routes:
        return jsonify({
            "recommendation_available": False,
            "reason": "The routing provider returned no valid road geometry.",
            "data_availability": "Invalid route geometry",
        }), 502

    for route in normalized_routes:
        geometry = route["geometry"]
        sample_coordinates = []
        sample_indexes = sorted(set((0, len(geometry) // 2, len(geometry) - 1)))
        for point_index in sample_indexes:
            longitude, latitude = geometry[point_index]
            sample_coordinates.append((float(latitude), float(longitude)))
        route["sample_coordinates"] = sample_coordinates

    def forecast_samples(latitude, longitude):
        try:
            recent = fetch_live_data(latitude, longitude, "auto")
            features, forecast_times = create_features(recent)
            predictions = model.predict(features)
            tree_predictions = np.array([
                tree.predict(features)
                for tree in model.estimators_
            ])
            lowers = np.percentile(tree_predictions, 10, axis=0)
            uppers = np.percentile(tree_predictions, 90, axis=0)
            timezone_name = recent.attrs.get("timezone", "UTC")
            records = []
            for index, (forecast_time, predicted, lower, upper) in enumerate(zip(
                forecast_times,
                predictions,
                lowers,
                uppers,
            )):
                pollutant_inputs = {
                    pollutant: float(features.iloc[index][pollutant])
                    for pollutant in POLLUTANTS
                    if pollutant in features.columns
                    and np.isfinite(features.iloc[index][pollutant])
                }
                records.append({
                    "forecast_time": pd.Timestamp(forecast_time).tz_localize(None).isoformat(),
                    "predicted_us_aqi": round(float(predicted), 2),
                    "lower_estimate": round(float(lower), 2),
                    "upper_estimate": round(float(upper), 2),
                    "pollutant_inputs": pollutant_inputs,
                })
            return timezone_name, records
        except (
            requests.exceptions.RequestException,
            RuntimeError,
            ValueError,
            KeyError,
        ) as error:
            app.logger.warning(
                "Commute forecast unavailable for %.4f,%.4f (%s)",
                latitude,
                longitude,
                type(error).__name__,
            )
            return "UTC", []

    forecast_cache = {}
    for route in normalized_routes:
        route["forecast_points"] = []
        for latitude, longitude in route["sample_coordinates"]:
            cache_key = (round(latitude, 3), round(longitude, 3))
            if cache_key not in forecast_cache:
                forecast_cache[cache_key] = forecast_samples(latitude, longitude)
            timezone_name, forecast = forecast_cache[cache_key]
            route["forecast_points"].append({
                "latitude": latitude,
                "longitude": longitude,
                "timezone": timezone_name,
                "forecast": forecast,
            })

    available_points = [
        point
        for route in normalized_routes
        for point in route["forecast_points"]
        if point["forecast"]
    ]
    if not available_points:
        return jsonify({
            "recommendation_available": False,
            "reason": "A reliable recommendation cannot be generated because hourly forecast data is unavailable along the journey.",
            "data_availability": "Insufficient forecast coverage",
        }), 200

    timezone_name = available_points[0]["timezone"]
    try:
        now = pd.Timestamp.now(tz=timezone_name).tz_localize(None).floor("h")
    except (TypeError, ValueError):
        now = pd.Timestamp.now(tz="UTC").tz_localize(None).floor("h")

    def build_route_aqi_samples(route, departure):
        duration_hours = route["duration_seconds"] / 3600
        segment_hours = max(
            duration_hours / len(route["forecast_points"]),
            1 / 60,
        )
        samples = []
        for segment_index, point in enumerate(route["forecast_points"]):
            projected_time = departure + pd.Timedelta(
                hours=segment_index * segment_hours
            )
            matching = [
                record for record in point["forecast"]
                if abs(
                    (
                        pd.Timestamp(record["forecast_time"]) -
                        projected_time
                    ).total_seconds()
                ) < 1800
            ]
            sample = {
                "latitude": point["latitude"],
                "longitude": point["longitude"],
                "timezone": point["timezone"],
                "projected_time": projected_time.isoformat(),
                "point_type": (
                    "start"
                    if segment_index == 0
                    else "destination"
                    if segment_index == len(route["forecast_points"]) - 1
                    else "route midpoint"
                ),
                "predicted_us_aqi": None,
                "data_source": (
                    "AIGuard Extra Trees forecast with Open-Meteo inputs"
                ),
                "measurement_basis": (
                    "Regional model-grid estimate; not a street-level measurement."
                ),
            }
            if matching:
                record = min(
                    matching,
                    key=lambda item: abs(
                        (
                            pd.Timestamp(item["forecast_time"]) -
                            projected_time
                        ).total_seconds()
                    ),
                )
                sample.update(record)
                sample["projected_time"] = projected_time.isoformat()
                sample["latitude"] = point["latitude"]
                sample["longitude"] = point["longitude"]
                sample["timezone"] = point["timezone"]
                sample["point_type"] = (
                    "start"
                    if segment_index == 0
                    else "destination"
                    if segment_index == len(route["forecast_points"]) - 1
                    else "route midpoint"
                )
                sample["data_source"] = (
                    "AIGuard Extra Trees forecast with Open-Meteo inputs"
                )
                sample["measurement_basis"] = (
                    "Regional model-grid estimate; not a street-level measurement."
                )
            samples.append(sample)
        return samples

    def serialized_route_aqi_samples(route, samples):
        return {
            "route_index": route["route_index"],
            "geometry": route["geometry"],
            "samples": samples,
        }

    profile = preferences.get("health_profile") or {}
    activity_preferences = preferences.get("activity_preferences") or {}
    activity_schedule = activity_preferences.get("schedule") or []
    activity_schedule = [
        item for item in activity_schedule
        if isinstance(item, dict)
        and item.get("day") == now.strftime("%A").lower()
    ]
    commute_activity = {
        "walking": "walking",
        "cycling": "cycling",
    }.get(profile.get("commute_type"), "indoor")
    preferred_activity = activity_preferences.get("activity")
    if not preferred_activity and activity_schedule:
        preferred_activity = activity_schedule[0].get("activity")
    if preferred_activity in {"walking", "running", "cycling", "outdoor_work"}:
        commute_activity = preferred_activity
    activity_duration = profile.get("commute_minutes")
    if (
        isinstance(activity_duration, bool)
        or not isinstance(activity_duration, int)
        or not 1 <= activity_duration <= 360
    ):
        activity_duration = 30
    activity_threshold = get_personalized_activity_threshold(
        commute_activity,
        profile,
        activity_duration,
    )

    candidates = []
    for route in normalized_routes:
        duration_hours = route["duration_seconds"] / 3600
        segment_hours = max(duration_hours / len(route["forecast_points"]), 1 / 60)
        for departure_offset in range(0, 13):
            departure = now + pd.Timedelta(hours=departure_offset)
            journey_conditions = []
            estimated_aqi_hours = 0.0
            threshold_exceedances = 0
            activity_schedule_conflicts = 0
            complete = True
            for segment_index, point in enumerate(route["forecast_points"]):
                projected_time = departure + pd.Timedelta(hours=segment_index * segment_hours)
                matches = [
                    record for record in point["forecast"]
                    if abs((pd.Timestamp(record["forecast_time"]) - projected_time).total_seconds()) < 1800
                ]
                if not matches:
                    complete = False
                    break
                record = min(
                    matches,
                    key=lambda item: abs(
                        (pd.Timestamp(item["forecast_time"]) - projected_time).total_seconds()
                    ),
                )
                estimated_aqi_hours += float(record["predicted_us_aqi"]) * segment_hours
                if record["predicted_us_aqi"] > activity_threshold:
                    threshold_exceedances += 1
                journey_conditions.append({
                    "projected_time": projected_time.isoformat(),
                    "forecast_time": record["forecast_time"],
                    "timezone": point["timezone"],
                    "predicted_us_aqi": record["predicted_us_aqi"],
                    "lower_estimate": record["lower_estimate"],
                    "upper_estimate": record["upper_estimate"],
                    "pollutant_inputs": record.get("pollutant_inputs", {}),
                    "data_source": (
                        "AIGuard Extra Trees forecast with Open-Meteo inputs"
                    ),
                    "measurement_basis": (
                        "Regional model-grid estimate; not a street-level measurement."
                    ),
                    "latitude": point["latitude"],
                    "longitude": point["longitude"],
                    "point_type": "start" if segment_index == 0 else "destination" if segment_index == len(route["forecast_points"]) - 1 else "route midpoint",
                })
            if not complete:
                continue
            journey_end = departure + pd.Timedelta(seconds=route["duration_seconds"])
            for scheduled_activity in activity_schedule:
                scheduled_start = now.normalize() + pd.Timedelta(
                    hours=scheduled_activity["start_hour"]
                )
                scheduled_end = now.normalize() + pd.Timedelta(
                    hours=scheduled_activity["end_hour"]
                )
                if departure < scheduled_end and journey_end > scheduled_start:
                    activity_schedule_conflicts += 1
            candidates.append({
                "route_index": route["route_index"],
                "departure_time": departure.isoformat(),
                "duration_seconds": route["duration_seconds"],
                "distance_meters": route["distance_meters"],
                "geometry": route["geometry"],
                "estimated_aqi_hours": round(estimated_aqi_hours, 2),
                "threshold_exceedances": threshold_exceedances,
                "activity_schedule_conflicts": activity_schedule_conflicts,
                "journey_conditions": journey_conditions,
            })

    if not candidates:
        route_aqi_sample_sets = [
            serialized_route_aqi_samples(
                route,
                build_route_aqi_samples(route, now),
            )
            for route in normalized_routes
        ]
        return jsonify({
            "recommendation_available": False,
            "reason": "No departure window has sufficiently complete forecast coverage.",
            "data_availability": "Insufficient forecast coverage",
            "route_aqi_samples": route_aqi_sample_sets,
        }), 200

    candidates.sort(key=lambda item: (
        item["threshold_exceedances"],
        item["estimated_aqi_hours"],
        item["activity_schedule_conflicts"],
        item["duration_seconds"],
        item["departure_time"],
    ))
    recommended = candidates[0]
    alternatives = []
    for candidate in candidates[:6]:
        if candidate is recommended:
            continue
        alternatives.append({
            "route_index": candidate["route_index"],
            "departure_time": candidate["departure_time"],
            "duration_seconds": candidate["duration_seconds"],
            "estimated_aqi_hours": candidate["estimated_aqi_hours"],
        })

    route_comparisons = []
    route_aqi_sample_sets = []
    for route in normalized_routes:
        route_candidates = [
            item for item in candidates
            if item["route_index"] == route["route_index"]
        ]
        if not route_candidates:
            continue
        best_for_route = min(route_candidates, key=lambda item: (
            item["threshold_exceedances"],
            item["estimated_aqi_hours"],
            item["activity_schedule_conflicts"],
            item["duration_seconds"],
            item["departure_time"],
        ))
        route_comparisons.append({
            "route_index": route["route_index"],
            "geometry": route["geometry"],
            "best_departure_time": best_for_route["departure_time"],
            "duration_seconds": best_for_route["duration_seconds"],
            "distance_meters": best_for_route["distance_meters"],
            "estimated_aqi_hours": best_for_route["estimated_aqi_hours"],
            "threshold_exceedances": best_for_route["threshold_exceedances"],
            "activity_schedule_conflicts": best_for_route["activity_schedule_conflicts"],
            "road_names": route["road_names"],
            "sample_coordinates": route["sample_coordinates"],
            "journey_conditions": best_for_route["journey_conditions"],
        })
        route_aqi_sample_sets.append(
            serialized_route_aqi_samples(
                route,
                best_for_route["journey_conditions"],
            )
        )

    compared_route_indexes = {
        item["route_index"] for item in route_aqi_sample_sets
    }
    route_aqi_sample_sets.extend(
        serialized_route_aqi_samples(
            route,
            build_route_aqi_samples(route, now),
        )
        for route in normalized_routes
        if route["route_index"] not in compared_route_indexes
    )

    better_route_available = len(route_comparisons) > 1
    route_tradeoff = "Only one route had sufficient forecast coverage for comparison."
    if better_route_available:
        fastest_route = min(route_comparisons, key=lambda item: item["duration_seconds"])
        cleanest_route = min(route_comparisons, key=lambda item: (
            item["threshold_exceedances"],
            item["estimated_aqi_hours"],
            item["duration_seconds"],
        ))
        duration_difference = abs(
            cleanest_route["duration_seconds"] - fastest_route["duration_seconds"]
        )
        exposure_difference = abs(
            cleanest_route["estimated_aqi_hours"] - fastest_route["estimated_aqi_hours"]
        )
        if cleanest_route["route_index"] == fastest_route["route_index"]:
            route_tradeoff = "The route with the lowest estimated pollution exposure was also the fastest among routes with sufficient forecast coverage."
        else:
            route_tradeoff = (
                f"Route {cleanest_route['route_index'] + 1} has the lower estimated AQI-hour value "
                f"({cleanest_route['estimated_aqi_hours']}) but takes "
                f"{round(duration_difference / 60)} minutes "
                f"{'longer' if cleanest_route['duration_seconds'] > fastest_route['duration_seconds'] else 'less'} "
                f"than the fastest route. Estimated exposure differs by "
                f"{exposure_difference} AQI-hours."
            )

    return jsonify({
        "recommendation_available": True,
        "recommended_departure_time": recommended["departure_time"],
        "estimated_journey_duration_seconds": recommended["duration_seconds"],
        "estimated_journey_duration_minutes": round(recommended["duration_seconds"] / 60),
        "estimated_aqi_hours": recommended["estimated_aqi_hours"],
        "estimated_exposure_basis": "Estimated AQI-hours along available route forecast points; not measured personal exposure.",
        "activity_threshold_aqi": activity_threshold,
        "activity_considered": commute_activity,
        "activity_preferences_applied": bool(
            preferred_activity or activity_schedule
        ),
        "activity_schedule_considered": bool(activity_schedule),
        "activity_schedule_conflicts": recommended["activity_schedule_conflicts"],
        "journey_conditions": recommended["journey_conditions"],
        "recommended_route": {
            "route_index": recommended["route_index"],
            "distance_meters": recommended["distance_meters"],
            "duration_seconds": recommended["duration_seconds"],
            "geometry": recommended["geometry"],
            "road_names": next(
                route["road_names"]
                for route in normalized_routes
                if route["route_index"] == recommended["route_index"]
            ),
        },
        "better_route_available": better_route_available,
        "route_tradeoff": route_tradeoff,
        "route_comparisons": route_comparisons,
        "route_aqi_samples": route_aqi_sample_sets,
        "alternative_departures": alternatives,
        "reason": (
            "This option has the fewest forecast points above the saved activity planning "
            "boundary, then the lowest estimated AQI-hours; duration and saved activity "
            "schedule are used to break ties."
        ),
        "profile_considered": bool(profile),
        "profile_adjustment": (
            f"The saved profile and {commute_activity} activity were used to set a "
            f"planning boundary of AQI {activity_threshold}; this is not a medical cutoff."
        ),
        "data_availability": "Forecast and route estimates available",
        "data_source": "AIGuard Extra Trees forecast, Open-Meteo inputs, and OpenStreetMap via OSRM",
        "limitations": [
            "Future AQI is model-predicted, not a station measurement.",
            "Route geometry is sampled only at available start, midpoint, and destination forecast points.",
            "Live traffic, exact road-segment pollution, and personal exposure are not measured.",
        ],
        "timezone": timezone_name,
    }), 200


# =====================================
# CURRENT AQI
# =====================================

@app.route("/api/current")
def current_aqi():

    try:
        location, error_response = parse_location(request.args)
        if error_response:
            return error_response

        recent = fetch_live_data(
            location["latitude"],
            location["longitude"],
            location["timezone"],
        )

        latest = recent.iloc[-1]

        if pd.isna(latest["us_aqi"]):
            raise ValueError(
                "Latest US AQI measurement is unavailable."
            )

        aqi = float(latest["us_aqi"])
        resolved_timezone = recent.attrs.get(
            "timezone",
            TIMEZONE if location["timezone"] == "auto" else location["timezone"],
        )
        data_status = live_data_status(recent)

        category_info = get_aqi_category(aqi)

        pollutants = {}

        for col in POLLUTANTS:
            pollutants[col] = round(
                float(latest[col]), 2
            )
        pollutant_assessments = build_live_pollutant_assessments(recent)

        return jsonify({

            "city": location["city"],
            "admin1": location["admin1"],
            "country": location["country"],

            "latitude": location["latitude"],

            "longitude": location["longitude"],

            "timezone": resolved_timezone,

            "timestamp": latest["time"].isoformat(),

            "data_status": data_status,

            "us_aqi": round(aqi, 2),

            "category": category_info["category"],

            "health_message": category_info["health_message"],

            "recommendation": category_info["recommendation"],

            "pollutants": pollutants,
            "pollutant_assessments": pollutant_assessments,

            "data_source": "Open-Meteo Air Quality API",
            "measurement_basis": (
                "Regional grid-cell model estimate; not a monitoring-station "
                "measurement or street-level reading."
            ),
            "model_grid_coordinates": {
                "latitude": recent.attrs.get("model_grid_latitude"),
                "longitude": recent.attrs.get("model_grid_longitude"),
            },

        })

    except requests.exceptions.RequestException as e:

        return jsonify({
            "error": "Open-Meteo API request failed",
            "details": str(e)
        }), 502

    except Exception as e:

        print("Current AQI error:", str(e))

        return jsonify({
            "error": str(e)
        }), 500


# =====================================
# AQI FORECAST WITH UNCERTAINTY
# =====================================

@app.route("/api/forecast")
def forecast():

    try:
        location, error_response = parse_location(request.args)
        if error_response:
            return error_response

        recent = fetch_live_data(
            location["latitude"],
            location["longitude"],
            location["timezone"],
        )

        X, forecast_times = create_features(recent)

        predictions = model.predict(X)

        tree_predictions = np.array([
            tree.predict(X)
            for tree in model.estimators_
        ])

        lower_bounds = np.percentile(
            tree_predictions,
            10,
            axis=0
        )

        upper_bounds = np.percentile(
            tree_predictions,
            90,
            axis=0
        )

        results = []

        input_times = recent["time"].iloc[-24:]

        for (
            input_time,
            forecast_time,
            prediction,
            lower,
            upper
        ) in zip(
            input_times,
            forecast_times,
            predictions,
            lower_bounds,
            upper_bounds
        ):

            results.append({

                "input_time": input_time.isoformat(),

                "forecast_time": forecast_time.isoformat(),

                "predicted_us_aqi": round(
                    float(prediction), 2
                ),

                "lower_estimate": round(
                    float(lower), 2
                ),

                "upper_estimate": round(
                    float(upper), 2
                ),

                "model_spread": round(
                    float(upper - lower), 2
                )

            })

        return jsonify({

            "city": location["city"],
            "admin1": location["admin1"],
            "country": location["country"],
            "latitude": location["latitude"],
            "longitude": location["longitude"],
            "timezone": recent.attrs.get(
                "timezone",
                TIMEZONE
                if location["timezone"] == "auto"
                else location["timezone"],
            ),

            "model": "Tuned Extra Trees",
            "data_source": "AIGuard Extra Trees forecast using Open-Meteo inputs",
            "measurement_basis": (
                "The latest pollutant inputs are regional grid-cell model "
                "estimates, not monitoring-station measurements."
            ),

            "observations_used": len(recent),

            "features_used": len(FEATURES),

            "forecast_hours": len(results),

            "last_observation": (
                recent["time"].iloc[-1].isoformat()
            ),
            "data_status": live_data_status(recent),

            "uncertainty_method": (
                "10th-90th percentile of individual tree predictions"
            ),

            "tree_count": len(model.estimators_),

            "forecast": results

        })

    except requests.exceptions.RequestException as e:

        return jsonify({
            "error": "Open-Meteo API request failed",
            "details": str(e)
        }), 502

    except Exception as e:

        print("Forecast error:", str(e))

        return jsonify({
            "error": str(e)
        }), 500


# =====================================
# HISTORICAL AQI
# =====================================

@app.route("/api/history")
def historical_aqi():

    try:

        start_date = request.args.get("start_date")
        end_date = request.args.get("end_date")

        limit = request.args.get("limit", default="100")

        try:
            limit = int(limit)
        except ValueError:
            return jsonify({
                "error": "Limit must be an integer."
            }), 400

        if limit < 1 or limit > 5000:
            return jsonify({
                "error": "Limit must be between 1 and 5000."
            }), 400

        location, error_response = parse_location(request.args)
        if error_response:
            return error_response

        if start_date:

            try:
                start = pd.to_datetime(
                    start_date,
                    format="%Y-%m-%d",
                    errors="raise"
                )
            except ValueError:
                return jsonify({
                    "error": "Invalid start_date. Use YYYY-MM-DD."
                }), 400

        if end_date:

            try:
                end = pd.to_datetime(
                    end_date,
                    format="%Y-%m-%d",
                    errors="raise"
                )
            except ValueError:
                return jsonify({
                    "error": "Invalid end_date. Use YYYY-MM-DD."
                }), 400

            end_exclusive = end + pd.Timedelta(days=1)

        if start_date and end_date and start > end:
            return jsonify({
                "error": "start_date cannot be after end_date."
            }), 400

        if location["source"] != "fallback":
            filtered = fetch_historical_location_data(
                location["latitude"],
                location["longitude"],
                location["timezone"],
            )
            city = location["city"]
            data_source = "Open-Meteo air-quality model archive (up to 92 days)"
            measurement_basis = (
                "Regional grid-cell model estimates; not monitoring-station "
                "measurements."
            )
        else:
            filtered = history_data.copy()
            city = "Bengaluru"
            data_source = "Historical Open-Meteo Bengaluru dataset"
            measurement_basis = (
                "Historical grid-cell model estimates; not station readings."
            )

        if start_date:
            filtered = filtered[filtered["time"] >= start]
        if end_date:
            filtered = filtered[filtered["time"] < end_exclusive]

        total_records = len(filtered)

        result = filtered.tail(limit).copy()

        records = []

        for _, row in result.iterrows():

            aqi = float(row["us_aqi"])

            category_info = get_aqi_category(aqi)

            records.append({

                "timestamp": row["time"].isoformat(),

                "us_aqi": round(aqi, 2),

                "category": category_info["category"],

                "pollutants": {
                    col: round(float(row[col]), 2)
                    for col in POLLUTANTS
                },

                "european_aqi": (
                    round(float(row.get("european_aqi")), 2)
                    if pd.notna(row.get("european_aqi"))
                    else None
                )

            })

        return jsonify({

            "city": city,

            "data_source": data_source,
            "measurement_basis": measurement_basis,

            "total_available_records": total_records,

            "returned_records": len(records),

            "start_date": start_date,

            "end_date": end_date,

            "limit": limit,

            "history": records

        })

    except Exception as e:

        print("Historical AQI error:", str(e))

        return jsonify({
            "error": "Unable to retrieve historical AQI data.",
            "details": str(e)
        }), 500

# =====================================
# POLLUTION TREND ANALYSIS API
# =====================================

@app.route("/api/trends")
def pollution_trends():

    try:
        start_date = request.args.get("start_date")
        end_date = request.args.get("end_date")

        if start_date:
            try:
                start = pd.to_datetime(
                    start_date,
                    format="%Y-%m-%d",
                    errors="raise"
                )
            except ValueError:
                return jsonify({
                    "error": "Invalid start_date. Use YYYY-MM-DD."
                }), 400

        if end_date:
            try:
                end = pd.to_datetime(
                    end_date,
                    format="%Y-%m-%d",
                    errors="raise"
                )
            except ValueError:
                return jsonify({
                    "error": "Invalid end_date. Use YYYY-MM-DD."
                }), 400

            end_exclusive = end + pd.Timedelta(days=1)

        if start_date and end_date and start > end:
            return jsonify({
                "error": "start_date cannot be after end_date."
            }), 400

        location, error_response = parse_location(request.args)
        if error_response:
            return error_response
        if location["source"] != "fallback":
            filtered = fetch_historical_location_data(
                location["latitude"],
                location["longitude"],
                location["timezone"],
            )
            city = location["city"]
            data_source = "Open-Meteo air-quality model archive (up to 92 days)"
            measurement_basis = (
                "Regional grid-cell model estimates; not monitoring-station "
                "measurements."
            )
        else:
            filtered = history_data.copy()
            city = "Bengaluru"
            data_source = "Historical Open-Meteo Bengaluru dataset"
            measurement_basis = (
                "Historical grid-cell model estimates; not station readings."
            )

        if start_date:
            filtered = filtered[filtered["time"] >= start]
        if end_date:
            filtered = filtered[filtered["time"] < end_exclusive]

        filtered = filtered.dropna(subset=["us_aqi"]).copy()

        if filtered.empty:
            return jsonify({
                "city": city,
                "data_source": data_source,
                "measurement_basis": measurement_basis,
                "data_window": (
                    "The coordinate-based model archive contains up to 92 "
                    "recent days; older observations are unavailable."
                    if has_location_coordinates(request.args)
                    else None
                ),
                "start_date": start_date,
                "end_date": end_date,
                "summary": None,
                "pollutant_averages": {
                    pollutant: None for pollutant in POLLUTANTS
                },
                "daily_trends": [],
            })

        # Calculate daily AQI statistics
        filtered["date"] = filtered["time"].dt.strftime("%Y-%m-%d")

        daily = filtered.groupby("date").agg(
            average_aqi=("us_aqi", "mean"),
            minimum_aqi=("us_aqi", "min"),
            maximum_aqi=("us_aqi", "max"),
            readings=("us_aqi", "count")
        ).reset_index()

        daily_trends = []

        for _, row in daily.iterrows():
            daily_trends.append({
                "date": row["date"],
                "average_aqi": round(float(row["average_aqi"]), 2),
                "minimum_aqi": round(float(row["minimum_aqi"]), 2),
                "maximum_aqi": round(float(row["maximum_aqi"]), 2),
                "readings": int(row["readings"])
            })

        # Calculate overall trend using first and second halves
        daily_values = daily["average_aqi"].tolist()

        midpoint = len(daily_values) // 2

        if len(daily_values) < 2:
            first_half_avg = daily_values[0]
            second_half_avg = daily_values[0]
            direction = "stable"
        else:
            first_half_avg = sum(daily_values[:midpoint]) / midpoint
            second_half_avg = (
                sum(daily_values[midpoint:]) /
                len(daily_values[midpoint:])
            )

            difference = second_half_avg - first_half_avg

            if difference > 2:
                direction = "increasing"
            elif difference < -2:
                direction = "decreasing"
            else:
                direction = "stable"

        trend_change = second_half_avg - first_half_avg

        # Calculate average pollutant concentrations
        pollutant_averages = {}

        for pollutant in POLLUTANTS:
            values = filtered[pollutant].dropna()

            pollutant_averages[pollutant] = (
                round(float(values.mean()), 2)
                if not values.empty
                else None
            )

        highest_day = daily.loc[daily["average_aqi"].idxmax()]
        lowest_day = daily.loc[daily["average_aqi"].idxmin()]

        return jsonify({
            "city": city,
            "data_source": data_source,
            "measurement_basis": measurement_basis,
            "data_window": (
                "The coordinate-based model archive contains up to 92 recent days."
                if has_location_coordinates(request.args)
                else None
            ),
            "start_date": start_date,
            "end_date": end_date,

            "summary": {
                "average_aqi": round(
                    float(filtered["us_aqi"].mean()), 2
                ),
                "highest_aqi": round(
                    float(filtered["us_aqi"].max()), 2
                ),
                "lowest_aqi": round(
                    float(filtered["us_aqi"].min()), 2
                ),
                "total_readings": len(filtered),
                "total_days": len(daily),
                "trend_direction": direction,
                "trend_change": round(float(trend_change), 2),
                "first_period_average": round(
                    float(first_half_avg), 2
                ),
                "second_period_average": round(
                    float(second_half_avg), 2
                ),
                "highest_pollution_day": {
                    "date": highest_day["date"],
                    "average_aqi": round(
                        float(highest_day["average_aqi"]), 2
                    )
                },
                "lowest_pollution_day": {
                    "date": lowest_day["date"],
                    "average_aqi": round(
                        float(lowest_day["average_aqi"]), 2
                    )
                }
            },

            "pollutant_averages": pollutant_averages,
            "daily_trends": daily_trends
        })

    except Exception as e:
        print("Pollution trend analysis error:", str(e))

        return jsonify({
            "error": "Unable to analyze pollution trends.",
            "details": str(e)
        }), 500


# =====================================
# HEALTH-AWARE ACTIVITY RECOMMENDATIONS API
# =====================================

@app.route("/api/personalization/activity-threshold", methods=["POST"])
def personalized_activity_threshold():
    data = request.get_json(silent=True) or {}
    activity = data.get("activity", "walking")
    if activity not in {
        "walking", "running", "cycling", "outdoor_work",
        "jogging", "outdoor_exercise", "indoor", "custom",
    }:
        return jsonify({"error": "Invalid activity."}), 400
    custom_activity_intensity = data.get("custom_activity_intensity")
    custom_activity_setting = data.get("custom_activity_setting")
    if activity == "custom":
        if (
            custom_activity_intensity is not None
            and (
                not isinstance(custom_activity_intensity, str)
                or custom_activity_intensity not in {"light", "moderate", "vigorous"}
            )
        ):
            return jsonify({"error": "Invalid custom activity intensity."}), 400
        if (
            custom_activity_setting is not None
            and (
                not isinstance(custom_activity_setting, str)
                or custom_activity_setting not in {"indoor", "outdoor"}
            )
        ):
            return jsonify({"error": "Invalid custom activity setting."}), 400

    raw_duration = data.get("duration_minutes", 30)
    try:
        duration = float(raw_duration)
    except (TypeError, ValueError):
        return jsonify({
            "error": (
                "duration_minutes must be a whole number between 1 and "
                f"{MAX_ACTIVITY_DURATION_MINUTES}."
            )
        }), 400
    if (
        isinstance(raw_duration, bool)
        or not np.isfinite(duration)
        or not duration.is_integer()
        or not 1 <= duration <= MAX_ACTIVITY_DURATION_MINUTES
    ):
        return jsonify({
            "error": (
                "duration_minutes must be a whole number between 1 and "
                f"{MAX_ACTIVITY_DURATION_MINUTES}."
            )
        }), 400

    preferences, error_response = load_personalization_preferences()
    if error_response:
        return error_response
    profile = preferences.get("health_profile") or {}
    completion = get_profile_completion(profile)
    threshold = get_personalized_activity_threshold(
        activity,
        profile,
        int(duration),
        custom_activity_intensity,
        custom_activity_setting,
    )
    return jsonify({
        "activity": activity,
        "duration_minutes": int(duration),
        "recommended_aqi_threshold": threshold,
        "planning_boundary_note": (
            "The general reference is the US EPA AQI Moderate category upper "
            "break (100); profiles indicating greater sensitivity use the "
            "Good category upper break (50). These are not medical cutoffs."
            if threshold is not None
            else (
                "Outdoor AQI cannot assess indoor air quality."
                if activity == "indoor" or custom_activity_setting == "indoor"
                else "A custom activity setting and intensity are required for an AQI planning reference."
            )
        ),
        "guidance_type": (
            "personalized" if completion["essential_complete"] else "general"
        ),
        "profile_completion": completion,
    })


@app.route("/api/personalization/relevant-pollutants", methods=["GET"])
def personalized_relevant_pollutants():
    preferences, error_response = load_personalization_preferences()
    if error_response:
        return error_response
    return jsonify(build_relevant_pollutants(
        preferences.get("health_profile")
    ))


@app.route("/api/personalization/alerts", methods=["POST"])
def personalized_air_quality_alerts():
    data = request.get_json(silent=True) or {}
    raw_aqi = data.get("aqi")
    try:
        aqi = float(raw_aqi)
    except (TypeError, ValueError):
        return jsonify({"error": "A numeric AQI value is required."}), 400
    if isinstance(raw_aqi, bool) or not np.isfinite(aqi) or aqi < 0:
        return jsonify({"error": "A numeric AQI value is required."}), 400
    pollutants = data.get("pollutants", {})
    if not isinstance(pollutants, dict):
        return jsonify({"error": "Pollutant readings must be an object."}), 400
    preferences, error_response = load_personalization_preferences()
    if error_response:
        return error_response

    result = build_air_quality_alerts(
        aqi,
        pollutants,
        preferences.get("health_profile"),
    )
    result["measurement_basis"] = (
        "Client-displayed Open-Meteo grid-cell model estimates; not "
        "monitoring-station measurements."
    )
    return jsonify(result)


@app.route("/api/personalization/household-guidance", methods=["POST"])
def personalized_household_guidance():
    data = request.get_json(silent=True) or {}
    household = data.get("household_profile")
    if not isinstance(household, dict):
        return jsonify({"error": "Household details must be an object."}), 400
    preferences, error_response = load_personalization_preferences()
    if error_response:
        return error_response

    return jsonify(build_household_personal_guidance(
        household,
        preferences.get("health_profile"),
    ))


@app.route("/api/personalization/household-insights", methods=["GET"])
def personalized_household_insights():
    preferences, error_response = load_personalization_preferences()
    if error_response:
        return error_response
    location, error_response = parse_location(request.args)
    if error_response:
        return error_response
    household = preferences.get("household_profile")
    activities = preferences.get("household_activities") or []
    outdoor = {}
    forecast = []
    outdoor_data_status = "unavailable"
    try:
        recent = fetch_live_data(
            location["latitude"],
            location["longitude"],
            location["timezone"],
        )
        if recent is not None and not recent.empty:
            outdoor_data_status = live_data_status(recent)
            latest = recent.iloc[-1]
            outdoor = {
                key: latest.get(key)
                for key in ("us_aqi", "pm2_5", "pm10")
                if key in latest and not pd.isna(latest[key])
            }
            forecast = [
                {
                    "forecast_time": str(row_time),
                    "predicted_us_aqi": float(row_aqi),
                }
                for row_time, row_aqi in zip(
                    recent["time"].tail(24),
                    recent["us_aqi"].tail(24),
                )
                if not pd.isna(row_aqi)
            ]
    except (requests.RequestException, ValueError, KeyError) as error:
        app.logger.warning(
            "Could not load outdoor data for household insights: %s",
            type(error).__name__,
        )

    result = build_household_insights(
        household,
        preferences.get("health_profile"),
        activities,
        outdoor,
        forecast,
    )
    result["location"] = {
        "city": location["city"],
        "admin1": location["admin1"],
        "country": location["country"],
    }
    result["measurement_basis"] = (
        "Outdoor inputs are Open-Meteo regional grid-cell model estimates, "
        "not monitoring-station measurements."
    )
    result["outdoor_data_status"] = outdoor_data_status
    return jsonify(result)


@app.route("/api/recommendations", methods=["GET", "POST"])
def health_recommendations():

    try:

        if request.method == "POST":
            data = request.get_json(silent=True) or {}
        else:
            data = request.args

        location, error_response = parse_location(data)
        if error_response:
            return error_response

        activity = data.get("activity", "walking")

        if not isinstance(activity, str):
            return jsonify({
                "error": "Invalid activity."
            }), 400

        activity = activity.lower().strip()

        allowed_activities = [
            "walking",
            "running",
            "cycling",
            "outdoor_work",
            "jogging",
            "outdoor_exercise",
            "indoor",
            "custom",
        ]

        if activity not in allowed_activities:
            return jsonify({
                "error": "Invalid activity.",
                "allowed_activities": allowed_activities
            }), 400
        custom_activity_name = None
        custom_activity_intensity = None
        custom_activity_setting = None
        if activity == "custom":
            raw_custom_activity_name = data.get("custom_activity_name")
            if (
                not isinstance(raw_custom_activity_name, str)
                or not raw_custom_activity_name.strip()
                or len(raw_custom_activity_name.strip())
                > MAX_CUSTOM_ACTIVITY_NAME_LENGTH
            ):
                return jsonify({
                    "error": (
                        "custom_activity_name must contain 1 to "
                        f"{MAX_CUSTOM_ACTIVITY_NAME_LENGTH} characters."
                    )
                }), 400
            custom_activity_name = raw_custom_activity_name.strip()
            custom_activity_intensity = data.get("custom_activity_intensity")
            custom_activity_setting = data.get("custom_activity_setting")
            if (
                custom_activity_intensity is not None
                and (
                    not isinstance(custom_activity_intensity, str)
                    or custom_activity_intensity not in {"light", "moderate", "vigorous"}
                )
            ):
                return jsonify({"error": "Invalid custom activity intensity."}), 400
            if (
                custom_activity_setting is not None
                and (
                    not isinstance(custom_activity_setting, str)
                    or custom_activity_setting not in {"indoor", "outdoor"}
                )
            ):
                return jsonify({"error": "Invalid custom activity setting."}), 400

        recent = fetch_live_data(
            location["latitude"],
            location["longitude"],
            location["timezone"],
        )

        if recent.empty:
            return jsonify({
                "error": "Unable to retrieve current air quality."
            }), 503

        latest = recent.iloc[-1]

        if pd.isna(latest["us_aqi"]):
            raise ValueError(
                "Latest US AQI measurement is unavailable."
            )

        aqi = float(latest["us_aqi"])

        category_info = get_aqi_category(aqi)

        raw_duration = data.get("duration_minutes", 30)
        try:
            numeric_duration = float(raw_duration)
        except (TypeError, ValueError):
            return jsonify({
                "error": (
                    "duration_minutes must be a positive number no greater than "
                    f"{MAX_ACTIVITY_DURATION_MINUTES}."
                )
            }), 400
        if (
            isinstance(raw_duration, bool)
            or not np.isfinite(numeric_duration)
            or not 0 < numeric_duration <= MAX_ACTIVITY_DURATION_MINUTES
        ):
            return jsonify({
                "error": (
                    "duration_minutes must be a positive number no greater than "
                    f"{MAX_ACTIVITY_DURATION_MINUTES}."
                )
            }), 400
        duration_minutes = (
            int(numeric_duration)
            if numeric_duration.is_integer()
            else numeric_duration
        )
        planned_date = data.get("planned_date")
        if planned_date is not None and (
            not isinstance(planned_date, str)
            or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", planned_date)
        ):
            return jsonify({"error": "planned_date must use YYYY-MM-DD."}), 400
        planning_boundary = data.get("planning_boundary")
        if planning_boundary is not None:
            try:
                planning_boundary = float(planning_boundary)
            except (TypeError, ValueError):
                return jsonify({"error": "planning_boundary must be an AQI value."}), 400
            if not np.isfinite(planning_boundary) or not 0 <= planning_boundary <= 500:
                return jsonify({"error": "planning_boundary must be between 0 and 500 AQI."}), 400

        preferences, error_response = load_personalization_preferences()
        if error_response:
            return error_response
        health_profile = preferences.get("health_profile") or {}
        completion = get_profile_completion(health_profile)
        age = health_profile.get("exact_age")
        age_group = (
            "under_18" if age < 18
            else "18_60" if age <= 60
            else "above_60"
        ) if isinstance(age, int) and not isinstance(age, bool) else None
        respiratory_conditions = (
            (health_profile.get("health_conditions") or {}).get("respiratory") or []
        )
        sensitivity = health_profile.get("respiratory_sensitivity", "unknown")
        if sensitivity == "unknown":
            if "asthma" in respiratory_conditions:
                sensitivity = "asthma"
            elif any(item in respiratory_conditions for item in (
                "allergies", "allergic_rhinitis", "sinusitis"
            )):
                sensitivity = "allergies"
            else:
                sensitivity = "unknown"
        activity_level = health_profile.get("activity_level")
        pollutant_readings = {
            col: float(latest[col])
            for col in POLLUTANTS
            if not pd.isna(latest[col])
        }
        activity_info = build_activity_guidance(
            aqi=aqi,
            activity=activity,
            duration_minutes=duration_minutes,
            profile=health_profile,
            pollutants=pollutant_readings,
            custom_activity_name=custom_activity_name,
            custom_activity_intensity=custom_activity_intensity,
            custom_activity_setting=custom_activity_setting,
        )

        return jsonify({

            "city": location["city"],
            "admin1": location["admin1"],
            "country": location["country"],

            "timestamp": latest["time"].isoformat(),

            "data_status": live_data_status(recent),

            "current_us_aqi": round(aqi, 2),

            "aqi_category": category_info["category"],

            "activity": activity,

            "activity_duration_minutes": duration_minutes,
            "planned_date": planned_date,
            "planning_boundary": (
                planning_boundary
                if planning_boundary is not None
                else activity_info["recommended_aqi_threshold"]
            ),
            "custom_activity_name": custom_activity_name,
            "custom_activity_intensity": custom_activity_intensity,
            "custom_activity_setting": custom_activity_setting,

            "alert": activity_info["alert"],

            "health_message": category_info["health_message"],

            "activity_suggestion": activity_info["activity_suggestion"],
            "activity_characteristics": activity_info["activity_characteristics"],

            "recommendations": activity_info["recommendations"],

            "pollutants": pollutant_readings,
            "pollutant_assessments": build_live_pollutant_assessments(recent),

            "recommended_aqi_threshold": activity_info[
                "recommended_aqi_threshold"
            ],
            "planning_boundary_note": activity_info[
                "planning_boundary_note"
            ],

            "health_profile_applied": {
                "age_group": age_group,
                "respiratory_sensitivity": sensitivity,
                "activity_level": activity_level
            },
            "personalization": {
                "guidance_type": activity_info["guidance_type"],
                "reasons": activity_info["reasons"],
                "profile_completion": completion,
                "relevant_pollutants": build_relevant_pollutants(
                    health_profile
                ),
            },

            "data_source": "Open-Meteo Air Quality API",
            "measurement_basis": (
                "Regional grid-cell model estimate; not a monitoring-station "
                "measurement."
            ),

            "note": "Educational air-quality guidance, not medical advice."

        }), 200

    except requests.exceptions.RequestException as e:

        return jsonify({
            "error": "Open-Meteo API request failed",
            "details": str(e)
        }), 502

    except Exception as e:

        print("Recommendations API error:", str(e))

        return jsonify({
            "error": str(e)
        }), 500


# =====================================
# AIGUARD RAG QUESTION-ANSWERING API
# =====================================

@app.route("/api/assistant/conversation", methods=["GET", "DELETE"])
def assistant_conversation():
    user_id = session.get("user_id")
    try:
        conversations = _assistant_conversations_collection()
        if request.method == "DELETE":
            conversations.delete_one({"user_id": user_id})
            return jsonify({"messages": []}), 200

        conversation = conversations.find_one(
            {"user_id": user_id},
            {"messages": 1},
        ) or {}
        return jsonify({
            "messages": _serialize_assistant_messages(
                conversation.get("messages", [])[-1000:]
            ),
        }), 200
    except (PyMongoError, RuntimeError) as error:
        app.logger.error(
            "Could not access assistant conversation history (%s).",
            type(error).__name__,
        )
        return jsonify({
            "error": "Assistant conversation history is temporarily unavailable.",
        }), 503


@app.route("/api/ask", methods=["POST"])
def ask_aiguard():

    try:

        data = request.get_json(silent=True) or {}

        question = data.get("question", "").strip()

        if not isinstance(question, str) or not question.strip():
            return jsonify({
                "error": "Please provide a valid question."
            }), 400

        if len(question) > 1000:
            return jsonify({
                "error": "Question must be 1000 characters or fewer."
            }), 400

        location_context = data.get("location_context", "")
        if not isinstance(location_context, str) or len(location_context) > 2000:
            return jsonify({
                "error": "Location context must be 2000 characters or fewer."
            }), 400

        request_id = data.get("request_id")
        if request_id is None:
            request_id = str(uuid.uuid4())
        if (
            not isinstance(request_id, str)
            or not request_id
            or len(request_id) > 100
        ):
            return jsonify({"error": "A valid request_id is required."}), 400

        user_id = session.get("user_id")
        try:
            conversations = _assistant_conversations_collection()
            existing_conversation = conversations.find_one(
                {"user_id": user_id},
                {"messages": 1},
            ) or {}
        except (PyMongoError, RuntimeError) as error:
            app.logger.error(
                "Could not read assistant conversation history (%s).",
                type(error).__name__,
            )
            return jsonify({
                "error": "Assistant conversation history is temporarily unavailable.",
            }), 503

        existing_messages = _assistant_messages_for_request(
            existing_conversation.get("messages", []),
            request_id,
        )
        existing_answer = next(
            (
                message for message in existing_messages
                if message.get("role") == "assistant"
            ),
            None,
        )
        if existing_answer:
            return jsonify({
                "question": question,
                "answer": existing_answer.get("content", ""),
                "system": "AIGuard RAG",
                "status": "success",
                "request_id": request_id,
                "personalization": existing_answer.get("personalization"),
                "messages": _serialize_assistant_messages(existing_messages),
            }), 200

        preferences, error_response = load_personalization_preferences()
        if error_response:
            return error_response
        saved_context = build_question_personal_context(question, preferences)
        personal_context = json.dumps(saved_context, ensure_ascii=False)

        answer = generate_answer(
            question,
            location_context=location_context,
            personal_context=personal_context,
        )

        personalization = {
            "guidance_type": saved_context["guidance_type"],
            "profile_completion": get_profile_completion(
                preferences.get("health_profile")
            ),
        }
        now = datetime.now(timezone.utc)
        messages = [
            {
                "request_id": request_id,
                "role": "user",
                "content": question,
                "timestamp": now,
            },
            {
                "request_id": request_id,
                "role": "assistant",
                "content": answer,
                "timestamp": datetime.now(timezone.utc),
                "personalization": personalization,
            },
        ]
        update = {
            "$push": {"messages": {"$each": messages, "$slice": -1000}},
            "$setOnInsert": {"user_id": user_id, "created_at": now},
            "$set": {"updated_at": now},
        }
        try:
            update_filter = {"user_id": user_id}
            if existing_conversation:
                update_filter["messages.request_id"] = {"$ne": request_id}
            result = conversations.update_one(
                update_filter,
                update,
                upsert=not bool(existing_conversation),
            )
            if not result.acknowledged:
                raise RuntimeError("Assistant conversation write was not acknowledged.")
            if result.matched_count == 0 and not result.upserted_id:
                saved_conversation = conversations.find_one(
                    {"user_id": user_id},
                    {"messages": 1},
                ) or {}
                saved_messages = _assistant_messages_for_request(
                    saved_conversation.get("messages", []),
                    request_id,
                )
                saved_answer = next(
                    (
                        message for message in saved_messages
                        if message.get("role") == "assistant"
                    ),
                    None,
                )
                if saved_answer:
                    return jsonify({
                        "question": question,
                        "answer": saved_answer.get("content", ""),
                        "system": "AIGuard RAG",
                        "status": "success",
                        "request_id": request_id,
                        "personalization": saved_answer.get("personalization"),
                        "messages": _serialize_assistant_messages(saved_messages),
                    }), 200
                raise RuntimeError("Assistant conversation was not saved.")
        except PyMongoError as error:
            app.logger.error(
                "Could not save assistant conversation (%s).",
                type(error).__name__,
            )
            return jsonify({
                "error": "The answer was generated but could not be saved to chat history.",
            }), 503
        except RuntimeError as error:
            app.logger.error("Could not save assistant conversation: %s", error)
            return jsonify({
                "error": "The answer was generated but could not be saved to chat history.",
            }), 503

        return jsonify({
            "question": question,
            "answer": answer,
            "system": "AIGuard RAG",
            "status": "success",
            "request_id": request_id,
            "personalization": personalization,
            "messages": _serialize_assistant_messages(messages),
        }), 200

    except Exception as e:

        print("AIGuard RAG error:", str(e))

        return jsonify({
            "error": "Unable to generate an answer.",
            "details": str(e)
        }), 500


# =====================================
# POLLUTION EXPOSURE ASSESSMENT
# =====================================

@app.route("/api/exposure", methods=["POST"])
def assess_exposure():

    try:

        data = request.get_json(silent=True) or {}

        duration_minutes = data.get("duration_minutes")

        if duration_minutes is None:
            return jsonify({
                "error": "duration_minutes is required."
            }), 400

        location, error_response = parse_location(data)
        if error_response:
            return error_response

        recent = fetch_live_data(
            location["latitude"],
            location["longitude"],
            location["timezone"],
        )

        latest = recent.iloc[-1]

        pollutants = {
            "pm2_5": float(latest["pm2_5"]),
            "pm10": float(latest["pm10"])
        }

        result = calculate_exposure(
            pollutants,
            duration_minutes
        )
        preferences, error_response = load_personalization_preferences()
        if error_response:
            return error_response
        personalized_guidance = build_exposure_guidance(
            preferences.get("health_profile"),
            float(duration_minutes),
            pollutants,
        )

        return jsonify({

            "city": location["city"],
            "admin1": location["admin1"],
            "country": location["country"],

            "timestamp": latest["time"].isoformat(),

            "data_status": live_data_status(recent),

            "data_source": "Open-Meteo Air Quality API",

            "assessment_type": "Current model-estimated pollutant concentrations",
            "measurement_basis": (
                "Regional grid-cell model estimate; not a monitoring-station "
                "measurement."
            ),

            **result,

            "personalized_guidance": personalized_guidance,

        }), 200

    except ValueError as e:

        return jsonify({
            "error": str(e)
        }), 400

    except Exception as e:

        print("Exposure assessment error:", str(e))

        return jsonify({
            "error": "Unable to calculate exposure.",
            "details": str(e)
        }), 500


# =====================================
# PERSONALIZED HEALTH RISK ASSESSMENT
# =====================================

@app.route("/api/health-risk", methods=["POST"])
def health_risk():

    try:
        preferences, error_response = load_personalization_preferences()
        if error_response:
            return error_response

        data = request.get_json(silent=True) or {}
        location, error_response = parse_location(data)
        if error_response:
            return error_response
        live_data = fetch_live_data(
            location["latitude"],
            location["longitude"],
            location["timezone"],
        )

        if live_data.empty:
            return jsonify({
                "error": "Unable to retrieve current air quality."
            }), 503

        latest = live_data.iloc[-1]

        if pd.isna(latest["us_aqi"]):
            raise ValueError(
                "Latest US AQI measurement is unavailable."
            )

        aqi = float(latest["us_aqi"])

        profile = preferences.get("health_profile") or {}
        completion = get_profile_completion(profile)
        duration_minutes = profile.get("outdoor_exposure_minutes")
        if not isinstance(duration_minutes, int) or isinstance(duration_minutes, bool):
            exposure_hours = profile.get("exposure_hours")
            if (
                isinstance(exposure_hours, (int, float))
                and not isinstance(exposure_hours, bool)
            ):
                duration_minutes = round(exposure_hours * 60)
            else:
                duration_minutes = 30
        pollutant_readings = {
            key: float(latest[key])
            for key in ("pm2_5", "pm10")
            if not pd.isna(latest[key])
        }
        result = build_activity_guidance(
            aqi=aqi,
            activity="walking",
            duration_minutes=duration_minutes,
            profile=profile,
            pollutants=pollutant_readings,
        )

        return jsonify({
            "city": location["city"],
            "admin1": location["admin1"],
            "country": location["country"],
            "timestamp": latest["time"].isoformat(),
            "current_aqi": aqi,
            "data_status": live_data_status(live_data),
            "data_source": "Open-Meteo Air Quality API",
            "measurement_basis": (
                "Regional grid-cell model estimate; not a monitoring-station "
                "measurement."
            ),
            "health_guidance": {
                "guidance_type": result["guidance_type"],
                "aqi_category": result["aqi_category"],
                "reasons": result["reasons"],
                "precautions": result["recommendations"],
                "note": (
                    "Informational air-quality guidance only. It is not a "
                    "medical diagnosis or individual risk score."
                ),
                "profile_completion": completion,
            },
        }), 200

    except (ValueError, TypeError) as error:
        return jsonify({
            "error": str(error)
        }), 400

    except requests.exceptions.RequestException as e:

        return jsonify({
            "error": "Unable to retrieve current air quality.",
            "details": str(e)
        }), 502

    except Exception as error:
        app.logger.error(
            "Health guidance error (%s).",
            type(error).__name__,
        )

        return jsonify({
            "error": "Unable to prepare air-quality guidance."
        }), 500


# =====================================
# RUN SERVER
# =====================================

if __name__ == "__main__":

    app.run(
        host="127.0.0.1",
        port=5001,
        debug=True
    )
