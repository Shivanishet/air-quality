
def assess_health_risk(
    aqi,
    age_group,
    respiratory_sensitivity,
    activity_level,
    exposure_hours
):
    """
    Estimate personalized pollution risk using AQI
    and user-provided exposure characteristics.
    """

    if not 0 <= aqi <= 500:
        raise ValueError("AQI must be between 0 and 500.")

    if age_group not in ["under_18", "18_60", "above_60"]:
        raise ValueError("Invalid age group.")

    if respiratory_sensitivity not in [
        "none", "asthma", "allergies"
    ]:
        raise ValueError("Invalid respiratory sensitivity.")

    if activity_level not in [
        "low", "moderate", "high"
    ]:
        raise ValueError("Invalid activity level.")

    if not 0 <= exposure_hours <= 24:
        raise ValueError("Exposure hours must be between 0 and 24.")

    risk_score = 0

    # AQI contribution
    if aqi <= 50:
        risk_score += 5
    elif aqi <= 100:
        risk_score += 15
    elif aqi <= 150:
        risk_score += 30
    elif aqi <= 200:
        risk_score += 45
    elif aqi <= 300:
        risk_score += 60
    else:
        risk_score += 70

    # Personal sensitivity
    if age_group in ["under_18", "above_60"]:
        risk_score += 10

    if respiratory_sensitivity == "asthma":
        risk_score += 15
    elif respiratory_sensitivity == "allergies":
        risk_score += 8

    # Activity and exposure
    activity_points = {
        "low": 0,
        "moderate": 5,
        "high": 10
    }

    risk_score += activity_points[activity_level]
    risk_score += min(exposure_hours * 2, 20)

    risk_score = min(round(risk_score), 100)

    if risk_score <= 25:
        risk_level = "Low"
        precautions = [
            "Normal outdoor activities are generally reasonable.",
            "Continue monitoring local air quality."
        ]
    elif risk_score <= 50:
        risk_level = "Moderate"
        precautions = [
            "Limit prolonged outdoor exposure.",
            "Take breaks during outdoor activities."
        ]
    elif risk_score <= 75:
        risk_level = "High"
        precautions = [
            "Reduce strenuous outdoor activities.",
            "Consider a well-fitted mask outdoors.",
            "Keep windows closed when outdoor air is polluted."
        ]
    else:
        risk_level = "Very High"
        precautions = [
            "Avoid strenuous outdoor activities.",
            "Stay indoors in cleaner air where possible.",
            "Use appropriate air filtration if available.",
            "Seek medical advice if you experience symptoms."
        ]

    return {
        "risk_score": risk_score,
        "risk_level": risk_level,
        "precautions": precautions
    }
