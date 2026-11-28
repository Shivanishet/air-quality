# Security and Authentication Documentation

## Authentication

AIGuard AI uses Flask server-side signed sessions rather than JWT bearer tokens.

- `/api/auth/signup` validates name, email, and password, hashes the password with Werkzeug, creates the MongoDB user, and starts a permanent session.
- `/api/auth/login` normalizes the email, verifies the stored password hash, and establishes the session.
- `/api/auth/me` and `/api/auth/session` validate and return the signed-in account.
- `/api/auth/logout` clears the session.
- Protected API routes require a `user_id` value in the session.

Password hashes are stored in MongoDB. Email uniqueness is enforced by a unique normalized-email index.

## Authorization

Account-scoped preference and health-profile routes derive the account identity from the server-side session. The code rejects client-supplied `user_id` values and validates all account-specific payload fields.

Auth, preference, and database health responses use no-store cache headers where implemented.

## Sessions and cookies

The Flask application configures:

- `HttpOnly` session cookies
- Configurable `SameSite`
- Configurable `Secure`
- A permanent session lifetime of 14 days

Cross-origin cookie behavior must use matching frontend/backend HTTPS origins and should be configured only during approved Stage 5 deployment work.

## MongoDB

MongoDB credentials are read from `MONGO_URI` and never hardcoded in application responses. The database name comes from `MONGO_DB_NAME` or defaults to `aiguard_db`.

The database helper uses a five-second MongoDB server-selection timeout and exposes only health status through `/api/database/health`.

## CORS

Flask-CORS is used for credentialed cross-origin requests when `FRONTEND_ORIGIN` is configured. Production CORS should allow only the exact deployed frontend origin.

## Secrets

Never commit:

- `.env`
- MongoDB connection strings
- Groq or Gemini API keys
- Flask `SECRET_KEY`
- Private certificates or credentials

The repository ignore rules cover environment and credential files. Frontend `VITE_*` values are browser-visible and must not contain secrets.

## API and error handling

- Request JSON and route parameters are validated.
- Database failures are logged by exception type and return generic client messages.
- Database health checks do not expose connection details.
- Authentication responses use generic invalid-credential messages.

Some legacy route catch blocks still include upstream error text or print exception details. A final production error-handling pass should remove diagnostic leakage before deployment.

## Current security checklist

- [ ] Rotate any credential that was previously committed or shared locally
- [ ] Configure HTTPS in the deployed environment
- [ ] Set a strong random `SECRET_KEY`
- [ ] Set exact production CORS origin
- [ ] Secure session cookies for cross-origin HTTPS
- [ ] Restrict MongoDB network access
- [ ] Keep Groq and Gemini keys server-side only
- [ ] Remove development debug mode
- [ ] Add WSGI hosting
- [ ] Run dependency and application security checks

These deployment items are intentionally deferred to approved Stage 5 work.
