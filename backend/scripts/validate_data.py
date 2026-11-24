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
data = data.sort_values("time")

# 1. Check timestamp continuity
expected = pd.date_range(
    start=data["time"].min(),
    end=data["time"].max(),
    freq="h"
)

missing_times = expected.difference(data["time"])

print("\n===== TIMESTAMP VALIDATION =====")
print("Expected timestamps:", len(expected))
print("Actual timestamps:", len(data))
print("Missing timestamps:", len(missing_times))

# 2. Check negative values
columns = [
    "pm2_5", "pm10",
    "carbon_monoxide",
    "nitrogen_dioxide",
    "sulphur_dioxide",
    "ozone",
    "us_aqi",
    "european_aqi"
]

print("\n===== NEGATIVE VALUES =====")
print(data[columns].lt(0).sum())

# 3. Statistical summary
print("\n===== POLLUTANT STATISTICS =====")
print(data[columns].describe().round(2))

# 4. Missing values percentage
print("\n===== MISSING VALUE PERCENTAGE =====")

print(
    (data[columns].isnull().mean() * 100).round(3)
)