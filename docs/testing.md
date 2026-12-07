# Testing Summary

## Backend

Command:

```powershell
cd backend
./venv/Scripts/python.exe -m unittest discover -s tests -v
```

Latest result:

- 38 tests run
- 38 passed
- 0 failed
- Completed in 8.445 seconds

Coverage includes authentication, password and session behavior, MongoDB health, CORS preflight, protected API routes, health profiles, activity preferences, pollution alerts, legacy migration safety, and database failure handling.

Focused email-alert worker coverage includes verified/unverified accounts,
disabled preferences, independent per-user thresholds, AQI and pollutant
crossings, non-crossings, repeated alert suppression and re-crossing, Resend
failure retry with a stable idempotency key, saved alert history, and
single-worker MongoDB lease behavior. These tests use in-memory fake MongoDB
collections and mocked email delivery; they do not send real email or access a
production database. Live MongoDB/Open-Meteo/Resend integration has not been
run.

## Frontend

Command:

```powershell
cd frontend
npm test
```

Latest result:

- 6 tests run
- 6 passed
- 0 failed
- Completed in approximately 469 ms

The tests cover legacy preference migration behavior, including verified MongoDB read-back, failed migrations, retry behavior, account changes, invalid values, and section conflicts.

## Lint

Command:

```powershell
cd frontend
npm run lint
```

Latest result: passed with no reported lint errors.

## Production build

Command:

```powershell
cd frontend
npm run build
```

Latest result: passed.

Vite generated `frontend/dist/` and reported a bundle-size warning for the main JavaScript chunk. The build itself succeeded. This warning should be reviewed before a production optimization pass but is not a test failure.

## Not yet verified

The following Stage 4 and Stage 5 items require separate explicit testing or approval:

- Full browser end-to-end authentication across deployed origins
- Live Open-Meteo requests against the selected deployment environment
- Live Groq and Gemini integrations
- MongoDB Atlas connectivity in the deployed environment
- Production WSGI startup
- Final cross-browser responsive and accessibility testing
- Security review of deployed infrastructure
