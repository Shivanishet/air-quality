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

Email verification, password recovery, and login rate limiting are not yet
implemented; add these before using this as a public production service.
