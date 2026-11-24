
import pandas as pd
import joblib
from pathlib import Path
from sklearn.metrics import mean_absolute_error

BASE_DIR = Path(__file__).resolve().parents[1]

DATA_PATH = BASE_DIR / "data" / "processed" / "bengaluru_training_data.csv"

MODEL_PATH = BASE_DIR / "models" / "extra_trees_aqi_model.pkl"

# Load model and data
model = joblib.load(MODEL_PATH)
data = pd.read_csv(DATA_PATH)

# Separate features and target
X = data.drop(columns=["target_us_aqi"])
y = data["target_us_aqi"]

# Ensure feature order matches training
X = X[model.feature_names_in_]

# Select a sample
sample = X.iloc[[-1]]

# Predict
prediction = model.predict(sample)[0]
actual = y.iloc[-1]

print("\n===== MODEL PREDICTION TEST =====")
print("Predicted AQI:", round(prediction, 2))
print("Actual AQI:", round(actual, 2))
print("Absolute Error:", round(abs(prediction - actual), 2))

print("\nModel loaded and prediction generated successfully!")
