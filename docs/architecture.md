# AIGuard AI Architecture

## System overview

```mermaid
flowchart TB
    subgraph Client
        Vite[React 19 + Vite]
        Router[React Router]
        Auth[Session-based auth client]
        Charts[Recharts / Leaflet]
    end

    subgraph Backend
        Flask[Flask application]
        AuthAPI[Authentication blueprint]
        PreferencesAPI[User preferences blueprint]
        AQIAPI[AQI and health routes]
        AlertWorker[Independent pollution alert worker]
        RAG[RAG answer pipeline]
        Exposure[Exposure and health-risk modules]
    end

    subgraph Data and Services
        Mongo[(MongoDB Atlas)]
        OpenMeteo[Open-Meteo]
        Resend[Resend email API]
        OSRM[OpenStreetMap via OSRM]
        Model[Extra Trees joblib model]
        Chroma[(Persistent ChromaDB)]
        Gemini[Gemini embedding API]
        Groq[Groq chat generation]
    end

    Vite --> Router
    Vite --> Auth
    Vite --> Charts
    Vite -->|Axios /api requests| Flask
    Flask --> AuthAPI
    Flask --> PreferencesAPI
    Flask --> AQIAPI
    AlertWorker --> Mongo
    AlertWorker --> OpenMeteo
    AlertWorker --> Resend
    Flask --> RAG
    Flask --> Exposure
    AuthAPI --> Mongo
    PreferencesAPI --> Mongo
    AQIAPI --> OpenMeteo
    AQIAPI --> Model
    AQIAPI --> OSRM
    RAG --> Chroma
    RAG --> Gemini
    RAG --> Groq
```

## Frontend

The React application is mounted in `frontend/src/main.jsx`. `App.jsx` defines protected application routes and authentication behavior. `AppLayout.jsx` provides the sidebar, top navigation, theme state, logout behavior, mobile overlay, and main content outlet.

The frontend organizes functionality into pages and reusable components. Shared dashboard presentation styles are in `styles/tokens.css`, `styles/layout.css`, `styles/ui.css`, and `styles/dashboard.css`.

## Backend

`backend/app.py` creates the Flask application, loads the trained model and historical data at startup, registers authentication and preferences blueprints, and exposes AQI, forecast, location, trends, recommendation, RAG, exposure, and health-risk routes.

The authentication blueprint is in `backend/auth.py`. The account-preference blueprint is in `backend/user_preferences.py`. MongoDB access is centralized in `backend/database/connection.py`.

The standalone `backend/services/pollution_alert_worker.py` is started as a
separate always-on process. It checks enabled and verified account alert
settings on a configurable interval, obtains current AQI/pollutant data from
Open-Meteo, and sends threshold-crossing email through the shared Resend
service. A MongoDB lease serializes cycles across worker replicas.

## External integrations

- Open-Meteo provides geocoding, live air quality, forecast weather, and location conditions.
- OSRM route estimation is used for route distance and duration calculations.
- MongoDB Atlas stores accounts and account-specific preferences.
- Resend delivers verification and opted-in pollution alert emails.
- Gemini creates RAG query embeddings.
- ChromaDB stores retrieved knowledge documents.
- Groq generates final assistant responses.

## Data flow

1. The user loads the React application.
2. The frontend restores or checks authentication state through `/api/auth/me` or `/api/auth/session`.
3. Protected routes send credentialed API requests to Flask.
4. Flask checks the server-side session and reads or writes MongoDB where required.
5. Live routes retrieve Open-Meteo observations and apply the stored ML model.
6. Historical routes read the processed CSV loaded by Flask.
7. AI questions classify the topic, optionally retrieve ChromaDB documents, and call Groq for generation.
