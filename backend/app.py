
from flask import Flask, jsonify, request, session
from flask_cors import CORS
import pandas as pd
import numpy as np
import joblib
import requests
import os
from datetime import timedelta
from pathlib import Path

from auth import auth_blueprint
from database.connection import check_database_connection
from user_preferences import user_preferences_blueprint
from rag.answer import generate_answer
from exposure.calculator import calculate_exposure
from exposure.health_risk import assess_health_risk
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


@app.before_request
def require_signed_in_user():
    if (
        request.path.startswith("/api/")
        and request.method != "OPTIONS"
        and request.path not in {"/api/health", "/api/database/health"}
        and request.blueprint != "auth"
        and not session.get("user_id")
    ):
        return jsonify({"error": "Please sign in to continue."}), 401

MODEL_PATH = BASE_DIR / "models" / "extra_trees_aqi_model.pkl"
HISTORY_PATH = BASE_DIR / "data" / "processed" / "bengaluru_openmeteo_cleaned.csv"

API_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"

LATITUDE = 12.9716
LONGITUDE = 77.5946
TIMEZONE = "Asia/Kolkata"

POLLUTANTS = [
    "pm2_5",
    "pm10",
    "carbon_monoxide",
    "nitrogen_dioxide",
    "sulphur_dioxide",
    "ozone"
]

LAGS = [1, 3, 6, 12, 24]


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

    data = pd.DataFrame(result["hourly"])

    data["time"] = pd.to_datetime(data["time"])

    if data["time"].dt.tz is not None:
        data["time"] = (
            data["time"]
            .dt.tz_convert(timezone)
            .dt.tz_localize(None)
        )

    now = (
        pd.Timestamp.now(tz=timezone)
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

    return recent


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

    return max(0, threshold)


def get_activity_recommendation(
    aqi,
    activity,
    age_group,
    respiratory_sensitivity,
    activity_level,
    duration_minutes,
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

    if respiratory_sensitivity == "asthma":
        recommendations.append(
            "Because you reported asthma, use extra caution during elevated "
            "pollution and follow your clinician's existing action plan."
        )
    elif respiratory_sensitivity == "allergies":
        recommendations.append(
            "Because you reported allergies, consider symptoms and local "
            "conditions when deciding whether to continue outdoors."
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

        search_name = {
            "mangalore": "Mangaluru",
        }.get(city_name.casefold(), city_name)

        response = requests.get(
            "https://geocoding-api.open-meteo.com/v1/search",
            params={
                "name": search_name,
                "count": 10,
                "language": "en",
                "format": "json"
            },
            timeout=15
        )

        response.raise_for_status()

        data = response.json()

        cities = []

        for city in data.get("results", []):

            cities.append({
                "name": city.get("name"),
                "country": city.get("country"),
                "admin1": city.get("admin1"),
                "latitude": city.get("latitude"),
                "longitude": city.get("longitude"),
                "timezone": city.get("timezone", "UTC")
            })

        return jsonify({
            "query": city_name,
            "total_results": len(cities),
            "cities": cities
        })

    except requests.exceptions.RequestException as e:

        return jsonify({
            "error": "City search service unavailable.",
            "details": str(e)
        }), 502

    except Exception as e:

        print("City search error:", str(e))

        return jsonify({
            "error": "Unable to search cities.",
            "details": str(e)
        }), 500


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
            params={"overview": "full", "geometries": "geojson", "steps": "false"},
            timeout=20,
        )
        response.raise_for_status()
        data = response.json()
        routes = data.get("routes", [])
        if data.get("code") != "Ok" or not routes:
            return jsonify({"error": "No driving route was found."}), 404

        route = routes[0]
        distance_meters = route["distance"]
        osrm_duration_seconds = route["duration"]
        if distance_meters < 30000:
            baseline_speed_kmh = 30
        elif distance_meters < 100000:
            baseline_speed_kmh = 45
        else:
            baseline_speed_kmh = 55
        regional_duration_seconds = (
            distance_meters / (baseline_speed_kmh * 1000 / 3600)
        )

        return jsonify({
            "distance_meters": distance_meters,
            "duration_seconds": round(
                max(osrm_duration_seconds, regional_duration_seconds)
            ),
            "geometry": route["geometry"]["coordinates"],
            "data_source": "OpenStreetMap via OSRM",
            "duration_basis": (
                "Distance-based road-speed estimate; live traffic is not included."
            ),
        })
    except requests.exceptions.RequestException as e:
        return jsonify({
            "error": "Route service unavailable.",
            "details": str(e),
        }), 502


# =====================================
# CURRENT AQI
# =====================================

@app.route("/api/current")
def current_aqi():

    try:

        latitude = request.args.get(
            "latitude", default=LATITUDE, type=float
        )

        longitude = request.args.get(
            "longitude", default=LONGITUDE, type=float
        )

        timezone = request.args.get(
            "timezone", default=TIMEZONE
        )

        city = request.args.get(
            "city", default="Bengaluru"
        )

        if not (-90 <= latitude <= 90):
            return jsonify({
                "error": "Invalid latitude."
            }), 400

        if not (-180 <= longitude <= 180):
            return jsonify({
                "error": "Invalid longitude."
            }), 400

        pd.Timestamp.now(tz=timezone)

        recent = fetch_live_data(
            latitude,
            longitude,
            timezone
        )

        latest = recent.iloc[-1]

        if pd.isna(latest["us_aqi"]):
            raise ValueError(
                "Latest US AQI measurement is unavailable."
            )

        aqi = float(latest["us_aqi"])

        category_info = get_aqi_category(aqi)

        pollutants = {}

        for col in POLLUTANTS:
            pollutants[col] = round(
                float(latest[col]), 2
            )

        return jsonify({

            "city": city,

            "latitude": latitude,

            "longitude": longitude,

            "timezone": timezone,

            "timestamp": latest["time"].isoformat(),

            "us_aqi": round(aqi, 2),

            "category": category_info["category"],

            "health_message": category_info["health_message"],

            "recommendation": category_info["recommendation"],

            "pollutants": pollutants,

            "data_source": "Open-Meteo"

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

        recent = fetch_live_data()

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

            "city": "Bengaluru",

            "model": "Tuned Extra Trees",

            "data_source": "Open-Meteo",

            "observations_used": len(recent),

            "features_used": len(FEATURES),

            "forecast_hours": len(results),

            "last_observation": (
                recent["time"].iloc[-1].isoformat()
            ),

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

        filtered = history_data.copy()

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

            filtered = filtered[
                filtered["time"] >= start
            ]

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

            filtered = filtered[
                filtered["time"] < end_exclusive
            ]

        if start_date and end_date and start > end:
            return jsonify({
                "error": "start_date cannot be after end_date."
            }), 400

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
                    round(float(row["european_aqi"]), 2)
                    if pd.notna(row["european_aqi"])
                    else None
                )

            })

        return jsonify({

            "city": "Bengaluru",

            "data_source": "Historical Open-Meteo dataset",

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

        filtered = history_data.copy()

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

            filtered = filtered[filtered["time"] >= start]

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
            filtered = filtered[
                filtered["time"] < end_exclusive
            ]

        if start_date and end_date and start > end:
            return jsonify({
                "error": "start_date cannot be after end_date."
            }), 400

        filtered = filtered.dropna(subset=["us_aqi"]).copy()

        if filtered.empty:
            return jsonify({
                "city": "Bengaluru",
                "data_source": "Historical Open-Meteo dataset",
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
            "city": "Bengaluru",
            "data_source": "Historical Open-Meteo dataset",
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

@app.route("/api/recommendations", methods=["GET", "POST"])
def health_recommendations():

    try:

        if request.method == "POST":
            data = request.get_json(silent=True) or {}
        else:
            data = request.args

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
            "indoor"
        ]

        if activity not in allowed_activities:
            return jsonify({
                "error": "Invalid activity.",
                "allowed_activities": allowed_activities
            }), 400

        recent = fetch_live_data()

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

        # Health profile inputs
        age_group = data.get("age_group", "18_60")

        sensitivity = data.get(
            "respiratory_sensitivity",
            "none"
        )

        activity_level = data.get(
            "activity_level",
            "moderate"
        )

        # Validate health profile
        if age_group not in [
            "under_18",
            "18_60",
            "above_60"
        ]:
            return jsonify({
                "error": "Invalid age group."
            }), 400

        if sensitivity not in [
            "none",
            "asthma",
            "allergies"
        ]:
            return jsonify({
                "error": "Invalid respiratory sensitivity."
            }), 400

        if activity_level not in [
            "low",
            "moderate",
            "high"
        ]:
            return jsonify({
                "error": "Invalid activity level."
            }), 400

        raw_duration = data.get("duration_minutes", 30)
        try:
            numeric_duration = float(raw_duration)
        except (TypeError, ValueError):
            return jsonify({
                "error": "duration_minutes must be a whole number between 1 and 1440."
            }), 400
        if (
            isinstance(raw_duration, bool)
            or not np.isfinite(numeric_duration)
            or not numeric_duration.is_integer()
            or not 1 <= numeric_duration <= 1440
        ):
            return jsonify({
                "error": "duration_minutes must be a whole number between 1 and 1440."
            }), 400
        duration_minutes = int(numeric_duration)

        activity_info = get_activity_recommendation(
            aqi,
            activity,
            age_group,
            sensitivity,
            activity_level,
            duration_minutes,
        )

        return jsonify({

            "city": "Bengaluru",

            "timestamp": latest["time"].isoformat(),

            "current_us_aqi": round(aqi, 2),

            "aqi_category": category_info["category"],

            "activity": activity,

            "activity_duration_minutes": duration_minutes,

            "alert": activity_info["alert"],

            "health_message": category_info["health_message"],

            "activity_suggestion": activity_info["activity_suggestion"],

            "recommendations": activity_info["recommendations"],

            "recommended_aqi_threshold": activity_info[
                "recommended_aqi_threshold"
            ],

            "health_profile_applied": {
                "age_group": age_group,
                "respiratory_sensitivity": sensitivity,
                "activity_level": activity_level
            },

            "data_source": "Open-Meteo",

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

        answer = generate_answer(question, location_context=location_context)

        return jsonify({
            "question": question,
            "answer": answer,
            "system": "AIGuard RAG",
            "status": "success"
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

        recent = fetch_live_data()

        latest = recent.iloc[-1]

        pollutants = {
            "pm2_5": float(latest["pm2_5"]),
            "pm10": float(latest["pm10"])
        }

        result = calculate_exposure(
            pollutants,
            duration_minutes
        )

        return jsonify({

            "city": "Bengaluru",

            "timestamp": latest["time"].isoformat(),

            "data_source": "Open-Meteo",

            "assessment_type": "Current measured pollutant concentrations",

            **result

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

        data = request.get_json(silent=True)

        if not data:
            return jsonify({
                "error": "Request body is required."
            }), 400

        required_fields = [
            "age_group",
            "respiratory_sensitivity",
            "activity_level",
            "exposure_hours"
        ]

        missing_fields = [
            field for field in required_fields
            if field not in data
        ]

        if missing_fields:
            return jsonify({
                "error": "Missing required fields.",
                "missing_fields": missing_fields
            }), 400

        age_group = data["age_group"]

        respiratory_sensitivity = data["respiratory_sensitivity"]

        activity_level = data["activity_level"]

        exposure_hours = float(data["exposure_hours"])

        live_data = fetch_live_data()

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

        result = assess_health_risk(
            aqi=aqi,
            age_group=age_group,
            respiratory_sensitivity=respiratory_sensitivity,
            activity_level=activity_level,
            exposure_hours=exposure_hours
        )

        return jsonify({

            "city": "Bengaluru",

            "timestamp": latest["time"].isoformat(),

            "current_aqi": aqi,

            "health_risk": result

        }), 200

    except (ValueError, TypeError) as e:

        return jsonify({
            "error": str(e)
        }), 400

    except requests.exceptions.RequestException as e:

        return jsonify({
            "error": "Unable to retrieve current air quality.",
            "details": str(e)
        }), 502

    except Exception as e:

        print("Health risk error:", str(e))

        return jsonify({
            "error": "Unable to calculate health risk."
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
