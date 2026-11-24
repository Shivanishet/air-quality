import pandas as pd
import numpy as np

from pathlib import Path

from sklearn.ensemble import ExtraTreesRegressor
from sklearn.model_selection import RandomizedSearchCV, TimeSeriesSplit
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

# Project paths
BASE_DIR = Path(__file__).resolve().parents[1]

DATA_PATH = BASE_DIR / "data" / "processed" / "bengaluru_training_data.csv"

# Load dataset
data = pd.read_csv(DATA_PATH)

print("Dataset loaded successfully!")
print("Shape:", data.shape)

# Separate features and target
X = data.drop(columns=["target_us_aqi"])
y = data["target_us_aqi"]

# Chronological split
split_index = int(len(data) * 0.8)
gap = 24

X_train = X.iloc[:split_index - gap]
X_test = X.iloc[split_index:]

y_train = y.iloc[:split_index - gap]
y_test = y.iloc[split_index:]

print("\n===== DATA SPLIT =====")
print("Training records:", len(X_train))
print("Testing records:", len(X_test))
print("Gap:", gap)

# Extra Trees model
model = ExtraTreesRegressor(
    random_state=42,
    n_jobs=-1
)

# Hyperparameter search space
param_grid = {
    "n_estimators": [100, 200, 300],
    "max_depth": [10, 15, 20, None],
    "min_samples_split": [2, 5, 10],
    "min_samples_leaf": [1, 2, 4],
    "max_features": [1.0, "sqrt", 0.8]
}

# Time-series cross-validation
tscv = TimeSeriesSplit(
    n_splits=3,
    gap=24
)

# Randomized search
search = RandomizedSearchCV(
    estimator=model,
    param_distributions=param_grid,
    n_iter=12,
    scoring="neg_mean_absolute_error",
    cv=tscv,
    random_state=42,
    n_jobs=-1,
    verbose=2
)

# Train and tune
print("\n===== STARTING HYPERPARAMETER TUNING =====")

search.fit(X_train, y_train)

# Best configuration
best_model = search.best_estimator_

print("\n===== BEST PARAMETERS =====")
print(search.best_params_)

print("\nBest CV MAE:", round(-search.best_score_, 2))

# Final testing
predictions = best_model.predict(X_test)

mae = mean_absolute_error(y_test, predictions)
rmse = np.sqrt(mean_squared_error(y_test, predictions))
r2 = r2_score(y_test, predictions)

print("\n===== TUNED MODEL EVALUATION =====")
print("MAE:", round(mae, 2))
print("RMSE:", round(rmse, 2))
print("R2:", round(r2, 4))