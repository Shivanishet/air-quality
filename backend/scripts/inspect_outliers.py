import pandas as pd
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[1]

FILE_PATH = BASE_DIR / "data" / "processed" / "bengaluru_openmeteo_cleaned.csv"

data = pd.read_csv(FILE_PATH)

columns = [
    "pm2_5", "pm10", "carbon_monoxide",
    "nitrogen_dioxide", "sulphur_dioxide",
    "ozone", "us_aqi", "european_aqi"
]

for col in columns:
    q1 = data[col].quantile(0.25)
    q3 = data[col].quantile(0.75)
    iqr = q3 - q1

    upper = q3 + 1.5 * iqr

    outliers = data[data[col] > upper]

    print(f"\n===== {col} =====")

    print(
        outliers[["time", col]]
        .sort_values(by=col, ascending=False)
        .head(10)
        .to_string(index=False)
    )