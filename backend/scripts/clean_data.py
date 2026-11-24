import pandas as pd
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[1]

RAW_DIR = BASE_DIR / "data" / "raw" / "bengaluru" / "openmeteo"
PROCESSED_DIR = BASE_DIR / "data" / "processed"

files = sorted(RAW_DIR.glob("*.csv"))

if not files:
    raise FileNotFoundError("No CSV files found!")

data = pd.concat(
    [pd.read_csv(file) for file in files],
    ignore_index=True
)

data["time"] = pd.to_datetime(data["time"])
data = data.sort_values("time").reset_index(drop=True)

pollutant_columns = [
    "pm2_5", "pm10", "carbon_monoxide",
    "nitrogen_dioxide", "sulphur_dioxide", "ozone"
]

before = len(data)

# Remove rows where every pollutant measurement is missing
cleaned_data = data.dropna(
    subset=pollutant_columns,
    how="all"
).copy()

removed = before - len(cleaned_data)

PROCESSED_DIR.mkdir(parents=True, exist_ok=True)

output_file = PROCESSED_DIR / "bengaluru_openmeteo_cleaned.csv"
cleaned_data.to_csv(output_file, index=False)

print("===== CLEANING SUMMARY =====")
print("Original records:", before)
print("Rows removed:", removed)
print("Cleaned records:", len(cleaned_data))

print("\nMissing values after cleaning:")
print(cleaned_data.isnull().sum())

print("\nSaved to:", output_file)