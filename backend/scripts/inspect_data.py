
import pandas as pd
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[1]

DATA_DIR = BASE_DIR / "data" / "raw" / "bengaluru" / "openmeteo"

files = list(DATA_DIR.glob("*.csv"))

dataframes = []

for file in files:
    print(f"\nInspecting: {file.name}")

    df = pd.read_csv(file)

    print("Records:", len(df))
    print("Columns:", list(df.columns))

    dataframes.append(df)

# Combine all yearly datasets for inspection
data = pd.concat(dataframes, ignore_index=True)

print("\n========== DATASET SUMMARY ==========")

print("Total records:", len(data))

print("\nMissing values:")
print(data.isnull().sum())

print("\nDuplicate timestamps:")
print(data["time"].duplicated().sum())

print("\nStatistical summary:")
print(data.describe())

print("\nFirst 5 records:")
print(data.head())
