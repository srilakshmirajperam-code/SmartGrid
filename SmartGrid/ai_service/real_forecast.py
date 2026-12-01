
import pandas as pd
import numpy as np
import joblib
from pathlib import Path
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import (
    mean_absolute_error,
    mean_squared_error,
    r2_score
)

BASE_DIR = Path(__file__).resolve().parent
DATA_PATH = BASE_DIR / "PJM_real_data.csv"
MODEL_PATH = BASE_DIR / "real_load_model.pkl"

# 1. Load actual EIA historical data
df = pd.read_csv(DATA_PATH)

df["period"] = pd.to_datetime(
    df["period"], utc=True
)
df["value"] = pd.to_numeric(
    df["value"], errors="coerce"
)

# 2. Clean and arrange hourly data
df = df.dropna(subset=["period", "value"])
df = df.drop_duplicates(subset=["period"])
df = df.sort_values("period")
df = df.set_index("period").asfreq("h")

# 3. Create forecasting features
df["hour"] = df.index.hour
df["day_of_week"] = df.index.dayofweek
df["month"] = df.index.month

df["lag_1"] = df["value"].shift(1)
df["lag_24"] = df["value"].shift(24)
df["lag_168"] = df["value"].shift(168)

df["rolling_mean_24"] = (
    df["value"].shift(1).rolling(24).mean()
)

features = [
    "hour",
    "day_of_week",
    "month",
    "lag_1",
    "lag_24",
    "lag_168",
    "rolling_mean_24"
]

# 4. Chronological training and testing split
split_time = df.index[int(len(df) * 0.8)]

df = df.dropna(subset=features + ["value"])

train = df[df.index < split_time]
test = df[df.index >= split_time]

X_train = train[features]
y_train = train["value"]

X_test = test[features]
y_test = test["value"]

# 5. Train Random Forest model
print("Training Random Forest model...")

model = RandomForestRegressor(
    n_estimators=100,
    random_state=42,
    n_jobs=-1
)

model.fit(X_train, y_train)

# 6. Evaluate model
predictions = model.predict(X_test)

mae = mean_absolute_error(y_test, predictions)
rmse = np.sqrt(
    mean_squared_error(y_test, predictions)
)
r2 = r2_score(y_test, predictions)

baseline_mae = mean_absolute_error(
    y_test, X_test["lag_1"]
)

metrics = {
    "MAE": float(mae),
    "RMSE": float(rmse),
    "R2": float(r2),
    "baseline_MAE": float(baseline_mae),
    "training_records": len(train),
    "testing_records": len(test),
    "dataset": "EIA PJM Actual Electricity Demand",
    "unit": "MWh",
    "forecast_horizon": "1 hour ahead"
}

# 7. Save trained model
joblib.dump(
    {
        "model": model,
        "features": features,
        "metrics": metrics
    },
    MODEL_PATH
)

# 8. Display results
print("\n================================")
print("REAL DATA MODEL TRAINING COMPLETE")
print("================================")
print("Training records:", len(train))
print("Testing records:", len(test))
print(f"MAE: {mae:.2f} MWh")
print(f"RMSE: {rmse:.2f} MWh")
print(f"R2 Score: {r2:.4f}")
print(f"Baseline MAE: {baseline_mae:.2f} MWh")
print("Model saved:", MODEL_PATH)
print("================================")
