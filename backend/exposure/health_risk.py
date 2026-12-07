
def assess_health_risk(
    aqi,
    age_group,
    respiratory_sensitivity,
    activity_level,
    exposure_hours,
    exact_age=None,
    respiratory_conditions=None,
    occupation=None,
    commute_minutes=None,
    outdoor_exposure_minutes=None,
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
        "unknown", "none", "asthma", "allergies"
    ]:
        raise ValueError("Invalid respiratory sensitivity.")

    if activity_level not in [
        "low", "moderate", "high"
    ]:
        raise ValueError("Invalid activity level.")

    if not 0 <= exposure_hours <= 24:
        raise ValueError("Exposure hours must be between 0 and 24.")
    if exact_age is not None and not isinstance(exact_age, bool):
        if not isinstance(exact_age, int) or not 1 <= exact_age <= 120:
            raise ValueError("Exact age must be between 1 and 120.")
    if respiratory_conditions is not None:
        if not isinstance(respiratory_conditions, list):
            raise ValueError("Invalid respiratory conditions.")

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

    if exact_age is not None and (exact_age < 18 or exact_age >= 65):
        risk_score += 5
    if respiratory_conditions:
        if "copd" in respiratory_conditions or "asthma" in respiratory_conditions:
            risk_score += 10
        elif "allergies" in respiratory_conditions or "other" in respiratory_conditions:
            risk_score += 5

    # Activity and exposure
    activity_points = {
        "low": 0,
        "moderate": 5,
        "high": 10
    }

    risk_score += activity_points[activity_level]
    risk_score += min(exposure_hours * 2, 20)
    if occupation in ["outdoor", "mixed"]:
        risk_score += 3
    if commute_minutes is not None:
        risk_score += min(commute_minutes // 30, 3)
    if outdoor_exposure_minutes is not None:
        risk_score += min(outdoor_exposure_minutes // 120, 3)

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
