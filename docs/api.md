# API Documentation

All endpoints use JSON unless noted. The backend default development origin is `http://127.0.0.1:5001`.

## Authentication behavior

Session authentication is enforced globally for protected `/api/*` routes by `require_signed_in_user`. Public routes include `/api/health` and `/api/database/health`; authentication blueprints and explicitly public health routes are excluded from the guard.

| Endpoint | Method | Purpose | Authentication |
|---|---|---|---|
| `/` | GET | API status | No |
| `/api/health` | GET | Application and model health | No |
| `/api/database/health` | GET | MongoDB connection health | No |
| `/api/auth/signup` | POST | Create an account | No |
| `/api/auth/login` | POST | Start a session | No |
| `/api/auth/me` | GET | Return the current account | Yes |
| `/api/auth/session` | GET | Return the current account | Yes |
| `/api/auth/logout` | POST | Clear the session | No |
| `/api/search-city` | GET | Search Open-Meteo cities | Yes |
| `/api/location-conditions` | GET | Get current weather conditions | Yes |
| `/api/route` | GET | Estimate a route | Yes |
| `/api/current` | GET | Return current AQI and pollutants | Yes |
| `/api/forecast` | GET | Return 24-hour AQI forecast | Yes |
| `/api/history` | GET | Query historical observations | Yes |
| `/api/trends` | GET | Return trend analysis | Yes |
| `/api/recommendations` | GET/POST | Return health-aware recommendations | Yes |
| `/api/ask` | POST | Generate an AI answer | Yes |
| `/api/exposure` | POST | Calculate pollutant exposure | Yes |
| `/api/health-risk` | POST | Calculate personalized health risk | Yes |

The preferences endpoints are authenticated and scoped to the server-side `user_id` session:

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/preferences/health-profile` | GET/PUT | Read or update the health profile |
| `/api/preferences/activity-preferences` | GET/PUT | Read or update activity preferences |
| `/api/preferences/pollution-alerts` | GET | Read alert settings and history |
| `/api/preferences/pollution-alerts/enabled` | PUT | Enable or disable alerts |
| `/api/preferences/pollution-alerts/history-events` | POST | Record alert history |
| `/api/preferences/pollution-alerts/notification-check` | POST | Check notification deduplication |
| `/api/preferences/pollution-alerts/history` | DELETE | Clear alert history |
| `/api/preferences/pollution-alerts/signature` | DELETE | Clear alert notification signature |
| `/api/preferences/legacy-migration` | POST | Import verified legacy browser preferences |
| `/api/preferences/legacy-migration-state` | GET | Report legacy migration state |

## Example requests

### Health check

`GET /api/health`

```json
{
  "status": "healthy",
  "model": "Extra Trees",
  "features": 39
}
```

### Sign up

`POST /api/auth/signup`

```json
{
  "name": "Example User",
  "email": "user@example.com",
  "password": "replace-with-user-password"
}
```

Successful response:

```json
{
  "user": {
    "id": "MongoDB ObjectId",
    "name": "Example User",
    "email": "user@example.com",
    "created_at": "ISO-8601 timestamp",
    "last_login": "ISO-8601 timestamp"
  }
}
```

### Health profile

`PUT /api/preferences/health-profile`

```json
{
  "health_profile": {
    "age_group": "18_60",
    "respiratory_sensitivity": "none",
    "activity_level": "moderate",
    "exposure_hours": 2
  }
}
```

### AI assistant

`POST /api/ask`

```json
{
  "question": "What health precautions should I take when AQI is unhealthy?",
  "location_context": "Bengaluru, current AQI: 175"
}
```

The assistant response includes `question`, `answer`, `system`, and `status` fields. For air-quality questions, the backend attempts RAG retrieval before Groq generation.
