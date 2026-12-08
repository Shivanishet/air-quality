"""Profile-aware, non-diagnostic air-quality guidance."""

import re


_REQUIRED_PROFILE_FIELDS = {
    "full_name": "Full name",
    "exact_age": "Exact age",
    "main_location": "Main location",
}
_OPTIONAL_PROFILE_FIELDS = (
    "gender",
    "gender_description",
    "preferred_language",
    "preferred_language_other",
    "health_conditions",
    "other_health_conditions",
    "other_respiratory_sensitivity",
    "sensitivities",
    "other_sensitivities",
    "symptoms",
    "other_symptoms",
    "symptom_frequency",
    "symptom_severity",
    "symptom_triggers",
    "symptom_context",
    "reaction_aqi",
    "previous_reactions",
    "medications",
    "health_precautions",
    "activity_restrictions",
    "occupation",
    "occupation_title",
    "activity_level",
    "outdoor_activities",
    "outdoor_exposure_minutes",
    "exposure_hours",
    "commute_type",
    "commute_minutes",
    "commute_times",
    "exercise_times",
    "usual_wake_time",
    "usual_sleep_time",
    "locations",
    "environment",
    "protection",
    "family_profiles",
    "preferences",
)
_ACTIVITY_CHARACTERISTICS = {
    "walking": {
        "label": "Walking",
        "setting": "outdoor",
        "intensity": "light-to-moderate",
        "consideration": "Walking is usually lower intensity than running, but pace, route, and duration affect exposure.",
        "advice": "For walking, choose a comfortable pace and a route away from busy roads or visible dust when practical.",
    },
    "running": {
        "label": "Running",
        "setting": "outdoor",
        "intensity": "vigorous",
        "consideration": "Running is sustained exertion that can increase breathing rate and outdoor pollutant intake.",
        "advice": "For running, reduce pace or duration, or move indoors when public guidance advises reducing intense outdoor exertion.",
    },
    "cycling": {
        "label": "Cycling",
        "setting": "outdoor",
        "intensity": "moderate-to-vigorous",
        "consideration": "Cycling can involve sustained exertion and roadside exposure.",
        "advice": "For cycling, prefer routes away from busy roads and reduce outdoor exertion when public guidance advises it.",
    },
    "jogging": {
        "label": "Jogging",
        "setting": "outdoor",
        "intensity": "moderate-to-vigorous",
        "consideration": "Jogging is sustained aerobic exertion that can increase breathing rate.",
        "advice": "For jogging, reduce pace or duration, or use an indoor alternative when public guidance advises reducing intense outdoor exertion.",
    },
    "outdoor_exercise": {
        "label": "Outdoor Exercise",
        "setting": "outdoor",
        "intensity": "varies",
        "consideration": "Outdoor exercise intensity varies; sustained exertion can increase breathing rate and exposure.",
        "advice": "For outdoor exercise, reduce intensity or shorten strenuous sessions when public guidance advises reducing outdoor exertion.",
    },
    "outdoor_work": {
        "label": "Outdoor Work",
        "setting": "outdoor",
        "intensity": "varies",
        "consideration": "Outdoor work can involve prolonged exposure, even when exertion varies.",
        "advice": "For outdoor work, use cleaner-air breaks where practical and follow workplace air-quality guidance.",
    },
    "indoor": {
        "label": "Indoor Activities",
        "setting": "indoor",
        "intensity": "varies",
        "consideration": "Outdoor AQI does not measure indoor air; indoor conditions may differ.",
        "advice": "For indoor activities, consider indoor sources and ventilation; outdoor AQI cannot identify a safer indoor time.",
    },
}
_CUSTOM_ACTIVITY_INTENSITIES = {"light", "moderate", "vigorous"}
_CUSTOM_ACTIVITY_SETTINGS = {"indoor", "outdoor"}
_GENERAL_AQI_PLANNING_BOUNDARY = 100
_SENSITIVE_AQI_PLANNING_BOUNDARY = 50
_RESPIRATORY = {
    "asthma",
    "copd",
    "chronic_bronchitis",
    "allergic_rhinitis",
    "sinusitis",
}
_CARDIOVASCULAR = {"heart_disease", "high_blood_pressure"}
_AQI_CATEGORIES = (
    (50, "Good"),
    (100, "Moderate"),
    (150, "Unhealthy for Sensitive Groups"),
    (200, "Unhealthy"),
    (300, "Very Unhealthy"),
    (float("inf"), "Hazardous"),
)
_POLLUTANT_REFERENCE_LEVELS = {
    "pm2_5": ("PM2.5", 15, "µg/m³"),
    "pm10": ("PM10", 45, "µg/m³"),
    "carbon_monoxide": ("Carbon monoxide", 4000, "µg/m³"),
    "nitrogen_dioxide": ("Nitrogen dioxide", 25, "µg/m³"),
    "sulphur_dioxide": ("Sulphur dioxide", 40, "µg/m³"),
    "ozone": ("Ozone", 100, "µg/m³"),
}
_HOUSEHOLD_BURNING_SOURCES = {
    "mosquito_coil", "incense", "camphor", "tobacco_smoke", "candles",
}


def _is_present(value):
    if isinstance(value, str):
        return bool(value.strip())
    if isinstance(value, (list, tuple, set)):
        return any(_is_present(item) for item in value)
    if isinstance(value, dict):
        return any(_is_present(item) for item in value.values())
    return value is not None


def get_profile_completion(profile):
    """Return essential identity completion and optional health-answer states."""
    profile = profile if isinstance(profile, dict) else {}
    missing = []

    for field, label in _REQUIRED_PROFILE_FIELDS.items():
        value = profile.get(field)
        if field == "main_location":
            value = value.get("name") if isinstance(value, dict) else value
        if not _is_present(value):
            missing.append(label)
    age = profile.get("exact_age")
    if isinstance(age, bool) or not isinstance(age, int) or not 1 <= age <= 120:
        if "Exact age" not in missing:
            missing.append("Exact age")

    health_conditions = profile.get("health_conditions")
    health_conditions = health_conditions if isinstance(health_conditions, dict) else {}
    health_answers = {
        "health_conditions": {
            key: _answer_state(health_conditions.get(key))
            for key in (
                "respiratory",
                "skin",
                "eye_nose_throat",
                "cardiovascular",
                "other",
            )
        },
        "sensitivities": _answer_state(profile.get("sensitivities")),
        "symptoms": _answer_state(profile.get("symptoms")),
    }

    completed_optional = sum(
        _is_present(profile.get(field))
        for field in _OPTIONAL_PROFILE_FIELDS
    )
    if (
        not _is_present(profile.get("health_conditions"))
        and (
            _is_present(profile.get("respiratory_conditions"))
            or profile.get("respiratory_sensitivity")
            in ("none", "asthma", "allergies")
        )
    ):
        completed_optional += 1

    return {
        "essential_complete": not missing,
        "essential_missing": missing,
        "optional_completion_percent": round(
            completed_optional * 100 / len(_OPTIONAL_PROFILE_FIELDS)
        ),
        "optional_fields_completed": completed_optional,
        "optional_fields_total": len(_OPTIONAL_PROFILE_FIELDS),
        "health_answer_states": health_answers,
    }


def _answer_state(value):
    if not isinstance(value, (list, tuple, set)) or not value:
        return "not_provided"
    values = set(value)
    if values == {"none"}:
        return "explicit_none"
    if "none" in values:
        return "invalid_mixed_none"
    return "reported"


def _profile_is_ready(profile):
    return get_profile_completion(profile)["essential_complete"]


def _profile_facts(profile):
    conditions = profile.get("health_conditions") or {}
    if not isinstance(conditions, dict):
        conditions = {}
    respiratory = set(conditions.get("respiratory") or [])
    cardiovascular = set(conditions.get("cardiovascular") or [])
    skin = set(conditions.get("skin") or [])
    other_conditions = set(conditions.get("other") or [])
    sensitivities = set(profile.get("sensitivities") or [])
    symptoms = set(profile.get("symptoms") or [])
    exact_age = profile.get("exact_age")
    return {
        "respiratory": respiratory - {"none"},
        "cardiovascular": cardiovascular - {"none"},
        "skin": skin - {"none"},
        "other_conditions": other_conditions - {"none"},
        "sensitivities": sensitivities - {"none"},
        "symptoms": symptoms - {"none"},
        "exact_age": exact_age if isinstance(exact_age, int) and not isinstance(exact_age, bool) else None,
    }


def _sensitive_profile(facts):
    age = facts["exact_age"]
    return (
        bool(facts["respiratory"] & _RESPIRATORY)
        or bool(facts["cardiovascular"] & _CARDIOVASCULAR)
        or age is not None and (age < 18 or age >= 65)
    )


def _has_profile_guidance(profile):
    facts = _profile_facts(profile)
    if (
        _sensitive_profile(facts)
        or facts["sensitivities"]
        or facts["symptoms"]
    ):
        return True

    activity_level = profile.get("activity_level")
    occupation = profile.get("occupation")
    commute_type = profile.get("commute_type")
    protection = profile.get("protection") or {}
    if not isinstance(protection, dict):
        protection = {}
    return (
        activity_level in {"low", "high"}
        or occupation in {"outdoor", "mixed"}
        or commute_type in {"walking", "cycling"}
        or protection.get("n95_usage") in {"regularly", "sometimes"}
    )


def get_activity_aqi_threshold(
    activity,
    profile=None,
    duration_minutes=30,
    custom_activity_intensity=None,
    custom_activity_setting=None,
):
    """Return a public AQI-category planning reference, never a medical cutoff."""
    if activity == "custom":
        if (
            custom_activity_intensity not in _CUSTOM_ACTIVITY_INTENSITIES
            or custom_activity_setting not in _CUSTOM_ACTIVITY_SETTINGS
        ):
            return None
        if custom_activity_setting == "indoor":
            return None
    elif activity not in _ACTIVITY_CHARACTERISTICS:
        raise ValueError(f"Unsupported activity: {activity}")
    elif _ACTIVITY_CHARACTERISTICS[activity]["setting"] == "indoor":
        return None

    profile = profile if isinstance(profile, dict) else {}
    facts = _profile_facts(profile)
    return (
        _SENSITIVE_AQI_PLANNING_BOUNDARY
        if _sensitive_profile(facts)
        else _GENERAL_AQI_PLANNING_BOUNDARY
    )


def _aqi_category(aqi):
    for upper_bound, label in _AQI_CATEGORIES:
        if aqi <= upper_bound:
            return label
    return "Hazardous"


def build_activity_guidance(
    aqi,
    activity="walking",
    duration_minutes: float = 30,
    profile=None,
    pollutants=None,
    custom_activity_name=None,
    custom_activity_intensity=None,
    custom_activity_setting=None,
):
    profile = profile if isinstance(profile, dict) else {}
    pollutants = pollutants if isinstance(pollutants, dict) else {}
    is_custom_activity = activity == "custom"
    if activity not in _ACTIVITY_CHARACTERISTICS and not is_custom_activity:
        raise ValueError(f"Unsupported activity: {activity}")
    if is_custom_activity:
        if (
            not isinstance(custom_activity_name, str)
            or not custom_activity_name.strip()
            or len(custom_activity_name.strip()) > 80
        ):
            raise ValueError("A valid custom activity name is required.")
        custom_activity_name = custom_activity_name.strip()
        if (
            custom_activity_intensity is not None
            and custom_activity_intensity not in _CUSTOM_ACTIVITY_INTENSITIES
        ):
            raise ValueError("A valid custom activity intensity is required.")
        if (
            custom_activity_setting is not None
            and custom_activity_setting not in _CUSTOM_ACTIVITY_SETTINGS
        ):
            raise ValueError("A valid custom activity setting is required.")

    category = _aqi_category(float(aqi))
    activity_characteristics = (
        {
            "label": custom_activity_name,
            "setting": custom_activity_setting,
            "intensity": custom_activity_intensity,
            "consideration": (
                "The activity name alone does not establish its setting or exertion."
            ),
            "advice": (
                "For this custom outdoor activity, adjust the pace or duration "
                "to its selected intensity when public guidance advises reducing "
                "outdoor exertion."
            ),
        }
        if is_custom_activity
        else _ACTIVITY_CHARACTERISTICS[activity]
    )
    threshold = get_activity_aqi_threshold(
        activity,
        profile,
        duration_minutes,
        custom_activity_intensity,
        custom_activity_setting,
    )
    if activity_characteristics["setting"] == "indoor":
        recommendations = [
            "Outdoor AQI does not measure indoor air; indoor conditions may differ.",
            activity_characteristics["advice"]
            if not is_custom_activity
            else f"For {custom_activity_name}, check indoor sources and ventilation; outdoor AQI cannot assess indoor air.",
        ]
    elif activity_characteristics["setting"] is None:
        recommendations = [
            "The AQI is an outdoor estimate; provide the custom activity's setting and intensity before using it for an activity-specific assessment."
        ]
    elif aqi <= 50:
        recommendations = [
            "Air quality is suitable for usual outdoor activities for most people.",
            "Continue monitoring local air quality.",
        ]
    elif aqi <= 100:
        recommendations = [
            "Most people can continue usual activities; unusually sensitive people may wish to reduce prolonged or intense exertion.",
            "Consider local conditions and how you feel during extended outdoor activity.",
        ]
    elif aqi <= 150:
        recommendations = [
            "People who may be more sensitive should reduce prolonged or intense outdoor exertion.",
            "Consider breaks or an indoor alternative for strenuous activity.",
        ]
    elif aqi <= 200:
        recommendations = [
            "Reduce prolonged or intense outdoor exertion.",
            "Consider an indoor alternative and follow local public-health guidance.",
        ]
    elif aqi <= 300:
        recommendations = [
            "Avoid prolonged outdoor exertion and follow local public-health guidance.",
            "Consider reducing time outdoors.",
        ]
    else:
        recommendations = [
            "Avoid outdoor exertion where possible and follow official local guidance.",
            "Reduce time outdoors.",
        ]

    activity_labels = {
        key: value["label"].lower()
        for key, value in _ACTIVITY_CHARACTERISTICS.items()
    }
    if is_custom_activity:
        if custom_activity_setting is None or custom_activity_intensity is None:
            activity_guidance = (
                f"{custom_activity_name} cannot be classified from its name alone; choose an indoor/outdoor setting and a "
                "light, moderate, or vigorous intensity before an AQI-based "
                "activity assessment can be made."
            )
        elif custom_activity_setting == "indoor":
            activity_guidance = (
                f"{custom_activity_name} is classified as a {custom_activity_intensity}-intensity "
                "indoor activity. Outdoor AQI cannot assess indoor air quality."
            )
        else:
            activity_guidance = (
                f"{custom_activity_name} is classified as a {custom_activity_intensity}-intensity "
                "outdoor activity. Consider its exertion and duration alongside "
                "the current outdoor AQI."
            )
    else:
        activity_guidance = activity_characteristics["consideration"]

    guidance_type = "personalized" if _has_profile_guidance(profile) else "general"
    reasons = []
    facts = _profile_facts(profile)
    completion = get_profile_completion(profile)
    age = facts["exact_age"]
    if age is not None and (age < 18 or age >= 65):
        reasons.append("Your exact age is within an age range that public-health guidance often identifies as potentially more sensitive.")
    if facts["respiratory"] & _RESPIRATORY:
        reasons.append("Your saved profile reports a respiratory condition.")
        if aqi > 50:
            recommendations.append(
                "Your profile reports a respiratory condition; consider a lower-intensity or indoor option during elevated AQI and follow your existing clinician-advised plan."
            )
    if facts["cardiovascular"] & _CARDIOVASCULAR:
        reasons.append("Your saved profile reports a cardiovascular condition.")
        if aqi > 50:
            recommendations.append(
                "Your profile reports a cardiovascular condition; consider a lower-intensity option during elevated AQI and follow your healthcare professional's advice."
            )

    measured_pm = any(
        isinstance(pollutants.get(key), (int, float))
        and not isinstance(pollutants.get(key), bool)
        for key in ("pm2_5", "pm10")
    )
    if facts["sensitivities"] & {"dust", "smoke"} and measured_pm:
        labels = sorted(facts["sensitivities"] & {"dust", "smoke"})
        reasons.append(
            f"Your profile reports {', '.join(labels)} sensitivity; particulate readings are available."
        )
        recommendations.append(
            "Your reported dust or smoke sensitivity may be relevant to particulate readings; choose a less exposed route if practical. These readings do not establish an individual reaction."
        )
    if "pollen" in facts["sensitivities"]:
        reasons.append("Your profile reports pollen sensitivity; pollen is not provided by this air-quality feed.")
    if facts["symptoms"] and aqi > 50:
        reasons.append("You have reported symptoms; the AQI and profile cannot determine their cause.")
        recommendations.append(
            "If symptoms occur, note their timing alongside local conditions and follow any existing healthcare advice."
        )
    if profile.get("occupation") in {"outdoor", "mixed"}:
        reasons.append("Your profile reports work that includes outdoor exposure.")
        recommendations.append(
            "Your work includes outdoor exposure; where practical, plan cleaner-air breaks and follow workplace safety guidance."
        )
    commute_type = profile.get("commute_type")
    commute_minutes = profile.get("commute_minutes")
    if commute_type in {"walking", "cycling"} and commute_minutes != 0:
        reasons.append("Your profile reports an active commute.")
        recommendations.append(
            "For an active commute, consider a route away from busy roads when practical."
        )
    if profile.get("activity_level") == "low":
        recommendations.append("Your activity level is set to low; keep effort comfortable and build intensity gradually.")
    elif profile.get("activity_level") == "high":
        recommendations.append("Higher exertion can increase breathing rate; consider reducing intensity when AQI rises.")

    protection = profile.get("protection") or {}
    if not isinstance(protection, dict):
        protection = {}
    if activity not in {"indoor", "custom"} and aqi > 50 and protection.get("n95_usage") in {
        "regularly", "sometimes",
    }:
        reasons.append("Your profile reports using an N95 respirator.")
        recommendations.append(
            "If you choose to wear an N95 respirator, follow its fit and use instructions. It can reduce particle exposure but does not remove all pollutant gases or replace reducing exposure."
        )

    if not completion["essential_complete"]:
        reasons.append(
            "Some essential profile details are missing; this guidance uses only information you have reported."
        )

    if (
        duration_minutes > 60
        and aqi > 50
        and activity_characteristics["setting"] == "outdoor"
    ):
        recommendations.append(
            (
                f"For a {duration_minutes}-minute {custom_activity_name} session, "
                "consider its setting and exertion and whether a shorter duration "
                "or cleaner-air breaks are practical."
                if is_custom_activity
                else f"This is a longer session ({duration_minutes} minutes of "
                f"{activity_labels[activity]}); consider shortening it or taking "
                "cleaner-air breaks when practical."
            )
        )
    if threshold is not None:
        if aqi > threshold:
            activity_guidance += (
                f" The current AQI is above the app's public-category planning reference of {threshold}; "
                "consider shortening, reducing intensity, or moving the activity indoors."
            )
        else:
            activity_guidance += (
                f" The current AQI is at or below the app's public-category planning reference of {threshold}; "
                "AQI alone cannot establish that an activity is completely safe."
            )
    if activity_characteristics["setting"] == "outdoor":
        recommendations.append(activity_characteristics["advice"])
    elif is_custom_activity and activity_characteristics["setting"] == "indoor":
        recommendations.append(
            f"For {custom_activity_name}, check indoor sources and ventilation; outdoor AQI cannot assess indoor air."
        )
    elif is_custom_activity and activity_characteristics["setting"] is None:
        recommendations.append(
            f"Choose an intensity and setting for {custom_activity_name} to receive a more specific assessment."
        )
    recommendations.append(
        f"This guidance is for {duration_minutes} minutes of "
        f"{custom_activity_name if is_custom_activity else activity_labels[activity]}."
    )

    return {
        "aqi_category": category,
        "guidance_type": guidance_type,
        "reasons": list(dict.fromkeys(reasons)),
        "alert": f"Air quality is {category.lower()}.",
        "activity_suggestion": activity_guidance,
        "activity_characteristics": {
            "setting": activity_characteristics["setting"],
            "intensity": activity_characteristics["intensity"],
            "exposure_consideration": activity_characteristics["consideration"],
        },
        "recommendations": list(dict.fromkeys(recommendations)),
        "recommended_aqi_threshold": threshold,
        "planning_boundary_note": (
            (
                "For outdoor activities, the general reference is the upper edge "
                "of the US EPA AQI Moderate category (100); profiles indicating "
                "greater sensitivity use the upper edge of Good (50). These are "
                "category references, not activity-specific or medical safety cutoffs."
            )
            if threshold is not None
            else (
                "Outdoor AQI cannot assess indoor air quality."
                if activity_characteristics["setting"] == "indoor"
                else "No AQI planning boundary is inferred until the custom activity setting and intensity are provided."
            )
        ),
        "measured_pollutants": {
            key: pollutants[key]
            for key in ("pm2_5", "pm10")
            if key in pollutants
        },
    }


def build_air_quality_alerts(aqi, pollutants=None, profile=None):
    pollutants = pollutants if isinstance(pollutants, dict) else {}
    profile = profile if isinstance(profile, dict) else {}
    completion = get_profile_completion(profile)
    alerts = []
    value = float(aqi)
    if value > 100:
        category = _aqi_category(value)
        alerts.append({
            "id": f"aqi-{category.lower().replace(' ', '-')}",
            "title": f"{category} air quality",
            "message": f"Current model-estimated outdoor AQI is {value:.0f} ({category}).",
            "advice": (
                "Reduce prolonged or intense outdoor exertion and follow local guidance."
                if value <= 200
                else "Avoid prolonged outdoor exertion and follow official local guidance."
            ),
        })

    for key, (label, threshold, unit) in _POLLUTANT_REFERENCE_LEVELS.items():
        raw_value = pollutants.get(key)
        if isinstance(raw_value, bool):
            continue
        try:
            measured = float(raw_value)
        except (TypeError, ValueError):
            continue
        if measured > threshold:
            alerts.append({
                "id": f"pollutant-{key}",
                "title": f"{label} estimate is above the app reference",
                "message": (
                    f"Open-Meteo's model-estimated outdoor {label} is "
                    f"{measured:.2f} {unit}."
                ),
                "advice": "Consider limiting prolonged outdoor exposure.",
            })

    facts = _profile_facts(profile)
    is_respiratory_sensitive = bool(facts["respiratory"] & _RESPIRATORY)
    is_cardiovascular_sensitive = bool(facts["cardiovascular"] & _CARDIOVASCULAR)
    profile_preferences = profile.get("preferences") or {}
    if not isinstance(profile_preferences, dict):
        profile_preferences = {}
    alert_frequency = profile_preferences.get("alert_frequency")
    particulate_alert = any(
        alert["id"] in {"pollutant-pm2_5", "pollutant-pm10"}
        for alert in alerts
    )
    if (
        alert_frequency != "off"
        and (is_respiratory_sensitive or is_cardiovascular_sensitive)
        and (value > 100 or particulate_alert)
    ):
        labels = []
        if is_respiratory_sensitive:
            labels.append("a reported respiratory condition")
        if is_cardiovascular_sensitive:
            labels.append("a reported cardiovascular condition")
        alerts.append({
            "id": "personal-profile-guidance",
            "title": "Guidance relevant to your saved profile",
            "message": (
                "Your profile includes "
                + " and ".join(labels)
                + "; these model-estimated outdoor conditions may be relevant."
            ),
            "advice": (
                "Consider reducing prolonged or intense outdoor exertion and follow "
                "any existing healthcare-professional advice."
            ),
        })
    has_personal_alert = any(
        alert["id"] == "personal-profile-guidance"
        for alert in alerts
    )
    return {
        "alerts": alerts,
        "guidance_type": "personalized" if has_personal_alert else "general",
        "profile_completion": completion,
        "note": (
            "Pollutant reference triggers are app alerts, not guarantees of safety; "
            "they are separate from indoor exposure and medical risk."
        ),
    }


def build_relevant_pollutants(profile):
    profile = profile if isinstance(profile, dict) else {}
    completion = get_profile_completion(profile)
    facts = _profile_facts(profile)
    if not (
        facts["respiratory"]
        or facts["cardiovascular"]
        or facts["sensitivities"] & {"dust", "smoke"}
    ):
        answer_states = completion["health_answer_states"]
        list_states = [
            *answer_states["health_conditions"].values(),
            answer_states["sensitivities"],
            answer_states["symptoms"],
        ]
        if (
            "not_provided" in list_states
            and "explicit_none" in list_states
        ):
            note = (
                "Some profile answers are unanswered while others are explicitly "
                "none; unanswered fields are not treated as negative."
            )
        elif "not_provided" in list_states:
            note = (
                "No relevant health or sensitivity details have been reported; "
                "unanswered fields remain unknown."
            )
        else:
            note = "Your profile explicitly records no listed relevant sensitivities or conditions."
        return {
            "guidance_type": "general",
            "pollutants": [],
            "note": note,
        }
    relevant = set()
    has_relevant_details = bool(
        facts["respiratory"] & _RESPIRATORY
        or facts["cardiovascular"] & _CARDIOVASCULAR
        or facts["sensitivities"] & {"dust", "smoke"}
    )
    if not has_relevant_details:
        note = (
            "The live feed does not provide pollen or other allergens, so no "
            "pollutant mapping is available for the reported sensitivity."
            if facts["sensitivities"] & {"pollen"}
            else "No reported profile details map to pollutants provided by this feed."
        )
        return {
            "guidance_type": "general",
            "pollutants": [],
            "note": note,
        }
    if facts["respiratory"] & _RESPIRATORY:
        relevant.update({"pm2_5", "pm10", "nitrogen_dioxide", "ozone"})
    if facts["cardiovascular"] & _CARDIOVASCULAR:
        relevant.update({"pm2_5", "nitrogen_dioxide"})
    sensitivities = facts["sensitivities"]
    if "dust" in sensitivities:
        relevant.update({"pm2_5", "pm10"})
    if "smoke" in sensitivities:
        relevant.update({"pm2_5", "carbon_monoxide"})
    return {
        "guidance_type": "personalized",
        "pollutants": sorted(relevant),
        "note": (
            "These pollutants are highlighted only because they are relevant to "
            "reported profile details; this does not predict an individual response."
        ),
    }


def build_household_personal_guidance(household, profile):
    household = household if isinstance(household, dict) else {}
    profile = profile if isinstance(profile, dict) else {}
    cooking = household.get("cooking") or {}
    fuels = set(cooking.get("fuels") or [])
    sources = {
        item.get("type")
        for item in household.get("sources") or []
        if isinstance(item, dict)
    }
    reported_cooking_smoke = (
        cooking.get("visible_smoke") in {"yes", "sometimes"}
        or cooking.get("smoke_spreads") in {"yes", "sometimes"}
    )
    source_set = sources | (
        {"cooking_emissions"}
        if fuels - {"electricity"} or reported_cooking_smoke
        else set()
    )
    burning = (
        bool(fuels & {"firewood", "coal", "charcoal", "kerosene"})
        or bool(sources & _HOUSEHOLD_BURNING_SOURCES)
        or reported_cooking_smoke
    )
    household_environment = household.get("environment") or {}
    profile_environment = profile.get("environment") or {}
    protection = profile.get("protection") or {}
    ventilation = set(cooking.get("ventilation") or [])
    profile_matched = False
    conditions = profile.get("health_conditions") or {}
    sensitivities = set(profile.get("sensitivities") or []) - {"none"}
    factors = []
    recommendations = []
    reported_cooking = bool(fuels) or any(
        cooking.get(field) in {"yes", "sometimes"}
        for field in ("visible_smoke", "smoke_spreads")
    )

    respiratory = set(conditions.get("respiratory") or []) - {"none"}
    cardiovascular = set(conditions.get("cardiovascular") or []) - {"none"}
    if (respiratory & _RESPIRATORY or cardiovascular & _CARDIOVASCULAR) and source_set:
        kinds = []
        if respiratory & _RESPIRATORY:
            kinds.append("respiratory")
        if cardiovascular & _CARDIOVASCULAR:
            kinds.append("cardiovascular")
        profile_matched = True
        factors.append(
            "Your saved profile reports a "
            + " and ".join(kinds)
            + " condition; reported household sources may be relevant."
        )
        if "cooking_emissions" in source_set:
            recommendations.append(
                "Reduce time near reported cooking emissions or other household sources while they are present, and follow any clinician-advised plan."
            )

    matched = set()
    if "dust" in sensitivities and sources & {"dust", "construction_dust"}:
        matched.add("dust")
        recommendations.append(
            "Your profile notes dust sensitivity; damp wiping and reducing dust entry may help limit contact with the reported source."
        )
    if "smoke" in sensitivities and burning:
        matched.add("smoke")
        recommendations.append(
            "Your profile notes smoke sensitivity; reduce exposure to reported burning sources where practical."
        )
    if "mould" in sensitivities and "mould" in sources:
        matched.add("mould")
        recommendations.append(
            "Your profile notes mould sensitivity; address moisture sources and avoid disturbing extensive mould, seeking qualified help where needed."
        )
    if "pet_dander" in sensitivities and "pet_dander" in sources:
        matched.add("pet dander")
        recommendations.append(
            "Your profile notes pet-dander sensitivity; keep sleeping areas clean and consider reducing dander in rooms where you spend time."
        )
    if "chemical_fumes" in sensitivities and "cleaning_chemicals" in sources:
        matched.add("chemical fumes")
        recommendations.append(
            "Your profile notes chemical-fume sensitivity; follow product labels, avoid mixing cleaners, and ventilate when outdoor air is suitable."
        )
    if matched:
        profile_matched = True
        factors.append(
            "Your saved profile reports sensitivity relevant to the household sources: "
            + ", ".join(sorted(matched))
            + "."
        )
    if "pollen" in sensitivities:
        factors.append(
            "Your profile notes pollen sensitivity; this household report does not measure indoor or outdoor pollen."
        )

    if sources & {"cleaning_chemicals"} and (
        set(conditions.get("skin") or [])
        - {"none"}
    ) & {"eczema", "atopic_dermatitis", "contact_dermatitis", "sensitive_skin"}:
        profile_matched = True
        factors.append(
            "Your profile notes a skin condition or sensitivity, and cleaning products are reported; no skin reaction is assumed."
        )
        recommendations.append(
            "Avoid direct skin contact with cleaning products, follow their label directions, and do not mix products."
        )

    if reported_cooking:
        extractor_reports = {
            household_environment.get("kitchen_chimney"),
            household_environment.get("exhaust_fan"),
            protection.get("kitchen_exhaust"),
        } - {None, "not_sure", "unknown"}
        extractor_reported_available = (
            "yes" in extractor_reports and "no" not in extractor_reports
        ) or (
            not extractor_reports
            and bool(ventilation & {"chimney", "exhaust_fan"})
        )
        extractor_reported_unavailable = (
            (
                "no" in extractor_reports
                and "yes" not in extractor_reports
            )
            or (
                "no_proper_ventilation" in ventilation
                and not extractor_reported_available
            )
        )
        if extractor_reported_available:
            factors.append("A kitchen chimney or exhaust is reported as available.")
            recommendations.append(
                "Use the reported kitchen exhaust while cooking and follow its maintenance instructions. Open windows only when outdoor air is cleaner than the air you are clearing."
            )
        elif extractor_reported_unavailable:
            factors.append("Limited kitchen extraction is reported.")
            recommendations.append(
                "If feasible, consider an externally vented kitchen exhaust. Until then, reduce smoke at its source and keep it away from other rooms; ventilate only when outdoor air is cleaner."
            )
        elif (
            household_environment.get("ventilation_practice") == "rarely"
            or profile_environment.get("ventilation") == "limited"
        ):
            factors.append("Limited ventilation is reported alongside cooking.")
            recommendations.append(
                "Reduce cooking emissions at their source and ventilate when outdoor air is cleaner; do not assume opening windows is helpful during polluted conditions."
            )

    purifier_reports = {
        household_environment.get("air_purifier"),
        protection.get("air_purifier"),
    } - {None, "not_sure", "unknown"}
    reported_particle_sources = bool(
        sources
        or fuels - {"electricity"}
    )
    if reported_particle_sources and purifier_reports == {"yes"}:
        factors.append("An air purifier is reported as available for the household.")
        recommendations.append(
            "Run the available purifier in the room where people spend time near reported particle sources, and follow its room-size and filter-maintenance instructions. It does not replace source control or remove every pollutant."
        )

    if reported_particle_sources and profile_environment.get("ventilation") == "limited":
        factors.append("Limited home ventilation is reported alongside household sources.")
        recommendations.append(
            "Prioritize reducing the reported source. Use extraction or open windows only when outdoor air is cleaner; air conditioning alone does not confirm fresh-air ventilation."
        )

    for member in profile.get("family_profiles") or []:
        if not isinstance(member, dict):
            continue
        member_conditions = member.get("health_conditions") or {}
        member_respiratory = set(member_conditions.get("respiratory") or []) - {"none"}
        member_sensitivities = set(member.get("sensitivities") or []) - {"none"}
        member_age = member.get("exact_age")
        member_age_sensitive = (
            isinstance(member_age, int)
            and not isinstance(member_age, bool)
            and (member_age < 18 or member_age >= 65)
        )
        member_relevant = bool(member_respiratory & _RESPIRATORY) and bool(source_set)
        member_relevant = member_relevant or (
            "dust" in member_sensitivities
            and bool(sources & {"dust", "construction_dust"})
        )
        member_relevant = member_relevant or (
            "smoke" in member_sensitivities and burning
        )
        member_relevant = member_relevant or (
            "mould" in member_sensitivities and "mould" in sources
        )
        member_relevant = member_relevant or (
            "pet_dander" in member_sensitivities and "pet_dander" in sources
        )
        member_relevant = member_relevant or (member_age_sensitive and bool(source_set))
        if member_relevant:
            profile_matched = True
            relationship = member.get("relationship", "family")
            factors.append(
                f"A saved {relationship} profile includes age or health details that may be relevant to the reported household sources."
            )
            recommendations.append(
                "Where practical, keep the specific family member with a relevant reported condition or sensitivity away from the matching source."
            )

    return {
        "guidance_type": "personalized" if profile_matched else "general",
        "factors": list(dict.fromkeys(factors)),
        "recommendations": list(dict.fromkeys(recommendations)),
        "note": (
            "Family details are evaluated separately. This qualitative guidance "
            "does not measure indoor pollution or diagnose symptoms. Unanswered "
            "fields are not treated as negative answers."
        ),
    }


def build_household_source_intelligence(household, profile=None, activities=None):
    """Convert saved household reports into source explanations and priorities."""
    household = household if isinstance(household, dict) else {}
    profile = profile if isinstance(profile, dict) else {}
    activities = activities if isinstance(activities, list) else []
    facts = _profile_facts(profile)
    cooking = household.get("cooking") or {}
    sources = {
        item.get("type"): item
        for item in household.get("sources") or []
        if isinstance(item, dict) and item.get("type")
    }
    ventilation = set(cooking.get("ventilation") or [])
    output = []

    fuel_names = {
        "firewood": ("Firewood", "Combustion particles and gases", "high"),
        "coal": ("Coal", "Fine particles and combustion gases", "high"),
        "charcoal": ("Charcoal", "Fine particles and carbon monoxide", "high"),
        "kerosene": ("Kerosene", "Combustion particles and gases", "high"),
        "lpg": ("LPG / natural gas", "Combustion gases and ultrafine particles", "moderate"),
        "png": ("PNG / natural gas", "Combustion gases and ultrafine particles", "moderate"),
    }
    for fuel in cooking.get("fuels") or []:
        if fuel not in fuel_names:
            continue
        name, concern, priority = fuel_names[fuel]
        if priority == "moderate" and (
            cooking.get("visible_smoke") == "yes"
            or cooking.get("smoke_spreads") == "yes"
            or "no_proper_ventilation" in ventilation
        ):
            priority = "high"
        output.append({
            "id": f"fuel-{fuel}",
            "name": name,
            "category": "Cooking",
            "concern": concern,
            "frequency": cooking.get("frequency") or "Reported",
            "duration_minutes": cooking.get("duration_minutes"),
            "priority": priority,
            "why": "Fuel combustion or cooking emissions can enter indoor air.",
            "precautions": [
                "Use an externally vented extractor while cooking.",
                "Do not open windows automatically if outdoor pollution is elevated.",
            ],
        })

    source_details = {
        "mosquito_coil": ("Mosquito coils", "Particles and combustion gases", "Burning coils can add particulate matter and irritant gases."),
        "incense": ("Incense sticks", "Particles and combustion gases", "Burning incense can produce particles and smoke."),
        "camphor": ("Camphor", "Combustion particles and gases", "Burning camphor can add particles and irritant gases."),
        "tobacco_smoke": ("Cigarette or tobacco smoke", "Fine particles and smoke gases", "Tobacco smoke can remain in rooms after use."),
        "candles": ("Candles", "Particles and combustion gases", "Candles can add particles, especially in poorly ventilated rooms."),
        "cleaning_chemicals": ("Cleaning sprays and chemicals", "Chemical vapours and aerosols", "Sprays can release aerosols or strong fumes."),
        "dust": ("Household dust", "Coarse and fine particles", "Dust can become airborne during cleaning or through open entry points."),
        "mould": ("Dampness and mould", "Moisture and biological particles", "Dampness can support mould growth and release particles."),
        "pet_dander": ("Pet dander", "Fine biological particles", "Pet dander can remain in dust and soft furnishings."),
        "construction_dust": ("Construction dust", "Coarse and fine particles", "Nearby work can carry particles into the home."),
    }
    source_sensitivities = {
        "mosquito_coil": {"smoke"},
        "incense": {"smoke", "fragrances"},
        "camphor": {"smoke", "fragrances"},
        "tobacco_smoke": {"smoke"},
        "candles": {"smoke"},
        "cleaning_chemicals": {"chemical_fumes", "fragrances"},
        "dust": {"dust"},
        "mould": {"mould"},
        "pet_dander": {"pet_dander"},
        "construction_dust": {"dust"},
    }
    for source_type, item in sources.items():
        if source_type not in source_details:
            continue
        name, concern, why = source_details[source_type]
        frequency = item.get("frequency") or "Reported"
        frequent = frequency in {"multiple_daily", "daily", "several_weekly"}
        profile_matches_source = bool(
            facts["respiratory"] & _RESPIRATORY
            or facts["sensitivities"] & source_sensitivities[source_type]
            or source_type == "cleaning_chemicals"
            and facts["skin"]
            & {"eczema", "atopic_dermatitis", "contact_dermatitis", "sensitive_skin"}
        )
        priority = "high" if frequent and (
            source_type in {"tobacco_smoke", "mosquito_coil", "incense", "construction_dust"}
            or profile_matches_source
        ) else "moderate" if frequent else "lower"
        precautions = {
            "mosquito_coil": ["Use the lowest practical exposure and consider non-burning alternatives."],
            "incense": ["Reduce burning frequency and ventilate after smoke clears if outdoor air is cleaner."],
            "camphor": ["Limit burning duration and keep the room ventilated while practical."],
            "tobacco_smoke": ["Keep smoking outdoors and prevent smoke from entering rooms."],
            "candles": ["Limit burning in enclosed rooms and keep a safe source of ventilation."],
            "cleaning_chemicals": ["Follow labels, avoid mixing products, and ventilate only when outdoor air is suitable."],
            "dust": ["Use damp wiping and reduce dust entry without dry sweeping."],
            "mould": ["Address moisture sources and seek qualified help for extensive dampness or mould."],
            "pet_dander": ["Clean sleeping areas and reduce dander in rooms where the person spends time."],
            "construction_dust": ["Keep windows closed during dusty work if outdoor dust is elevated and damp-wipe entry areas."],
        }[source_type]
        output.append({
            "id": f"source-{source_type}",
            "name": name,
            "category": "Household source",
            "concern": concern,
            "frequency": frequency,
            "duration_minutes": item.get("duration_minutes"),
            "priority": priority,
            "why": why,
            "precautions": precautions,
        })

    if "no_proper_ventilation" in ventilation:
        output.append({
            "id": "ventilation-poor",
            "name": "Poor kitchen ventilation",
            "category": "Ventilation",
            "concern": "Smoke may remain or spread between rooms",
            "priority": "high",
            "frequency": "Reported",
            "duration_minutes": None,
            "why": "A lack of extraction or airflow can allow cooking emissions to accumulate.",
            "precautions": ["Consider an appropriately installed external extractor.", "Keep cooking smoke away from bedrooms and living areas."],
        })

    priority_order = {"high": 0, "moderate": 1, "lower": 2}
    return sorted(output, key=lambda item: priority_order[item["priority"]])


def detect_household_activity_overlaps(activities, date_prefix=None):
    if not isinstance(activities, list):
        return []
    overlaps = []
    normalized = []
    for activity in activities:
        if not isinstance(activity, dict):
            continue
        if date_prefix and not str(activity.get("start_time", "")).startswith(date_prefix):
            continue
        start = str(activity.get("start_time", "")).strip()
        end = str(activity.get("end_time", "")).strip()
        if not start or not end:
            continue
        if ":" not in start[-5:] or ":" not in end[-5:]:
            continue
        normalized.append({
            "id": activity.get("id"),
            "name": activity.get("name"),
            "category": activity.get("category"),
            "start": start[-5:].replace(" ", ""),
            "end": end[-5:].replace(" ", ""),
        })
    for index, first in enumerate(normalized):
        for second in normalized[index + 1:]:
            try:
                first_start = int(first["start"].replace(":", ""))
                first_end = int(first["end"].replace(":", ""))
                second_start = int(second["start"].replace(":", ""))
                second_end = int(second["end"].replace(":", ""))
            except (TypeError, ValueError):
                continue
            if max(first_start, second_start) < min(first_end, second_end):
                overlaps.append({
                    "activities": [first["name"], second["name"]],
                    "categories": [first["category"], second["category"]],
                    "start": max(first_start, second_start),
                    "end": min(first_end, second_end),
                    "explanation": "These reported activities overlap, so indoor exposure sources may occur at the same time.",
                })
    return overlaps


def build_household_insights(household, profile, activities, outdoor=None, forecast=None):
    household = household if isinstance(household, dict) else {}
    profile = profile if isinstance(profile, dict) else {}
    activities = activities if isinstance(activities, list) else []
    outdoor = outdoor if isinstance(outdoor, dict) else {}
    forecast = forecast if isinstance(forecast, list) else []
    sources = build_household_source_intelligence(household, profile, activities)
    insights = []
    cooking = household.get("cooking") or {}
    ventilation = set(cooking.get("ventilation") or [])
    if cooking.get("visible_smoke") == "yes" and "no_proper_ventilation" in ventilation:
        insights.append({
            "id": "smoke-poor-ventilation",
            "title": "Cooking smoke and poor ventilation reported",
            "why": "Visible smoke is reported together with no proper kitchen ventilation.",
            "recommendation": "Use an externally vented extractor while cooking and move people away from visible smoke.",
            "priority": "high",
        })
    outdoor_aqi = outdoor.get("us_aqi")
    try:
        outdoor_aqi = float(outdoor_aqi)
    except (TypeError, ValueError):
        outdoor_aqi = None
    if outdoor_aqi is not None:
        if outdoor_aqi <= 100:
            ventilation_guidance = {
                "title": "Ventilation may be more suitable now",
                "why": f"The reported outdoor AQI is {outdoor_aqi:.0f}, which is in the moderate range or better.",
                "recommendation": "If needed, use cross-ventilation briefly after cooking or smoke clears, while avoiding traffic and construction entry points.",
                "level": "preferable",
            }
        elif outdoor_aqi <= 150:
            ventilation_guidance = {
                "title": "Ventilate with caution",
                "why": f"The reported outdoor AQI is {outdoor_aqi:.0f}, unhealthy for some sensitive groups.",
                "recommendation": "Prefer an externally vented extractor. Open windows only briefly if indoor smoke is a greater immediate concern.",
                "level": "caution",
            }
        else:
            ventilation_guidance = {
                "title": "Keep outdoor pollution outside",
                "why": f"The outdoor AQI is {outdoor_aqi:.0f}, elevated for the wider public.",
                "recommendation": "Use an external extractor or kitchen hood; avoid relying on open windows until outdoor conditions improve.",
                "level": "avoid_windows",
            }
    else:
        ventilation_guidance = {
            "title": "Outdoor conditions unavailable",
            "why": "A live outdoor AQI reading could not be retrieved.",
            "recommendation": "Use the kitchen extractor and avoid adding to indoor smoke until outdoor conditions are available.",
            "level": "unknown",
        }
    overlaps = detect_household_activity_overlaps(
        activities,
        date_prefix=None,
    )
    for overlap in overlaps[:3]:
        insights.append({
            "id": "activity-overlap",
            "title": "Reported activities overlap",
            "why": overlap["explanation"],
            "recommendation": "Avoid starting additional smoke or aerosol sources during the overlap and ventilate only when outdoor air is suitable.",
            "priority": "moderate",
        })
    concerns = [item for item in sources if item["priority"] in {"high", "moderate"}][:5]
    return {
        "source_intelligence": sources,
        "main_concerns": concerns,
        "insights": insights,
        "ventilation_guidance": ventilation_guidance,
        "activity_overlaps": overlaps,
        "outdoor": {
            "measured": outdoor_aqi is not None,
            "available": outdoor_aqi is not None,
            "aqi": outdoor_aqi,
            "pollutants": {
                key: outdoor[key]
                for key in ("pm2_5", "pm10")
                if key in outdoor
            },
            "label": (
                "Model-estimated outdoor AQI"
                if outdoor_aqi is not None
                else "Outdoor data unavailable"
            ),
        },
        "indoor": {
            "measured": False,
            "label": "No indoor sensor readings; exposure is based on reported household information",
        },
        "assessment": build_household_personal_guidance(household, profile),
    }


def build_exposure_guidance(profile, duration_minutes, pollutants):
    profile = profile if isinstance(profile, dict) else {}
    pollutants = pollutants if isinstance(pollutants, dict) else {}
    completion = get_profile_completion(profile)
    facts = _profile_facts(profile)
    profile_has_guidance = bool(
        facts["respiratory"] & _RESPIRATORY
        or facts["cardiovascular"] & _CARDIOVASCULAR
        or facts["sensitivities"] & {"dust", "smoke"}
        or facts["symptoms"]
    )
    if not completion["essential_complete"] and not profile_has_guidance:
        return {
            "guidance_type": "general",
            "reasons": [],
            "recommendations": [
                "The exposure indicator is concentration multiplied by duration; it is not an inhaled dose or medical risk estimate."
            ],
            "note": (
                "General interpretation only; saved profile details are incomplete."
            ),
        }

    measured_pm = any(
        isinstance(pollutants.get(key), (int, float))
        and not isinstance(pollutants.get(key), bool)
        for key in ("pm2_5", "pm10")
    )
    reasons = []
    recommendations = [
        "Exposure indicators are concentration multiplied by time; they are not an inhaled dose or an individual medical risk estimate."
    ]
    if measured_pm and facts["respiratory"] & _RESPIRATORY:
        reasons.append(
            "Your saved profile reports a respiratory condition, and model-estimated particulate concentrations are included."
        )
        recommendations.append(
            "Consider reducing prolonged outdoor exertion during elevated air pollution and follow your existing clinician-advised plan."
        )
    if measured_pm and facts["cardiovascular"] & _CARDIOVASCULAR:
        reasons.append(
            "Your saved profile reports a cardiovascular condition, and model-estimated particulate concentrations are included."
        )
        recommendations.append(
            "Consider limiting prolonged exposure during elevated air pollution and follow your healthcare professional's advice."
        )
    matched = facts["sensitivities"] & {"dust", "smoke"}
    if measured_pm and matched:
        reasons.append(
            "Your reported "
            + " and ".join(sorted(matched))
            + " sensitivity may be relevant to model-estimated particulate concentrations."
        )
        recommendations.append(
            "The estimates do not establish an individual reaction or identify the source of particles."
        )
    if facts["symptoms"]:
        reasons.append(
            "You have recorded symptoms; these calculations cannot determine their cause."
        )
    if not completion["essential_complete"]:
        reasons.append(
            "Some essential profile details are missing; this guidance uses only information you have reported."
        )
    if duration_minutes > 60:
        recommendations.append(
            f"The selected exposure duration is {duration_minutes} minutes; consider how prolonged outdoor time fits your usual guidance."
        )
    return {
        "guidance_type": "personalized" if profile_has_guidance else "general",
        "reasons": reasons,
        "recommendations": list(dict.fromkeys(recommendations)),
        "note": (
            "Profile-aware guidance is shown separately from model-estimated "
            "concentration-time exposure indicators."
        ),
    }


def build_question_personal_context(question, preferences):
    """Select only saved-profile details relevant to a user's question."""
    question = question if isinstance(question, str) else ""
    preferences = preferences if isinstance(preferences, dict) else {}
    normalized = question.casefold()
    household_intent = bool(re.search(
        r"\b(home|house|household|kitchen|cooking|mosquito|incense|ventilat|indoor|family)\b",
        normalized,
    ))
    activity_intent = bool(re.search(
        r"\b(activity|exercise|walk|run|cycle|commute|work|outdoor|schedule|planner)\b",
        normalized,
    ))
    health_intent = bool(re.search(
        r"\b(asthma|copd|health|symptom|sensitive|sensitivity|allerg|condition|precaution)\b",
        normalized,
    ))
    profile = preferences.get("health_profile") or {}
    profile = profile if isinstance(profile, dict) else {}
    completion = get_profile_completion(profile)
    context = {"source": "saved account profile"}
    if health_intent:
        facts = _profile_facts(profile)
        context["health_answer_states"] = completion["health_answer_states"]
        context["reported_health_details"] = {
            key: value
            for key, value in {
                "conditions": {
                    "respiratory": sorted(facts["respiratory"]),
                    "cardiovascular": sorted(facts["cardiovascular"]),
                    "skin": sorted(facts["skin"]),
                    "other": sorted(facts["other_conditions"]),
                },
                "sensitivities": sorted(facts["sensitivities"]),
                "symptoms": sorted(facts["symptoms"]),
                "exact_age": facts["exact_age"],
                "symptom_context": profile.get("symptom_context"),
                "symptom_frequency": profile.get("symptom_frequency"),
                "symptom_severity": profile.get("symptom_severity"),
                "symptom_triggers": profile.get("symptom_triggers"),
                "reaction_aqi": profile.get("reaction_aqi"),
                "previous_reactions": profile.get("previous_reactions"),
                "health_precautions": profile.get("health_precautions"),
                "activity_restrictions": profile.get("activity_restrictions"),
                "other_sensitivities": profile.get("other_sensitivities"),
                "other_symptoms": profile.get("other_symptoms"),
            }.items()
            if _is_present(value)
        }
    if activity_intent:
        context["reported_lifestyle"] = {
            key: value
            for key, value in {
                "activity_level": profile.get("activity_level"),
                "outdoor_activities": profile.get("outdoor_activities"),
                "exercise_times": profile.get("exercise_times"),
                "occupation": profile.get("occupation"),
                "commute_type": profile.get("commute_type"),
                "commute_minutes": profile.get("commute_minutes"),
                "commute_times": profile.get("commute_times"),
                "outdoor_exposure_minutes": profile.get("outdoor_exposure_minutes"),
                "usual_wake_time": profile.get("usual_wake_time"),
                "usual_sleep_time": profile.get("usual_sleep_time"),
            }.items()
            if _is_present(value)
        }
        activity_preferences = preferences.get("activity_preferences")
        if _is_present(activity_preferences):
            context["saved_activity_preferences"] = activity_preferences
    if household_intent:
        household = preferences.get("household_profile")
        if _is_present(household):
            context["reported_household_details"] = household
        family = profile.get("family_profiles")
        if _is_present(family):
            context["family_health_details"] = [
                {
                    "relationship": item.get("relationship"),
                    "exact_age": item.get("exact_age"),
                    "health_conditions": item.get("health_conditions"),
                    "sensitivities": item.get("sensitivities"),
                }
                for item in family
                if isinstance(item, dict)
            ]
    profile_preferences = profile.get("preferences") or {}
    if not isinstance(profile_preferences, dict):
        profile_preferences = {}
    response_preferences = {
        key: profile_preferences.get(key)
        for key in ("explanation_style", "recommendation_preferences")
        if _is_present(profile_preferences.get(key))
    }
    if response_preferences:
        context["response_preferences"] = response_preferences
    if not completion["essential_complete"]:
        context["personalization_limit"] = (
            "The profile is partial. Use only explicitly reported relevant details, "
            "treat unanswered fields as unknown, and do not infer missing information."
        )
    included_profile_details = any(
        _is_present(context.get(key))
        for key in (
            "reported_health_details",
            "reported_lifestyle",
            "saved_activity_preferences",
            "reported_household_details",
            "family_health_details",
        )
    )
    health_answer_states = context.get("health_answer_states", {})
    has_explicit_health_answers = any(
        state != "not_provided"
        for category in health_answer_states.values()
        for state in (
            category.values()
            if isinstance(category, dict)
            else (category,)
        )
    )
    context["guidance_type"] = (
        "personalized"
        if included_profile_details or has_explicit_health_answers
        else "general"
    )
    return context
