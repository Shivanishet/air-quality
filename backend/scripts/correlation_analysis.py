import pandas as pd
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[1]

FILE_PATH = BASE_DIR / "data" / "processed" / "bengaluru_openmeteo_cleaned.csv"

data = pd.read_csv(FILE_PATH)

columns = [
    "pm2_5",
    "pm10",
    "carbon_monoxide",
    "nitrogen_dioxide",
    "sulphur_dioxide",
    "ozone",
    "us_aqi"
]

correlation = data[columns].corr()

print("===== CORRELATION WITH US AQI =====")
print(correlation["us_aqi"].sort_values(ascending=False))

print("\n===== COMPLETE CORRELATION MATRIX =====")
print(correlation.round(2))