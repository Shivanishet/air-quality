
import requests
import pandas as pd
import json
from pathlib import Path

# Bengaluru coordinates
LATITUDE = 12.9716
LONGITUDE = 77.5946

API_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"

# Save files inside data/raw/bengaluru/openmeteo
BASE_DIR = Path(__file__).resolve().parents[1]

OUTPUT_DIR = (
    BASE_DIR / "data" / "raw" / "bengaluru" / "openmeteo"
)

OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

hourly_variables = [
    "pm2_5",
    "pm10",
    "carbon_monoxide",
    "nitrogen_dioxide",
    "sulphur_dioxide",
    "ozone",
    "us_aqi",
    "european_aqi"
]

# Download data in yearly chunks through the latest completed local day.
latest_available_date = (
    pd.Timestamp.now(tz="Asia/Kolkata").normalize()
    - pd.Timedelta(days=1)
).date()

date_ranges = [
    ("2022-08-01", "2022-12-31"),
    ("2023-01-01", "2023-12-31"),
    ("2024-01-01", "2024-12-31"),
    ("2025-01-01", "2025-12-31"),
]
for year in range(2026, latest_available_date.year + 1):
    year_end = (
        latest_available_date.isoformat()
        if year == latest_available_date.year
        else f"{year}-12-31"
    )
    date_ranges.append((f"{year}-01-01", year_end))

for start_date, end_date in date_ranges:

    print(f"Downloading: {start_date} to {end_date}")

    params = {
        "latitude": LATITUDE,
        "longitude": LONGITUDE,
        "hourly": ",".join(hourly_variables),
        "start_date": start_date,
        "end_date": end_date,
        "timezone": "Asia/Kolkata",
        "domains": "cams_global"
    }

    try:
        response = requests.get(
            API_URL,
            params=params,
            timeout=120
        )

        response.raise_for_status()
        data = response.json()

        if "hourly" not in data:
            raise ValueError(data.get("reason", "No hourly data returned"))

        # Preserve original API response
        year = start_date[:4]

        json_file = OUTPUT_DIR / f"bengaluru_{year}.json"

        with open(json_file, "w", encoding="utf-8") as file:
            json.dump(data, file, indent=4)

        # Export hourly data to CSV
        df = pd.DataFrame(data["hourly"])

        csv_file = OUTPUT_DIR / f"bengaluru_{year}.csv"

        df.to_csv(csv_file, index=False)

        print(f"Saved {len(df)} records")
        print(f"CSV: {csv_file}")

    except Exception as error:
        print(f"Error downloading {start_date}: {error}")

print("\nData collection completed!")
