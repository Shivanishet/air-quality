import pandas as pd
import joblib

from pathlib import Path
from sklearn.ensemble import ExtraTreesRegressor

BASE_DIR = Path(__file__).resolve().parents[1]

DATA_PATH = BASE_DIR / "data" / "processed" / "bengaluru_training_data.csv"

MODEL_DIR = BASE_DIR / "models"
MODEL_DIR.mkdir(parents=True, exist_ok=True)

data = pd.read_csv(DATA_PATH)

X = data.drop(columns=["target_us_aqi"])
y = data["target_us_aqi"]

model = ExtraTreesRegressor(
    n_estimators=300,
    min_samples_split=5,
    min_samples_leaf=4,
    max_features=1.0,
    max_depth=None,
    random_state=42,
    n_jobs=-1
)

print("Training final Extra Trees model...")

model.fit(X, y)

model_path = MODEL_DIR / "extra_trees_aqi_model.pkl"

joblib.dump(model, model_path)

print("\nModel saved successfully!")
print("Model path:", model_path)
print("Number of features:", X.shape[1])