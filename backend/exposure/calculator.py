
def calculate_exposure(pollutants, duration_minutes):
    """
    Calculate concentration-time exposure indicators.

    These indicators are not estimates of inhaled dose
    or individual medical risk.
    """

    if not isinstance(duration_minutes, (int, float)):
        raise ValueError("Duration must be a number.")

    if isinstance(duration_minutes, bool) or duration_minutes <= 0:
        raise ValueError("Duration must be greater than zero.")

    if duration_minutes > 1440:
        raise ValueError("Duration cannot exceed 24 hours.")

    if not isinstance(pollutants, dict):
        raise ValueError("Pollutants must be provided as a dictionary.")

    duration_hours = duration_minutes / 60

    results = {}

    for pollutant in ["pm2_5", "pm10"]:

        concentration = pollutants.get(pollutant)

        if concentration is None:
            continue

        if isinstance(concentration, bool) or not isinstance(
            concentration, (int, float)
        ):
            raise ValueError(f"Invalid concentration for {pollutant}.")

        if concentration < 0:
            raise ValueError(f"{pollutant} cannot be negative.")

        results[pollutant] = {
            "concentration": round(float(concentration), 2),
            "duration_hours": round(duration_hours, 2),
            "exposure_indicator": round(
                float(concentration) * duration_hours, 2
            ),
            "unit": "µg·h/m³"
        }

    if not results:
        raise ValueError("No valid PM2.5 or PM10 measurements provided.")

    return {
        "duration_minutes": duration_minutes,
        "duration_hours": round(duration_hours, 2),
        "pollutants": results,
        "interpretation": (
            "Concentration-time indicators represent pollutant "
            "concentration multiplied by exposure duration. "
            "They are not inhaled doses or medical risk estimates."
        )
    }
