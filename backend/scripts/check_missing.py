
import pandas as pd
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[1]

DATA_DIR = BASE_DIR / "data" / "raw" / "bengaluru" / "openmeteo"

files = list(DATA_DIR.glob("*.csv"))

data = pd.concat(
    [pd.read_csv(file) for file in files],
    ignore_index=True
)

data["time"] = pd.to_datetime(data["time"])

print("\n===== MISSING VALUES BY YEAR =====")

data["year"] = data["time"].dt.year

print(data.groupby("year").apply(
    lambda group: group.isnull().sum()
))

print("\n===== MISSING DATA TIMESTAMPS =====")

missing = data[data["pm2_5"].isnull()]

print("Total missing timestamps:", len(missing))

print(missing[["time"]].to_string(index=False))

print("\n===== FIRST AVAILABLE RECORD =====")

print(data[data["pm2_5"].notnull()].head(1))

print("\n===== LAST AVAILABLE RECORD =====")

print(data[data["pm2_5"].notnull()].tail(1))

print("\n===== MISSING US AQI TIMESTAMPS =====")

missing_aqi = data[data["us_aqi"].isnull()]

print("Total missing US AQI:", len(missing_aqi))
print(missing_aqi[["time", "pm2_5", "us_aqi"]].to_string(index=False))

print("\n===== INSPECTING 24 PARTIAL ROWS =====")

partial_missing = data[
    data["us_aqi"].isnull() & data["pm2_5"].notnull()
]

print("Total partial rows:", len(partial_missing))

print("\nMissing values in these rows:")
print(partial_missing.isnull().sum())

print("\nComplete records:")
print(partial_missing.to_string(index=False))

print("\n===== MISSING US AQI TIMESTAMPS =====")

missing_aqi = data[data["us_aqi"].isnull()]

print("Total missing US AQI:", len(missing_aqi))

print(
    missing_aqi[["time", "pm2_5", "us_aqi"]]
    .to_string(index=False)
)