from live_data import predict_live_demand
from flask import Flask, request, jsonify
import numpy as np, pandas as pd
from sklearn.ensemble import RandomForestRegressor, RandomForestClassifier
from sklearn.metrics import mean_absolute_error, mean_squared_error, precision_recall_fscore_support
app = Flask(__name__)
rng = np.random.default_rng(42)
n = 2400
h = np.arange(n) % 24
temp = rng.normal(30, 5, n)
load = 220 + 65 * np.sin((h - 7) * np.pi / 12) + 2 * (temp - 30) + rng.normal(0, 8, n)
df = pd.DataFrame({'hour': h, 'temperature': temp, 'load': load}).drop_duplicates().dropna()
X = df[['hour', 'temperature']]
y = df.load
cut = int(len(df) * 0.8)
reg = RandomForestRegressor(n_estimators=60, random_state=42).fit(X.iloc[:cut], y.iloc[:cut])
pred = reg.predict(X.iloc[cut:])
t = rng.uniform(35, 110, n)
v = rng.uniform(0, 12, n)
l = rng.uniform(30, 130, n)
faults = ((t > 85) | (v > 8) | (l > 110)).astype(int)
F = pd.DataFrame({'temperature': t, 'vibration': v, 'loading': l})
clf = RandomForestClassifier(n_estimators=60, random_state=42).fit(F.iloc[:1920], faults[:1920])
p, r, f, _ = precision_recall_fscore_support(faults[1920:], clf.predict(F.iloc[1920:]), average='binary', zero_division=0)
metrics = {'MAE': float(mean_absolute_error(y.iloc[cut:], pred)), 'RMSE': float(np.sqrt(mean_squared_error(y.iloc[cut:], pred))), 'precision': p, 'recall': r, 'F1': f, 'dataset': 'Synthetic; chronological load holdout and independent fault holdout'}

@app.get('/metrics')
def evaluation():
    return jsonify(metrics)

@app.post('/analyze')
def analyze():
    d = request.get_json()
    a = d['assets']
    hours = list(range(24))
    forecast = reg.predict(pd.DataFrame({'hour': hours, 'temperature': [float(d['ambient'])] * 24}))
    alerts = []
    for asset in a:
        x = pd.DataFrame([{k: float(asset[k]) for k in ['temperature', 'vibration', 'loading']}])
        prob = float(clf.predict_proba(x)[0, 1])
        alerts.append({'asset': asset['name'], 'confidence': round(prob * 100, 2), 'event': 'Synthetic fault risk', 'status': 'Review' if prob >= 0.5 else 'Monitor'})
    before = forecast.copy()
    after = before.copy()
    for _ in range(100):
        hi = int(np.argmax(after))
        lo = int(np.argmin(after))
        amount = min(1.0, max(0.0, (after[hi] - after[lo]) / 2), max(0.0, after[hi] - before[hi] * 0.9))
        after[hi] -= amount
        after[lo] += amount
    return jsonify({'forecast': forecast.tolist(), 'alerts': alerts, 'optimization': {'before': before.tolist(), 'after': after.tolist(), 'peakReduction': float(100 * (max(before) - max(after)) / max(before)), 'energyBefore': float(sum(before)), 'energyAfter': float(sum(after))}, 'metrics': metrics})
@app.get('/live-demand')
def live_demand():
    try:
        result = predict_live_demand()
        return jsonify(result)
    except Exception:
        return jsonify({
            'error': 'Unable to retrieve live demand data'
        }), 503

if __name__ == '__main__':
    app.run(port=5001)
