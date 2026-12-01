import json, urllib.request
u = 'http://127.0.0.1:5001/analyze'
data = {'ambient': 30, 'assets': [{'name': 'T1', 'temperature': 95, 'vibration': 3, 'loading': 80}]}
req = urllib.request.Request(u, data=json.dumps(data).encode(), headers={'Content-Type': 'application/json'})
d = json.load(urllib.request.urlopen(req))
assert len(d['forecast']) == 24
assert abs(d['optimization']['energyBefore'] - d['optimization']['energyAfter']) < 1e-06
assert 0 <= d['alerts'][0]['confidence'] <= 100
print('AI smoke test passed')
