import pandas as pd
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[1]

FILE = BASE_DIR / "data" / "processed" / "bengaluru_openmeteo_cleaned.csv"

data = pd.read_csv(FILE)

data["time"] = pd.to_datetime(data["time"])
data = data.sort_values("time").reset_index(drop=True)

time_diff = data["time"].diff()

print("===== TIMESTAMP VALIDATION =====")
print("Total records:", len(data))

print("\nTime difference distribution:")
print(time_diff.value_counts().head(10))

gaps = data[time_diff > pd.Timedelta(hours=1)]

print("\nGaps larger than one hour:", len(gaps))

print("\nFirst 10 gaps:")
print(gaps[["time"]].head(10))

print("\nMissing hourly intervals:", len(gaps))