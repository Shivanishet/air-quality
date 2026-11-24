import pandas as pd
import numpy as np
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[1]

INPUT_FILE = BASE_DIR / "data" / "processed" / "bengaluru_openmeteo_cleaned.csv"
OUTPUT_DIR = BASE_DIR / "data" / "processed"

data = pd.read_csv(INPUT_FILE)

data["time"] = pd.to_datetime(data["time"])
data = data.sort_values("time").reset_index(drop=True)

# Validate hourly timestamps
time_diff = data["time"].diff()

print("\n===== TIMESTAMP VALIDATION =====")
print("Duplicate timestamps:", data["time"].duplicated().sum())

print(
    "Non-hourly intervals:",
    (time_diff.dropna() != pd.Timedelta(hours=1)).sum()
)

print("Largest time gap:", time_diff.max())

pollutants = [
    "pm2_5", "pm10", "carbon_monoxide",
    "nitrogen_dioxide", "sulphur_dioxide", "ozone"
]

# Target: US AQI 24 hours in the future
data["target_us_aqi"] = data["us_aqi"].shift(-24)

# Previous pollutant readings
for col in pollutants:
    for lag in [1, 3, 6, 12, 24]:
        data[f"{col}_lag_{lag}"] = data[col].shift(lag)

# Time features for the prediction time
future_time = data["time"] + pd.Timedelta(hours=24)

data["hour"] = future_time.dt.hour
data["day_of_week"] = future_time.dt.day_of_week
data["month"] = future_time.dt.month

# Remove rows without a valid target or historical features
data = data.dropna().reset_index(drop=True)

# Remove columns that should not be model inputs
data = data.drop(columns=["time", "us_aqi", "european_aqi"])

OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

output_file = OUTPUT_DIR / "bengaluru_training_data.csv"
data.to_csv(output_file, index=False)

print("===== TRAINING DATA SUMMARY =====")
print("Total records:", len(data))
print("Total features:", len(data.columns) - 1)
print("Target column: target_us_aqi")
print("Missing values:", data.isnull().sum().sum())
print("Saved to:", output_file)

print("\nSample records:")
print(data.head())