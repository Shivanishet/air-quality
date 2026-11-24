
import requests
import pandas as pd

from datetime import datetime
from zoneinfo import ZoneInfo

# Bengaluru coordinates
LATITUDE = 12.9716
LONGITUDE = 77.5946

API_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"

PARAMS = {
    "latitude": LATITUDE,
    "longitude": LONGITUDE,

    "hourly": (
        "pm2_5,pm10,carbon_monoxide,"
        "nitrogen_dioxide,sulphur_dioxide,ozone"
    ),

    "past_hours": 72,
    "forecast_hours": 1,
    "timezone": "Asia/Kolkata"
}

print("Fetching live Open-Meteo air quality data...")

response = requests.get(
    API_URL,
    params=PARAMS,
    timeout=30
)

response.raise_for_status()

result = response.json()

if "hourly" not in result:
    raise ValueError("Hourly data not returned by API")

# Convert API response into a DataFrame
data = pd.DataFrame(result["hourly"])

data["time"] = pd.to_datetime(data["time"])

# Normalize timestamps to Bengaluru local time
if data["time"].dt.tz is not None:
    data["time"] = (
        data["time"]
        .dt.tz_convert("Asia/Kolkata")
        .dt.tz_localize(None)
    )

# Keep observations up to the current local hour
now = (
    pd.Timestamp.now(tz="Asia/Kolkata")
    .tz_localize(None)
    .floor("h")
)

data = data[data["time"] <= now].copy()

data = data.sort_values("time").reset_index(drop=True)

# Get latest 48 hourly observations
recent = data.tail(48).copy()

print("\n===== LIVE AIR QUALITY DATA =====")

print("Total API records:", len(data))
print("Recent records:", len(recent))

print("\nLatest timestamp:")
print(recent["time"].iloc[-1])

print("\nLatest pollutant measurements:")

print(
    recent[
        [
            "time",
            "pm2_5",
            "pm10",
            "carbon_monoxide",
            "nitrogen_dioxide",
            "sulphur_dioxide",
            "ozone"
        ]
    ].tail(5).to_string(index=False)
)

# Validate data
pollutants = [
    "pm2_5",
    "pm10",
    "carbon_monoxide",
    "nitrogen_dioxide",
    "sulphur_dioxide",
    "ozone"
]

print("\nMissing values:")
print(recent[pollutants].isnull().sum())

print("\n===== TIMESTAMP CHECK =====")

gaps = (
    recent["time"]
    .diff()
    .dropna()
    .ne(pd.Timedelta(hours=1))
    .sum()
)

print("Non-hourly intervals:", gaps)

if len(recent) == 48 and gaps == 0:
    print("\nSUCCESS: 48 continuous hourly records received!")
else:
    print("\nWARNING: Data needs further validation.")
