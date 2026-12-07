# Authentication

Accounts are stored in the MongoDB `users` collection. Email addresses are
normalized to lowercase and protected by a unique index. Passwords are stored
as Werkzeug password hashes; API responses never include password hashes.
Signup requires a name, valid email address, and password of 8 to 128
characters.

Set `MONGO_URI`, `MONGO_DB_NAME`, and a long random `SECRET_KEY` in
`backend/.env`. The app fails at startup if `SECRET_KEY` is missing. Session
cookies are HttpOnly and SameSite=Lax. Set `AIGUARD_COOKIE_SECURE=true` when
serving over HTTPS; production mode defaults this setting to true.

The Vite development proxy keeps browser requests same-origin. For a
cross-origin deployment, set `VITE_API_BASE_URL` in the frontend and
`FRONTEND_ORIGIN` in the backend to the API base URL and exact frontend origin,
respectively. Flask-CORS permits credentialed requests only from that origin.
Cross-origin deployments default to `SameSite=None; Secure`; HTTPS is required.
The frontend Axios client sends cookies with requests. API data endpoints
require a signed-in session; `/api/health` and `/api/database/health` remain
public.

To migrate the existing SQLite accounts, run
`python scripts/migrate_sqlite_users_to_mongodb.py` from `backend`. The script
creates and verifies a rollback backup before reading accounts, preserves
existing password hashes, detects normalized-email conflicts, and can be
rerun safely. Do not remove the SQLite database or its backup until MongoDB
authentication has been verified.

## Legacy browser preferences

After signing in, users can explicitly migrate legacy browser preferences to
the currently signed-in account. Migration covers `aiguardHealthProfile`,
`aiguard_activity_preferences`, `aiguardPollutionAlertHistory`,
`aiguardLastPollutionAlert`, and `aiguardLastNotifiedSignature`. The theme key
and browser notification permission are not account preferences and are not
migrated.

The migration endpoint validates each section and only fills missing MongoDB
fields (empty alert-history and deduplication defaults may be initialized).
Existing values are never replaced. The frontend reads the account-scoped
MongoDB state back independently and removes each original localStorage key
only when its contents are verified for that account. Failed, invalid,
conflicting, or partial migrations leave the corresponding browser values in
place so the user can retry or review them.

## Email delivery

The reusable Resend sender reads `RESEND_API_KEY` and `MAIL_FROM` from the
backend environment. Set `MAIL_FROM=onboarding@resend.dev` for development
testing. Signup and email changes send verification links without blocking
account access. Verification tokens are stored as SHA-256 hashes, expire after
24 hours, and are single-use. Resend requests are limited to one per account
per minute. Set `FRONTEND_ORIGIN` to the frontend URL for verification links;
development defaults to `http://localhost:5173`.

`POST /api/auth/verify-email` consumes a token, while authenticated
`POST /api/auth/verification/resend` requests another link. Authenticated
`PUT /api/auth/email` requires the current password and resets verification
for a changed address. The `send_notification_email` service rejects delivery
unless the account address is verified. Signup and email-change responses
report whether the email service accepted the verification request; the resend
response does the same. Provider acceptance does not confirm inbox delivery,
and delivery webhooks/status tracking are not configured. Existing browser
notifications are separate and are unaffected.

## Automatic pollution alert email

In-app notifications and email alerts are independent channels. Users choose
each channel, configure shared AQI/pollutant thresholds, and select a dedicated
monitoring location in Pollution Alerts. That location is saved in
`user_preferences.notification_location`, not in the permanent health profile.
Only verified registered addresses receive email; the worker reloads the
address and verification state from MongoDB before sending. The shared Resend
sender uses `RESEND_API_KEY` and `MAIL_FROM`, with Resend idempotency keys for
safe retries. The user-initiated test-email endpoint is limited to one request
per account every five minutes and confirms provider acceptance only.

Run `python -m services.pollution_alert_worker` from `backend` as a separate,
always-on process; running Flask alone does not start background monitoring.
The worker checks current Open-Meteo readings every
`POLLUTION_ALERT_POLL_INTERVAL_SECONDS` seconds (default 900, minimum 60,
maximum 86400). It monitors users with either notification channel enabled,
using the dedicated location and configured thresholds. In-app entries and
read state are stored in `pollution_alert_notifications`; active conditions
are uniquely indexed to prevent repeated notifications until the condition
clears and crosses again. `pollution_alert_email_events` stores retryable email
events with a TTL index, and `worker_leases` ensures only one replica
processes a polling cycle at a time. `worker_status` publishes a heartbeat so
the API can report whether the monitor has checked in recently. Successful
email sends remain represented in the existing pollution alert history.

Configure `FRONTEND_BASE_URL` (HTTPS in production), `RESEND_API_KEY`,
`MAIL_FROM`, and the MongoDB settings for the worker process. Email delivery
is deferred from 22:00 to 07:00 using the saved monitoring location's timezone.
In-app alert history is still recorded immediately.

### Password reset

`POST /api/auth/password-reset/request` accepts an email address and returns
the same generic `202` response whether or not an account exists. Requests are
limited to five per IP-address bucket every 15 minutes, with a one-minute
per-account email cooldown. `POST /api/auth/password-reset/validate` checks a
token and `POST /api/auth/password-reset/confirm` changes the password. These
endpoints do not require a signed-in session.

Reset tokens are generated with a cryptographically secure random source. The
`password_reset_tokens` collection stores only the SHA-256 token hash, user
ObjectId, creation time, and 30-minute expiration, with a unique hash index
and TTL index. Only one reset token per user is retained. The separate
`password_reset_rate_limits` collection stores short-lived request counts
using an HMAC of the client IP address; it has a TTL index. Token validation
also checks expiration directly, so TTL cleanup timing cannot make an expired
token usable. Reset links use `FRONTEND_BASE_URL`, falling back to
`FRONTEND_ORIGIN`; configure the frontend base URL explicitly for production
and use HTTPS. The existing Resend sender (`RESEND_API_KEY` and `MAIL_FROM`)
delivers the link; passwords are never emailed. Delivery errors are logged
without tokens and return the same generic response. Successful resets
increment the user's `auth_version`, invalidating existing sessions; the user
must sign in again.

The currently selected AQI location is persisted in browser localStorage under
an account-scoped key so it is shared across authenticated pages and survives
refreshes. GPS selections, including precise coordinates, remain in that
browser state and are not written to the user's MongoDB profile. The selection
records coordinates, a display name, GPS/manual type, and update time.

## Isolated MongoDB test configuration

The existing development/production connection remains controlled by `MONGO_URI`
and `MONGO_DB_NAME`. For isolated test-mode connections, set
`MONGODB_TEST_MODE=true` and provide `MONGODB_TEST_URI` with an optional URI
database path of `aiguard_test_db`. Test mode always selects the fixed
`aiguard_test_db`; it never falls back to `MONGO_URI` or `MONGO_DB_NAME`.
Configuration is rejected if the URI names another database or if
`MONGO_DB_NAME` is configured as `aiguard_test_db`.
