# Machine Learning Documentation

## Dataset

The primary processed dataset is `backend/data/processed/bengaluru_openmeteo_cleaned.csv`. The training preparation script builds `backend/data/processed/bengaluru_training_data.csv`.

The source records contain hourly Open-Meteo observations for Bengaluru, including:

- PM2.5
- PM10
- Carbon monoxide
- Nitrogen dioxide
- Sulphur dioxide
- Ozone
- US AQI
- European AQI

## Feature engineering

The preparation script creates:

- Target US AQI 24 hours ahead
- Lagged values at 1, 3, 6, 12, and 24 hours for each of the six pollutant variables
- Hour of the prediction time
- Day of week of the prediction time
- Month of the prediction time

This produces 39 model features:

- 6 current pollutant features
- 30 lagged pollutant features
- Hour
- Day of week
- Month

Rows without a target or lagged values are removed. Timestamp intervals are validated as hourly during preparation.

## Model selection

`backend/scripts/train_model.py` compares:

- Random Forest Regressor
- Decision Tree Regressor
- Extra Trees Regressor
- Gradient Boosting Regressor

The comparison uses MAE, RMSE, and R-squared. The saved application model is an Extra Trees Regressor with 300 estimators, minimum samples split 5, minimum samples leaf 4, all features considered, unlimited depth, random state 42, and parallel jobs.

The repository does not contain published final model comparison metric values, so this documentation does not invent measured MAE, RMSE, or R-squared values.

## Training methodology

The scripts use an 80/20 chronological split with a 24-hour gap:

- Training rows occur before the split
- Testing rows occur after the split
- The 24-hour gap reduces leakage across the forecast horizon

The tuning script uses `TimeSeriesSplit` with three splits and a 24-hour gap. It performs randomized hyperparameter search across 12 parameter combinations and optimizes negative MAE.

## Evaluation metrics

The training and tuning scripts calculate:

- Mean Absolute Error
- Root Mean Squared Error
- R-squared

These metrics describe a specific historical holdout or cross-validation run but are not restated here without stored run output.

## Forecasting approach

The backend retrieves the latest live observations and:

1. Builds 39 input features.
2. Uses the last 24 hourly observations.
3. Predicts the 24-hour forecast horizon.
4. Calculates 10th and 90th percentile estimates from individual tree predictions.
5. Returns the mean prediction, lower estimate, upper estimate, and model spread.

The model uncertainty is represented as individual Extra Trees prediction percentiles; it is not a calibrated probabilistic confidence interval.
