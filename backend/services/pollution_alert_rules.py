import math

from services.personalization_engine import _aqi_category


DEFAULT_AQI_THRESHOLD = 100
DEFAULT_POLLUTANT_THRESHOLDS = {
    "pm2_5": 15,
    "pm10": 45,
    "carbon_monoxide": 4000,
    "nitrogen_dioxide": 25,
    "sulphur_dioxide": 40,
    "ozone": 100,
}
POLLUTANT_DETAILS = {
    "pm2_5": ("PM2.5", "µg/m³"),
    "pm10": ("PM10", "µg/m³"),
    "carbon_monoxide": ("Carbon monoxide", "µg/m³"),
    "nitrogen_dioxide": ("Nitrogen dioxide", "µg/m³"),
    "sulphur_dioxide": ("Sulphur dioxide", "µg/m³"),
    "ozone": ("Ozone", "µg/m³"),
}
DEFAULT_EMAIL_ALERT_PREFERENCES = {
    "aqi": {"enabled": True, "threshold": DEFAULT_AQI_THRESHOLD},
    "pollutants": {
        key: {"enabled": True, "threshold": threshold}
        for key, threshold in DEFAULT_POLLUTANT_THRESHOLDS.items()
    },
}


def _valid_threshold(value, maximum):
    if isinstance(value, bool):
        return False
    try:
        numeric = float(value)
    except (TypeError, ValueError):
        return False
    return math.isfinite(numeric) and 0 <= numeric <= maximum


def normalize_email_alert_preferences(value):
    if not isinstance(value, dict) or set(value) != {"aqi", "pollutants"}:
        return None

    aqi = value["aqi"]
    pollutants = value["pollutants"]
    if (
        not isinstance(aqi, dict)
        or set(aqi) != {"enabled", "threshold"}
        or not isinstance(aqi["enabled"], bool)
        or not _valid_threshold(aqi["threshold"], 500)
        or not isinstance(pollutants, dict)
        or set(pollutants) != set(DEFAULT_POLLUTANT_THRESHOLDS)
    ):
        return None

    normalized_pollutants = {}
    for key, setting in pollutants.items():
        if (
            not isinstance(setting, dict)
            or set(setting) != {"enabled", "threshold"}
            or not isinstance(setting["enabled"], bool)
            or not _valid_threshold(setting["threshold"], 100000)
        ):
            return None
        normalized_pollutants[key] = {
            "enabled": setting["enabled"],
            "threshold": float(setting["threshold"]),
        }

    return {
        "aqi": {
            "enabled": aqi["enabled"],
            "threshold": float(aqi["threshold"]),
        },
        "pollutants": normalized_pollutants,
    }


def evaluate_email_alerts(reading, preferences):
    alerts = []
    aqi_preferences = preferences["aqi"]
    aqi = reading.get("us_aqi")
    if (
        aqi_preferences["enabled"]
        and _valid_threshold(aqi, 1000)
        and float(aqi) > aqi_preferences["threshold"]
    ):
        category = _aqi_category(float(aqi))
        alerts.append({
            "id": "aqi-threshold",
            "title": f"AQI alert: {category} air quality",
            "metric": "US AQI",
            "value": float(aqi),
            "unit": "AQI",
            "threshold": aqi_preferences["threshold"],
            "reason": (
                f"The current US AQI of {float(aqi):.0f} is above your "
                f"configured threshold of {aqi_preferences['threshold']:g}."
            ),
            "precaution": (
                "Reduce prolonged or intense outdoor exertion and follow "
                "local guidance."
                if float(aqi) <= 200
                else "Avoid prolonged outdoor exertion and follow official "
                "local guidance."
            ),
            "category": category,
        })

    pollutants = reading.get("pollutants")
    if not isinstance(pollutants, dict):
        pollutants = {}
    for key, setting in preferences["pollutants"].items():
        measured = pollutants.get(key)
        if (
            not setting["enabled"]
            or not _valid_threshold(measured, 1000000)
            or float(measured) <= setting["threshold"]
        ):
            continue
        label, unit = POLLUTANT_DETAILS[key]
        alerts.append({
            "id": f"pollutant-{key}",
            "title": f"{label} threshold exceeded",
            "metric": label,
            "value": float(measured),
            "unit": unit,
            "threshold": setting["threshold"],
            "reason": (
                f"The current model-estimated {label} concentration of "
                f"{float(measured):.2f} {unit} is above your configured "
                f"threshold of {setting['threshold']:g} {unit}."
            ),
            "precaution": (
                "Consider limiting prolonged outdoor exposure and follow "
                "local air-quality guidance."
            ),
            "category": None,
        })
    return alerts
