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
| `/api/auth/verify-email` | POST | Verify an email token | No |
| `/api/auth/verification/resend` | POST | Request a new verification email | Yes |
| `/api/auth/password-reset/request` | POST | Request a password-reset email | No |
| `/api/auth/password-reset/validate` | POST | Validate a reset token | No |
| `/api/auth/password-reset/confirm` | POST | Set a new password with a reset token | No |
| `/api/auth/email` | PUT | Change the account email | Yes |
| `/api/search-city` | GET | Search Photon places, localities, and cities | Yes |
| `/api/location-conditions` | GET | Get current weather conditions | Yes |
| `/api/reverse-geocode` | GET | Resolve a readable place using rounded lookup coordinates | Yes |
| `/api/route` | GET | Estimate a route | Yes |
| `/api/commute/recommendation` | POST | Compare forecast-aware commute times and supported routes | Yes |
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
| `/api/preferences/activity-preferences/schedule` | POST | Add one activity to the authenticated user's schedule |
| `/api/preferences/activity-preferences/schedule/<id>` | PUT/DELETE | Update or remove one activity without replacing other entries |
| `/api/preferences/air-quality-location` | GET/PUT/DELETE | Read, save, or reset the account air-quality location |
| `/api/preferences/pollution-alerts` | GET | Read alert settings and history |
| `/api/preferences/pollution-alerts/enabled` | PUT | Enable or disable alerts |
| `/api/preferences/pollution-alerts/browser-enabled` | PUT | Enable or disable browser alerts without changing other channels |
| `/api/preferences/pollution-alerts/email-settings` | PUT | Save email alert opt-in, thresholds, and monitored location |
| `/api/preferences/pollution-alerts/notification-settings` | PUT | Save in-app/email channels, thresholds, and dedicated monitoring location |
| `/api/preferences/pollution-alerts/notifications` | GET | Read notification history, unread count, email status, and worker heartbeat |
| `/api/preferences/pollution-alerts/notifications/<id>/read` | PUT | Mark one in-app notification as read |
| `/api/preferences/pollution-alerts/notifications/read-all` | PUT | Mark all in-app notifications as read |
| `/api/preferences/pollution-alerts/notifications/<id>` | DELETE | Delete one notification |
| `/api/preferences/pollution-alerts/test-email` | POST | Send a rate-limited test to the verified registered email |
| `/api/preferences/pollution-alerts/history-events` | POST | Record alert history |
| `/api/preferences/pollution-alerts/notification-check` | POST | Check notification deduplication |
| `/api/preferences/pollution-alerts/history` | DELETE | Clear alert history |
| `/api/preferences/pollution-alerts/signature` | DELETE | Clear alert notification signature |
| `/api/preferences/legacy-migration` | POST | Import verified legacy browser preferences |
| `/api/preferences/legacy-migration-state` | GET | Report legacy migration state |

`GET /api/preferences/activity-preferences` returns an `activity_preferences`
object. `PUT` accepts the same object under the `activity_preferences` key.
Weekly schedules contain up to 21 entries with `day`, `activity`,
`start_hour`, `end_hour`, and `duration_minutes`. Activities may be
`walking`, `running`, `cycling`, `outdoor_work`, or `custom`; custom entries
require `custom_activity_name` (up to 80 characters). Entries may include
optional `notes` (up to 500 characters). Durations are whole minutes from 15
through 360 and must fit inside the selected time window. Saved entries have
stable `id`, `created_at`, and `updated_at` values. The schedule-specific
POST, PUT, and DELETE routes modify one entry at a time; writes are scoped to
the authenticated user and guarded against concurrent schedule changes.
Overlapping activities are rejected, while separate activities on the same
day are supported. Date-specific recommendations may additionally include
`scheduled_date` (`YYYY-MM-DD`), offset-qualified `start_time` and `end_time`
timestamps, and an IANA `time_zone`; these fields must match the weekday,
hour bounds, and duration. Recommendation windows use forecast data and
account-based activity thresholds, avoid saved activity time conflicts, and
are limited to complete windows within the forecast date. Schedule data
remains in the authenticated user's existing preferences document.

`/api/preferences/air-quality-location` stores the selected location name,
source, and coordinates rounded to six decimal places. Reverse geocoding uses
coordinates rounded to two decimal places for locality lookup; the AQI request
uses the selected coordinates rather than the rounded lookup coordinates.
Browser GPS is requested only after the user selects the current-location action.
The selected location also persists in account-scoped browser storage across
pages and refreshes. GPS-selected coordinates are not stored in the user's
MongoDB profile.

Password reset requests return the same generic response for registered and
unregistered email addresses. Reset tokens are single-use, expire after 30
minutes, and are stored only as hashes. Requests are rate-limited; successful
password changes invalidate existing sessions and require the user to sign in
again. Reset links are sent by the configured Resend sender and use
`FRONTEND_BASE_URL` (or `FRONTEND_ORIGIN` as a fallback).

In-app, browser, and email pollution alerts are independent channels. The
`PUT /api/preferences/pollution-alerts/enabled` and
`PUT /api/preferences/pollution-alerts/browser-enabled` endpoints update only
their respective channel preference. Email settings are saved separately by
`PUT /api/preferences/pollution-alerts/email-settings`. The unified
`PUT /api/preferences/pollution-alerts/notification-settings` accepts
`alerts_enabled`, `email_alerts_enabled`, `email_alert_preferences` (an AQI
rule and one rule for each supported pollutant), an optional
`browser_alerts_enabled`, and a selected `location`.
It stores the dedicated `notification_location` under `user_preferences`;
this is not written to the permanent health profile. In-app notifications are
independent of email. Browser notifications require browser permission and
work only while AIGuard is open; background push is not configured. Email is
sent only for supported pollution threshold alerts, to the registered address
after its verification status is checked from MongoDB.

`POST /api/preferences/pollution-alerts/notification-check` accepts an
optional `channel` (`in_app` or `browser`). Each channel has separate
deduplication state, so disabling in-app alerts does not suppress browser
notifications.

The notification-center API returns the most recent 100 records and the
unread count. Read state and delivery status are persisted in
`pollution_alert_notifications`; the existing embedded `alert_history` remains
available for older/browser-generated records. The test-email endpoint has a
five-minute per-account cooldown and reports whether Resend accepted the
request, not whether the message reached the inbox.

Example settings body:

```json
{
  "alerts_enabled": true,
  "email_alerts_enabled": true,
  "email_alert_preferences": {
    "aqi": { "enabled": true, "threshold": 100 },
    "pollutants": {
      "pm2_5": { "enabled": true, "threshold": 15 },
      "pm10": { "enabled": true, "threshold": 45 },
      "carbon_monoxide": { "enabled": false, "threshold": 4000 },
      "nitrogen_dioxide": { "enabled": false, "threshold": 25 },
      "sulphur_dioxide": { "enabled": false, "threshold": 40 },
      "ozone": { "enabled": false, "threshold": 100 }
    }
  },
  "location": {
    "name": "Indiranagar",
    "admin1": "Karnataka",
    "country": "India",
    "latitude": 12.9716,
    "longitude": 77.6412,
    "timezone": "Asia/Kolkata"
  }
}
```

Run the independent monitor from `backend` with
`python -m services.pollution_alert_worker`. It polls Open-Meteo on the
`POLLUTION_ALERT_POLL_INTERVAL_SECONDS` interval (default 900 seconds), checks
users with either notification channel enabled, and stores threshold-crossing
events in `pollution_alert_notifications`. Email delivery additionally
requires an enabled preference and a verified registered address. A MongoDB
lease and a unique active-condition index prevent duplicate events; Resend
idempotency keys make email retries safe. The worker publishes a heartbeat in
`worker_status`; the API only reports it active while the heartbeat is fresh.
The worker does not run as part of Flask request handling. Production must run
this command as an always-on worker service alongside the API.

`GET /api/search-city?name=...` searches Photon place features, including points
of interest and streets. Optional `latitude` and `longitude` parameters bias
ranking toward the active location; they do not restrict results or select one.
Search responses include place name, locality, district, city, and coordinates.

`GET /api/route` returns up to three driving alternatives from the public OSRM
router, including each provider-supplied GeoJSON coordinate sequence, distance,
and a distance-based duration estimate. Route responses do not include road
names or live traffic. The map uses these returned geometries; it does not draw
straight-line or generated routes.

## Example requests

### Smart commute recommendation

`POST /api/commute/recommendation`

```json
{
  "origin": { "latitude": 12.97, "longitude": 77.59 },
  "destination": { "latitude": 13.02, "longitude": 77.64 }
}
```

The endpoint retrieves supported OSRM route alternatives and evaluates available
hourly model forecasts at sampled points along each route. It returns the
comparatively preferred departure, route/time comparisons, AQI-hour estimates,
planning-boundary context, and limitations. AQI-hours are an estimated route
comparison proxy, not measured personal exposure. If route or forecast coverage
is insufficient, `recommendation_available` is false with an explanation.
Route-comparison records include their OSRM geometry so the map associates
sampled AQI only with the route that produced it. The map displays an AQI
comparison only when multiple route alternatives have sufficient sampled
forecast coverage.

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
    "email_verified": false,
    "created_at": "ISO-8601 timestamp",
    "last_login": "ISO-8601 timestamp"
  },
  "verification_email": {
    "status": "accepted",
    "message": "The email service accepted the request; inbox delivery is not confirmed."
  }
}
```

`verification_email.status` is `accepted` when the provider accepted the
request and `not_accepted` when it did not. Provider acceptance is not proof of
inbox delivery. Verification links expire after 24 hours and can be used once;
resend is authenticated and limited to one request per minute. A successful
`POST /api/auth/verify-email` response returns `email_verified: true`; invalid,
expired, or reused tokens return an error.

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
