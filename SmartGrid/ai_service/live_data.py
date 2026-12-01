
import os
import requests
import pandas as pd
import joblib
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
MODEL_PATH = BASE_DIR / "real_load_model.pkl"

API_URL = (
    "https://api.eia.gov/v2/electricity/"
    "rto/region-data/data/"
)


# 1. Retrieve actual electricity demand
def fetch_live_data():

    api_key = os.getenv("EIA_API_KEY")

    if not api_key:
        raise RuntimeError(
            "EIA_API_KEY environment variable is missing."
        )

    params = {
        "api_key": api_key,
        "frequency": "hourly",
        "data[0]": "value",
        "facets[respondent][]": "PJM",
        "facets[type][]": "D",
        "sort[0][column]": "period",
        "sort[0][direction]": "desc",
        "length": 336
    }

    try:
        response = requests.get(
            API_URL,
            params=params,
            timeout=60
        )
    except requests.RequestException:
        raise RuntimeError(
            "Unable to connect to EIA API."
        ) from None

    if response.status_code != 200:
        raise RuntimeError(
            f"EIA API returned HTTP {response.status_code}"
        )

    records = response.json()["response"]["data"]

    if not records:
        raise ValueError("No EIA data received.")

    df = pd.DataFrame(records)

    df["period"] = pd.to_datetime(
        df["period"], utc=True
    )

    df["value"] = pd.to_numeric(
        df["value"], errors="coerce"
    )

    df = df.dropna(subset=["period", "value"])
    df = df.drop_duplicates(subset=["period"])
    df = df.sort_values("period")
    df = df.set_index("period").asfreq("h")

    return df


# 2. Predict next-hour electricity demand
def predict_live_demand():

    df = fetch_live_data()

    if len(df) < 168:
        raise ValueError("Insufficient historical data.")

    if df["value"].tail(168).isna().any():
        raise ValueError(
            "Missing recent hourly observations."
        )

    saved = joblib.load(MODEL_PATH)

    model = saved["model"]
    features = saved["features"]

    latest_time = df.index[-1]
    latest_demand = float(df["value"].iloc[-1])

    next_time = latest_time + pd.Timedelta(hours=1)

    input_data = pd.DataFrame([{
        "hour": next_time.hour,
        "day_of_week": next_time.dayofweek,
        "month": next_time.month,
        "lag_1": df["value"].iloc[-1],
        "lag_24": df["value"].iloc[-24],
        "lag_168": df["value"].iloc[-168],
        "rolling_mean_24": df["value"].tail(24).mean()
    }])

    prediction = float(
        model.predict(input_data[features])[0]
    )

    return {
        "source": "U.S. EIA",
        "region": "PJM",
        "unit": "MWh",
        "latest_time": latest_time.isoformat(),
        "latest_demand": round(latest_demand, 2),
        "forecast_time": next_time.isoformat(),
        "predicted_demand": round(prediction, 2),
        "model": "Random Forest",
        "metrics": saved["metrics"],
        "history": [
            {
                "time": timestamp.isoformat(),
                "demand": round(float(value), 2)
            }
            for timestamp, value in
            df["value"].tail(24).items()
        ]
    }


# 3. Test live data integration
if __name__ == "__main__":

    try:
        result = predict_live_demand()

        print("\n================================")
        print("LIVE EIA DATA INTEGRATION")
        print("================================")

        print("Source:", result["source"])
        print("Region:", result["region"])
        print("Latest time:", result["latest_time"])

        print(
            "Actual demand:",
            result["latest_demand"], "MWh"
        )

        print(
            "Forecast time:",
            result["forecast_time"]
        )

        print(
            "Predicted demand:",
            result["predicted_demand"], "MWh"
        )

        print("Model:", result["model"])
        print("================================")
        print("LIVE DATA TEST SUCCESSFUL")

    except Exception as error:
        print("Error:", str(error))

