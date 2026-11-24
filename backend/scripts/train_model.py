import pandas as pd
import numpy as np

from pathlib import Path

from sklearn.ensemble import (
    RandomForestRegressor,
    ExtraTreesRegressor,
    GradientBoostingRegressor
)

from sklearn.tree import DecisionTreeRegressor

from sklearn.metrics import (
    mean_absolute_error,
    mean_squared_error,
    r2_score
)

# Project paths
BASE_DIR = Path(__file__).resolve().parents[1]

DATA_PATH = (
    BASE_DIR / "data" / "processed" /
    "bengaluru_training_data.csv"
)

# Load dataset
data = pd.read_csv(DATA_PATH)

print("Dataset loaded successfully!")
print("Shape:", data.shape)

# Separate features and target
X = data.drop(columns=["target_us_aqi"])
y = data["target_us_aqi"]

# Chronological 80/20 split with 24-hour gap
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

# Initialize models
models = {
    "Random Forest": RandomForestRegressor(
        n_estimators=100,
        max_depth=15,
        min_samples_split=5,
        random_state=42,
        n_jobs=-1
    ),

    "Decision Tree": DecisionTreeRegressor(
        max_depth=15,
        min_samples_split=5,
        random_state=42
    ),

    "Extra Trees": ExtraTreesRegressor(
        n_estimators=100,
        max_depth=15,
        min_samples_split=5,
        random_state=42,
        n_jobs=-1
    ),

    "Gradient Boosting": GradientBoostingRegressor(
        n_estimators=100,
        learning_rate=0.05,
        max_depth=3,
        random_state=42
    )
}

# Train and evaluate models
results = []

for name, model in models.items():

    print(f"\nTraining {name}...")

    model.fit(X_train, y_train)

    predictions = model.predict(X_test)

    mae = mean_absolute_error(y_test, predictions)

    rmse = np.sqrt(
        mean_squared_error(y_test, predictions)
    )

    r2 = r2_score(y_test, predictions)

    results.append({
        "Model": name,
        "MAE": mae,
        "RMSE": rmse,
        "R2": r2
    })

# Display comparison
results_df = pd.DataFrame(results)

results_df = results_df.sort_values(
    by="MAE",
    ascending=True
)

print("\n===== MODEL COMPARISON =====")
print(results_df.to_string(index=False))

# Best model
best_model = results_df.iloc[0]

print("\n===== BEST MODEL =====")
print("Model:", best_model["Model"])
print("MAE:", round(best_model["MAE"], 2))
print("RMSE:", round(best_model["RMSE"], 2))
print("R2:", round(best_model["R2"], 4))