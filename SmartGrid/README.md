# Smart Grid Analytics — research prototype
Windows / VS Code setup: install Node.js 20+, Python 3.11+, MongoDB Community Server and start its service. Open this folder in VS Code. Use three terminals if needed.

Terminal 1 (PowerShell):
```
cd ai_service
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe app.py
```
Terminal 2 (from project root):
```
cd backend
Copy-Item .env.example .env
notepad .env
```
Set your own admin password and random JWT secret (at least 32 characters). Save. Then:
```
npm install
npm start
```
Open http://localhost:3000 and sign in as admin with your configured password. Click Run simulation. Use ERP dropdown to create, edit, delete and export records. Workforce assignments are represented by work order assignees. Create viewer/operator accounts to test permissions. MongoDB must be running; Python service must be running for simulation. Do not open index.html directly.

## Scope and limitations
All 12 report collections are created. Models train on generated synthetic data at Python startup; metrics are holdout metrics, not real-world accuracy. Demand shifting conserves total energy and reduces peak demand, not total consumption. Digital twin is an asset-linked status representation, not a physics-based grid solver. ERP is basic CRUD and billing arithmetic; no external ERP, payment, automated procurement or inventory transactions. Monitoring is synthetic. No live IoT or SCADA. Local demo only; production security, TLS, audit trails, backups, and validation remain future work. The frontend was rebuilt using the uploaded CSS as a base. No claim of measured operational savings or production readiness.

## Testing
Run `python tests/test_ai.py` from root using the AI environment after starting Python service. Run `node --check backend/server.js` and `node --check frontend/script.js`. Manual integration: login, simulate, create work order, refresh browser and verify persistence, create viewer and verify writes denied, export CSV, generate report. Record browser load time, API latency, database latency, resource usage and throughput on your machine; no benchmark results are supplied.
