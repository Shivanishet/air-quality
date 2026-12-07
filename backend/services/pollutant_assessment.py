POLLUTANT_PROFILES = {
    "pm2_5": {
        "name": "PM2.5",
        "full_name": "Fine particulate matter",
        "description": "Tiny particles that can travel deep into your lungs.",
        "health": "Fine particles can irritate airways and may matter more to people with heart or lung conditions.",
        "recommendation": "Shorten prolonged outdoor activity and consider a suitably fitted respirator near known smoke or dust.",
        "unit": "ug/m3",
        "display_unit": "µg/m³",
        "averaging_period": "24-hour rolling average",
        "standard": "US EPA PM2.5 AQI 24-hour breakpoints",
        "breakpoints": ((9.0, "Low"), (35.4, "Moderate"), (55.4, "High"), (float("inf"), "Very High")),
    },
    "pm10": {
        "name": "PM10",
        "full_name": "Coarse particulate matter",
        "description": "Airborne particles such as dust that can irritate your respiratory system.",
        "health": "Dust and coarse particles can irritate the nose, throat, and airways.",
        "recommendation": "Reduce dusty outdoor activity and keep windows closed if dust or windblown particles are noticeable.",
        "unit": "ug/m3",
        "display_unit": "µg/m³",
        "averaging_period": "24-hour rolling average",
        "standard": "US EPA PM10 AQI 24-hour breakpoints",
        "breakpoints": ((54.0, "Low"), (154.0, "Moderate"), (254.0, "High"), (float("inf"), "Very High")),
    },
    "nitrogen_dioxide": {
        "name": "NO2",
        "full_name": "Nitrogen dioxide",
        "description": "A gas commonly released by vehicle exhaust and fuel combustion.",
        "health": "Nitrogen dioxide can irritate airways, especially during traffic exposure.",
        "recommendation": "Avoid prolonged activity beside busy roads and consider quieter routes.",
        "unit": "ug/m3",
        "display_unit": "µg/m³",
        "averaging_period": "1-hour concentration",
        "standard": "US EPA NO2 AQI 1-hour breakpoints",
        "breakpoints": ((99.64, "Low"), (188.0, "Moderate"), (676.8, "High"), (1220.12, "Very High"), (float("inf"), "Very High")),
    },
    "sulphur_dioxide": {
        "name": "SO2",
        "full_name": "Sulphur dioxide",
        "description": "A gas produced mainly by burning sulfur-containing fuels.",
        "health": "Sulphur dioxide can irritate the eyes and breathing passages, particularly for people with asthma.",
        "recommendation": "Avoid prolonged exposure near industrial emissions and follow local air-quality alerts.",
        "unit": "ug/m3",
        "display_unit": "µg/m³",
        "averaging_period": "1-hour concentration",
        "standard": "US EPA SO2 AQI 1-hour breakpoints",
        "breakpoints": ((91.7, "Low"), (196.5, "Moderate"), (484.7, "High"), (796.48, "Very High"), (float("inf"), "Very High")),
    },
    "carbon_monoxide": {
        "name": "CO",
        "full_name": "Carbon monoxide",
        "description": "A harmful gas produced by incomplete burning of fuels.",
        "health": "High carbon-monoxide exposure reduces oxygen delivery in the body and needs immediate attention.",
        "recommendation": "Do not rely on outdoor readings for indoor safety. If a detector alarms, move outside and call emergency services.",
        "unit": "ug/m3",
        "display_unit": "µg/m³",
        "averaging_period": "8-hour rolling average",
        "standard": "US EPA CO AQI 8-hour breakpoints",
        "breakpoints": ((5038.0, "Low"), (10763.0, "Moderate"), (14195.0, "High"), (17625.0, "Very High"), (float("inf"), "Very High")),
    },
    "ozone": {
        "name": "O3",
        "full_name": "Ground-level ozone",
        "description": "Ground-level ozone that can irritate your lungs, especially during outdoor activity.",
        "health": "Ozone can irritate the lungs and may become more concerning during prolonged outdoor exertion.",
        "recommendation": "Schedule strenuous outdoor activity for a lower-ozone time, often in the cooler morning hours.",
        "unit": "ug/m3",
        "display_unit": "µg/m³",
        "averaging_period": "8-hour rolling average",
        "standard": "US EPA O3 AQI 8-hour breakpoints",
        "breakpoints": ((106.1, "Low"), (137.2, "Moderate"), (166.6, "High"), (205.8, "Very High"), (float("inf"), "Very High")),
    },
}


def _severity(value, breakpoints):
    for threshold, level in breakpoints:
        if value <= threshold:
            return level
    return "Very High"


def build_pollutant_assessment(key, value, recent=None):
    profile = POLLUTANT_PROFILES.get(key)
    if profile is None:
        return None

    try:
        raw_value = float(value)
    except (TypeError, ValueError):
        raw_value = None

    assessment = {
        "key": key,
        "name": profile["name"],
        "full_name": profile["full_name"],
        "measured_value": raw_value,
        "unit": profile["display_unit"],
        "description": profile["description"],
        "health_implications": profile["health"],
        "recommendation": profile["recommendation"],
        "averaging_period": profile["averaging_period"],
        "standard": profile["standard"],
    }

    if raw_value is None:
        assessment.update({
            "level": "Assessment unavailable",
            "reason": "The pollutant measurement is missing.",
            "severity": "unavailable",
        })
        return assessment

    assessment.update({
        "level": _severity(raw_value, profile["breakpoints"]),
        "severity": _severity(raw_value, profile["breakpoints"]).lower().replace(" ", "_"),
        "reason": f"Assessed using {profile['standard']} and the displayed {profile['averaging_period'].lower()}.",
    })
    return assessment


def build_live_pollutant_assessments(recent):
    assessments = {}
    if recent is None or recent.empty:
        return assessments

    windows = {
        "pm2_5": 24,
        "pm10": 24,
        "nitrogen_dioxide": 1,
        "sulphur_dioxide": 1,
        "carbon_monoxide": 8,
        "ozone": 8,
    }

    for key, hours in windows.items():
        if key not in recent.columns:
            assessments[key] = build_pollutant_assessment(key, None)
            continue

        series = recent[key].dropna()
        if len(series) < hours:
            assessments[key] = build_pollutant_assessment(key, None)
            assessments[key]["reason"] = (
                f"Assessment unavailable: {hours} hours of compatible measurements were not available."
            )
            continue

        window = series.tail(hours)
        if key in {"pm2_5", "pm10"}:
            assessment_value = float(window.mean())
        elif key in {"carbon_monoxide", "ozone"}:
            assessment_value = float(window.mean())
        else:
            assessment_value = float(window.iloc[-1])

        assessment = build_pollutant_assessment(key, assessment_value)
        assessment["measured_value"] = float(recent[key].iloc[-1])
        assessment["assessment_value"] = assessment_value
        assessments[key] = assessment

    return assessments
