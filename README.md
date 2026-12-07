# AIGuard AI

AIGuard AI is a full-stack air-quality dashboard for Bengaluru. It combines live pollutant observations, 24-hour AQI forecasting, historical analysis, health-aware recommendations, exposure calculations, intelligent pollution alerts, a RAG-based AI assistant, and account-level preferences.

## Problem statement

Air-quality information is often fragmented across technical sources and is difficult to translate into practical everyday decisions. AIGuard AI provides live and historical AQI context alongside forecast, health, exposure, and personalized activity features in one interface.

## Key features

- Live Bengaluru AQI and pollutant readings from Open-Meteo
- 24-hour AQI forecasts using an Extra Trees model
- Historical AQI tables and pollution trend summaries
- Health-aware recommendations and personalized profiles
- Exposure and health-risk calculations
- Smart activity planning and pollution simulation
- City search, location weather, pollution hotspots, and route estimates
- Pollution alerts with browser notifications, saved history, and opt-in
  background email monitoring with configurable AQI/pollutant thresholds
- RAG-assisted AI assistant using ChromaDB, Gemini embeddings, and Groq
- Session-based authentication and MongoDB-backed user preferences

## Technology stack

### Frontend

- React 19
- Vite 8
- React Router
- Axios
- Recharts
- Leaflet and React Leaflet
- Lucide React
- Node.js test runner
- ESLint

### Backend

- Flask
- PyMongo and MongoDB Atlas
- Flask-CORS
- pandas, NumPy, joblib
- scikit-learn
- ChromaDB
- Google Gemini embeddings
- Groq OpenAI-compatible generation
- requests

## Architecture

```mermaid
flowchart LR
    Browser[React frontend] -->|HTTP and session cookies| Flask[Flask API]
    Browser -->|Browser notifications| Browser
    Flask --> Mongo[(MongoDB Atlas)]
    Flask --> Model[Extra Trees model]
    Flask --> OpenMeteo[Open-Meteo APIs]
    Flask --> RAG[RAG pipeline]
    RAG --> Chroma[(ChromaDB)]
    RAG --> Gemini[Gemini embeddings]
    RAG --> Groq[Groq generation]
```

The frontend runs in `frontend/`. The Flask application and blueprints run from `backend/`. MongoDB stores accounts and preferences. The AQI model is loaded from `backend/models/extra_trees_aqi_model.pkl`. Open-Meteo supplies live and historical data. The RAG assistant retrieves from the persistent ChromaDB collection and generates with Groq.

## Repository layout

```text
frontend/
  src/
  tests/
backend/
  app.py
  auth.py
  user_preferences.py
  database/
  exposure/
  rag/
  scripts/
  tests/
  data/
  models/
  knowledge_base/
docs/
```

## Local installation

### Prerequisites

- Python 3.11 or newer
- Node.js 20 or newer
- npm
- MongoDB Atlas access or another reachable MongoDB deployment

### Backend setup

```powershell
cd backend
python -m venv venv
./venv/Scripts/Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
python app.py
```

The current local development entry point uses `127.0.0.1:5001`. In production, a separate WSGI deployment should replace the Flask development server; Stage 5 production preparation has not been implemented.

Automatic pollution monitoring is a separate, always-on process. It evaluates
enabled in-app and email channels independently. Start it in a second backend
terminal during development:

```powershell
cd backend
./venv/Scripts/Activate.ps1
python -m services.pollution_alert_worker
```

In production, deploy this command as a persistent worker service alongside
the Flask API. The worker polls every 900 seconds by default; configure
`POLLUTION_ALERT_POLL_INTERVAL_SECONDS` (60-86400). It uses the same MongoDB,
`RESEND_API_KEY`, and `MAIL_FROM` settings as the backend. `FRONTEND_BASE_URL`
must point to the deployed HTTPS frontend so emails can link back to its alert
page. Email delivery is deferred between 22:00 and 07:00 in each saved
monitoring location's timezone; in-app alert history remains immediately
available. Running Flask by itself does not run background email monitoring.

### Frontend setup

```powershell
cd frontend
npm install
Copy-Item .env.example .env
npm run dev
```

Leave `VITE_API_BASE_URL` empty for local Vite proxy use. The Vite proxy forwards `/api` to `http://127.0.0.1:5001`.

Set `VITE_API_BASE_URL=https://api.example.com/api` only for a separately hosted frontend/backend setup.

## MongoDB configuration

Set `MONGO_URI` to a MongoDB Atlas connection string and `MONGO_DB_NAME` to the target database. The application creates:

- A unique normalized-email index in `users`
- A unique `user_id` index in `user_preferences`

The worker creates `pollution_alert_email_events`, `pollution_alert_notifications`,
`worker_leases`, and `worker_status` collections as needed. MongoDB credentials
must remain in environment variables and must never be committed.

## Environment variables

### Backend

| Variable | Purpose |
|---|---|
| `MONGO_URI` | MongoDB Atlas or MongoDB connection string |
| `MONGO_DB_NAME` | MongoDB database name |
| `SECRET_KEY` | Flask session signing secret |
| `GEMINI_API_KEY` | Gemini embeddings for RAG retrieval |
| `GROQ_API_KEY` | Groq answer generation |
| `FRONTEND_ORIGIN` | Exact allowed browser origin for credentialed CORS |
| `SESSION_COOKIE_SAMESITE` | Session cookie SameSite value |
| `AIGUARD_COOKIE_SECURE` | Whether the session cookie uses Secure |
| `RESEND_API_KEY` | Existing Resend API key for verification and alert email |
| `MAIL_FROM` | Existing verified Resend sender address |
| `FRONTEND_BASE_URL` | Frontend origin used in email links (HTTPS in production) |
| `POLLUTION_ALERT_POLL_INTERVAL_SECONDS` | Independent worker polling interval (default 900) |

`backend/rag/config.py` currently requires both Gemini and Groq keys during backend startup.

### Frontend

| Variable | Purpose |
|---|---|
| `VITE_API_BASE_URL` | API base URL, or empty for same-origin/Vite proxy use |

No API key should be placed in `VITE_*` variables because Vite exposes frontend environment values to browser code.

## Testing

```powershell
cd backend
./venv/Scripts/python.exe -m unittest discover -s tests -v

cd ../frontend
npm test
npm run lint
npm run build
```

The latest local verification results are summarized in [docs/testing.md](docs/testing.md).

## Deployment

Deployment should remain manual until Stage 5 is approved. The recommended
architecture is a static React deployment, a separately hosted Flask service,
MongoDB Atlas, and a persistent worker service running
`python -m services.pollution_alert_worker`. The worker must be configured and
kept alive by the hosting platform; it is not started by Flask.

Do not commit `.env`, credentials, or private keys. Configure environment variables through the hosting platform. Full Stage 5 deployment instructions and rollback procedures are outside the implemented scope.

## Documentation

- [Architecture](docs/architecture.md)
- [API documentation](docs/api.md)
- [Machine learning](docs/machine-learning.md)
- [Security and authentication](docs/security.md)
- [Testing](docs/testing.md)
- [Presentation and demonstration](docs/demo.md)
