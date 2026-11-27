# Authentication

The app stores account names, normalized email addresses, and Werkzeug-hashed
passwords in `backend/data/users.sqlite3`. The database is created on first
startup and is excluded from Git. Sign-up requires a name, email address, and
password of at least eight characters. Sign-in uses the email address and
password.

For local development, the server creates a temporary session-signing key if
`AIGUARD_SESSION_SECRET` is not set. Set this variable to a long, random value
for deployments and keep it outside source control. Set
`AIGUARD_COOKIE_SECURE=true` when serving the app over HTTPS. Production mode
refuses to start without `AIGUARD_SESSION_SECRET`.

The browser session cookie is HTTP-only and same-site. API data endpoints
require a signed-in session; `/api/health` remains public for health checks.
Email verification, password recovery, and login rate limiting are not yet
implemented, so add those before using this as a public production service.
