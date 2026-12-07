# Implementation Plan: Connected Health-Aware Air-Quality Guidance

**Date**: 2026-12-02
**Workspace**: `C:\Users\shiva\Desktop\aiguard-ai`
**Source**: User's existing-product extension request (no separate `spec.md`)

## Summary

Improve the existing AIGuard experience by making its saved, optional health/lifestyle profile meaningfully inform recommendations and by giving the existing RAG assistant accurate, clearly sourced current, forecast, planned-activity, and—only with explicit user opt-in—saved-profile context. Reuse the current React/JavaScript frontend, Flask/Python API, MongoDB Atlas session-scoped preferences, Extra Trees model, Groq generation, ChromaDB/Gemini retrieval, Open-Meteo data, and existing routes. Keep current endpoint behavior compatible; add only optional request fields and server-side behavior.

The working tree already contains substantial, uncommitted product work. In particular, the current `backend/user_preferences.py`, `backend/tests/test_user_preferences.py`, and `frontend/src/components/HealthProfile.jsx` contain an expanded optional profile contract (exact age, reported respiratory conditions, occupation, commute and outdoor activity/exposure fields). The frontend planner also already uses several of those fields. Treat those edits as the starting point: inspect and preserve them, verify what is already complete, and implement only gaps. Do not reset, discard, stash, overwrite, or stage the pre-existing edits.

## Scope and Evidence

### In scope

- Confirm optional profile fields persist and round-trip for the signed-in account, retain legacy profile compatibility, and stay optional.
- Make the existing recommendations endpoint use saved profile/lifestyle inputs consistently; align the browser planner's conservative thresholds with the backend policy and prove recommendation changes with tests.
- Enhance the existing assistant request/prompt path with real current readings, forecast facts, and planned activity context. The saved profile is included in the AI prompt only after a clear, affirmative user opt-in. The server must read that profile for the authenticated session rather than trusting a profile supplied in the chat request.
- Connect profile, planner, recommendation, alerts, simulator, and chat through existing shared preferences and existing APIs; do not create parallel profile or schedule stores.
- Preserve environmental-data provenance, distinguish a planned activity from a live activity, state when measurements are missing, and retain educational/not-medical-advice language.
- Add focused backend and frontend validation plus the existing full frontend checks.

### Out of scope

- Retraining, changing, or replacing the Extra Trees model or its feature set.
- Replacing Flask, React/JavaScript, MongoDB Atlas, Groq, ChromaDB/Gemini, Open-Meteo, or current public API routes.
- Adding health measurements, biometric tracking, progress scores, diagnoses, clinical claims, or inferred health conditions.
- New deployment/infrastructure work, new third-party dependencies, or broad visual redesign.

### Repository/workflow state

- No existing `.github/modernize/` plan, standalone feature spec, constitution, or repository-local plan workflow artifacts were found. This plan therefore derives six traceable requirements from the user's request and follows the repository's existing Markdown documentation style plus the modernization workflow layout (`plan.md` and `.metadata/tasks.json`).
- At inspection, `git status --short` showed 37 tracked files changed/deleted and 3 untracked files. The change set includes extensive UI, preference, recommendation, and test edits. These files are user work and must remain intact.
- `docs/testing.md` records an earlier baseline of 38 passing backend tests, 6 passing frontend tests, lint success, and build success. Those are historical documented results, not verification of the current dirty tree; re-run checks after implementation.

### Evidence from current source

| Area | Observed implementation | Gap this plan addresses |
|---|---|---|
| Profile persistence | `backend/user_preferences.py::_validate_health_profile`, `get_health_profile`, and `save_health_profile` accept required legacy fields plus optional expanded fields; `backend/tests/test_user_preferences.py::test_health_profile_accepts_optional_fields_and_older_profiles` covers legacy and expanded writes. The routes use the signed-in session. | Verify GET round-trip and account isolation for expanded data; preserve current validator and avoid schema-breaking changes. |
| Profile UI and shared state | `frontend/src/components/HealthProfile.jsx` has optional, multi-step fields. `frontend/src/contexts/UserPreferencesProvider.jsx` loads saved profile, activity schedule, and alert preferences for the current account. | Keep one profile/schedule source and make downstream features consume its existing state consistently. |
| Recommendations | `backend/app.py::health_recommendations` uses live Open-Meteo AQI and current activity, duration, age group, respiratory sensitivity, and activity level. `frontend/src/services/api.js::getHealthAwareRecommendations` currently sends only those three legacy profile fields. | Pass the expanded, saved profile through the existing POST contract and let relevant self-reported lifestyle fields affect thresholds and explanations. |
| Planner | `frontend/src/components/SmartActivityPlanner.jsx` uses the saved weekly schedule and profile. `frontend/src/utils/activityPlanner.js::getActivityAQIThreshold` already considers exact-age band, reported conditions, occupation, commute, exposure, activity, and duration. | Keep planner/backend policy aligned and reuse the saved schedule as planned context elsewhere; do not introduce a second schedule model. |
| Assistant | `frontend/src/components/AIGuardChat.jsx` currently sends a question and optional free-text `location_context`; `backend/app.py::ask_aiguard` validates those fields; `backend/rag/answer.py::generate_answer` incorporates that string into the existing Groq/RAG prompt. | Add a validated, bounded structured context path for current/forecast/activity facts and consented saved profile, without breaking old clients or sending profile data by default. |
| Alerts and simulator | `frontend/src/components/PollutionAlerts.jsx` consumes saved profile but currently applies only basic age/sensitivity/exposure rules. `frontend/src/components/PollutionSimulator.jsx` uses measured pollutant props and a user-entered hypothetical duration/change. | Reuse existing profile/schedule context for relevant explanations and links while keeping alerts environmental and simulator calculations explicitly hypothetical—not health measurements. |
| Data and model APIs | Existing `/api/current`, `/api/forecast`, `/api/recommendations`, `/api/ask`, `/api/preferences/health-profile`, and `/api/preferences/activity-preferences` routes are documented in `docs/api.md`. The trained model is loaded in `backend/app.py`; RAG uses `backend/rag/answer.py` and `backend/rag/retrieve.py`. | Preserve routes, response fields, model, and providers; add only optional compatible fields/logic. |

## Requirements

| ID | Priority | Requirement |
|---|---|---|
| REQ-001 | P1 | The optional expanded health/lifestyle profile remains validated, private to its authenticated account, retrievable after save, and compatible with existing/legacy profile documents. |
| REQ-002 | P1 | Recommendations materially respond to relevant saved profile, activity, and duration inputs; frontend planner and backend recommendations follow a documented, tested conservative policy. |
| REQ-003 | P1 | Assistant answers may use real current, forecast, and planned-activity context; saved profile is added only after explicit user opt-in and is fetched from the authenticated user's saved preferences. |
| REQ-004 | P2 | Profile, planner, recommendations, alerts, simulator, and assistant reuse existing saved profile/schedule state and provide a coherent path between features rather than duplicating stores or forms. |
| REQ-005 | P1 | Retain current APIs, stack, model, and providers. Never invent measurements or progress, label source/time and missing context, distinguish plans from observations, and do not diagnose or imply clinical certainty. |
| REQ-006 | P1 | Verify profile persistence/retrieval, differentiated recommendation behavior, assistant-context inclusion/exclusion, frontend/backend checks, and endpoint compatibility. |

## Technical Context

- **Frontend**: React 19, JavaScript/JSX, Vite, Axios, React Router; Node's built-in test runner (`frontend/package.json`).
- **Backend**: Flask/Python 3.11+, PyMongo/MongoDB Atlas, pandas/NumPy/scikit-learn/joblib; `unittest` backend suite.
- **AI/data integrations**: Existing Groq generation, ChromaDB retrieval with Gemini embeddings, Open-Meteo current/forecast APIs.
- **Persistence**: Existing `user_preferences` MongoDB document keyed by session-derived `user_id`; no new collection or profile migration is planned.
- **Constraints**: Existing endpoint paths and required payloads remain accepted. Existing test and package setup is retained; no dependency changes are required.
- **Current baseline**: Dirty worktree; the first execution task safeguards and characterizes it before edits.

## Constitution Check

No repository `constitution.md` was found. Against the explicit task constraints:

- **Preserve current product stack, APIs, model, and providers** — PASS; implementation is additive.
- **Reuse account-scoped saved preferences** — PASS; no parallel profile/schedule storage.
- **Optional and user-controlled health data** — PASS; profile context to the AI provider requires explicit opt-in and is reduced to relevant coarse categories.
- **Truthful, non-clinical guidance** — PASS; no invented measurements/progress or diagnosis; source/time and unavailable data are made explicit.
- **Preserve working-tree user changes** — PASS; no reset, discard, stash, or overwrite; tasks explicitly establish the current dirty tree as baseline.

## Applied Guidelines

No framework-migration guidelines apply: this is a feature extension, not a technology migration. Use the existing API/auth conventions in `docs/api.md` and `docs/security.md`: derive account identity from the server session, validate payloads, keep API keys server-side, and avoid logging sensitive profile values.

## Implementation Steps

### Phase 1 — Baseline and preservation

#### Step 1: [Cross-cutting] Establish the dirty-tree baseline (Plan 1.1)

- **Requirements**: REQ-005, REQ-006
- **Design inputs**: This plan's working-tree inventory; `docs/testing.md`; current profile, assistant, and recommendation source paths below.
- **Description**: Record the current Git status and inspect the relevant existing diffs before editing. Run the existing focused tests once as a baseline if the local environment permits. Preserve all pre-existing modified, deleted, and untracked files. Do not normalize/format unrelated code, stage files, or attempt to recreate the removed `frontend/src/pages/AirQuality.jsx`.
- **Tasks**: T001

### Phase 2 — Profile contract foundation

#### Step 2: [Cross-cutting] Verify profile persistence and compatibility (Plan 2.1)

- **Requirements**: REQ-001, REQ-005, REQ-006
- **Design inputs**: `backend/user_preferences.py`; `backend/tests/test_user_preferences.py`; `frontend/src/components/HealthProfile.jsx`; API/auth rules in `docs/api.md` and `docs/security.md`.
- **Description**: Treat the current expanded fields as the candidate contract. Add or adjust only missing validation and tests for legacy and expanded GET/PUT round-trip, optional/empty values, bounds, rejected unknown values, session ownership, and no leakage across accounts. Avoid requiring new fields from older stored profiles. Do not add a Mongo migration unless tests demonstrate it is needed.
- **Tasks**: T002

### Phase 3 — Consistent personalization

#### Step 3: [Cross-cutting] Define one consent-safe personalization mapping (Plan 3.1)

- **Requirements**: REQ-002, REQ-004, REQ-005
- **Design inputs**: `frontend/src/contexts/UserPreferencesProvider.jsx`; `frontend/src/utils/activityPlanner.js`; `backend/app.py::get_activity_aqi_threshold` and `get_activity_recommendation`.
- **Description**: Define a small mapping/helper for converting the already-saved profile and weekly schedule into the inputs each existing feature consumes. Keep exact-age/free-text sensitivities out of AI context; use only the minimum relevant self-reported categories. Document the shared conservative threshold factors and test backend/frontend parity with fixed table-driven cases; do not create a second profile or schedule store.
- **Tasks**: T003

#### Step 4: [US1] Make recommendations respond to the saved profile (Plan 3.2)

- **Requirements**: REQ-002, REQ-005, REQ-006
- **Design inputs**: Existing `/api/recommendations` contract and response in `docs/api.md`; `backend/app.py::health_recommendations`, `get_activity_recommendation`; current preference validator; current profile UI.
- **Description**: First add regression tests, then extend the existing POST request compatibly to carry the expanded saved-profile subset and use it in the server's conservative threshold and tailored actions. Preserve legacy GET/query and POST body fields, defaults, response keys, current Open-Meteo input, deterministic output for identical input, and educational disclaimer. Avoid using free-text profile fields as recommendation rules.
- **Tasks**: T004, T005

#### Step 5: [US1] Connect existing recommendation and planner UI (Plan 3.3)

- **Requirements**: REQ-002, REQ-004, REQ-006
- **Design inputs**: `frontend/src/components/Recommendations.jsx`; `frontend/src/services/api.js::getHealthAwareRecommendations`; `frontend/src/components/SmartActivityPlanner.jsx`; `frontend/src/utils/activityPlanner.js`.
- **Description**: Send the saved profile fields to the existing endpoint and show which profile/activity/duration inputs were applied. Align browser planner calculations with the backend's tested rule table. Reuse the existing saved weekly schedule and offer links to the existing profile/planner; do not add duplicate profile editing or alter the forecast model.
- **Tasks**: T006, T007

### Phase 4 — Context-aware assistant

#### Step 6: [US2] Add a bounded, backward-compatible assistant context contract (Plan 4.1)

- **Requirements**: REQ-003, REQ-005, REQ-006
- **Design inputs**: `backend/app.py::ask_aiguard`; `backend/rag/answer.py::generate_answer`; `backend/user_preferences.py`; existing `/api/current`, `/api/forecast`, `/api/ask`, and profile preference routes.
- **Description**: Add route tests first. Keep `question` and the current optional `location_context` behavior unchanged. Add optional structured environment/activity context with strict types/size/entry bounds, timestamps/source labels, and missing-data behavior. Add a server-side preference read keyed only by the authenticated session when `include_saved_profile` is explicitly true. Pass only consented, relevant coarse categories into the existing Groq/RAG prompt; do not pass exact age or free-text profile fields. If preferences or live context are unavailable, omit those facts and continue answering where possible.
- **Tasks**: T008, T009

#### Step 7: [US2] Supply current, forecast, and planned context with explicit profile consent (Plan 4.2)

- **Requirements**: REQ-003, REQ-004, REQ-005
- **Design inputs**: `frontend/src/components/AIGuardChat.jsx`; `frontend/src/pages/Assistant.jsx`; `frontend/src/pages/Dashboard.jsx`; existing current/forecast endpoints; `UserPreferencesProvider`.
- **Description**: Reuse existing current/forecast API calls and saved activity preferences to form a bounded context object. Identify source, observation/forecast time, and location; label scheduled activities as planned, never live. Add plain-language disclosure and an unchecked opt-in control for sending saved profile context to the configured AI service. Do not send profile data when opted out. Avoid combining a selected map area's reading with a forecast for a different area; explicitly mark unavailable data.
- **Tasks**: T010

#### Step 8: [US2] Verify assistant context behavior and privacy boundaries (Plan 4.3)

- **Requirements**: REQ-003, REQ-005, REQ-006
- **Design inputs**: New `/api/ask` tests and assistant context builder tests.
- **Description**: Test context inclusion and exclusion, session-scoped saved-profile lookup, consent-off behavior, missing current/forecast/profile behavior, existing string `location_context`, input limits, and prompt instructions against invented facts/diagnosis. Use mocks for MongoDB, Open-Meteo-backed responses, and Groq/RAG; never require credentials or network access in unit tests.
- **Tasks**: T011

### Phase 5 — Connect existing surfaces and validate

#### Step 9: [Cross-cutting] Connect alerts and simulator without duplicating health logic (Plan 5.1)

- **Requirements**: REQ-004, REQ-005
- **Design inputs**: `frontend/src/components/PollutionAlerts.jsx`; `frontend/src/components/PollutionSimulator.jsx`; `frontend/src/pages/Alerts.jsx`; `frontend/src/pages/PollutionSimulatorPage.jsx`; existing preference provider and planner.
- **Description**: Reuse profile/schedule context already present in the provider to make relevant alerts and simulator entry points link back to profile/planner. Any new alert personalization must be explainable from a self-reported field and actual current environmental readings. Keep simulator output explicitly hypothetical/environmental; do not produce a health score, invented exposure measurement, or progress state. Preserve alert history and notification behavior.
- **Tasks**: T012

#### Step 10: [Cross-cutting] Run focused and full regression checks (Plan 5.2)

- **Requirements**: REQ-001, REQ-002, REQ-003, REQ-004, REQ-005, REQ-006
- **Design inputs**: Backend unittest suite; frontend Node test suite and npm scripts in `frontend/package.json`; `docs/testing.md`.
- **Description**: Run profile persistence/retrieval and account-isolation tests; recommendation profile-differentiation and policy-parity tests; assistant context/consent tests; then all backend tests, frontend tests, lint, and production build. Check the API docs for preserved method/path/required-field compatibility. Update `docs/api.md` and `docs/testing.md` only for confirmed contract and results. Report any live external integration as not tested when credentials/network are unavailable.
- **Tasks**: T013

## Task Breakdown

- [ ] T001 [Plan:1.1] Record `git status --short`, inspect existing relevant diffs, and run the current focused test baseline without staging, reverting, stashing, or modifying pre-existing user files.
- [ ] T002 [Plan:2.1] Add/adjust profile persistence tests in `backend/tests/test_user_preferences.py` and only close validator/UI contract gaps in `backend/user_preferences.py` and `frontend/src/components/HealthProfile.jsx`; verify legacy + expanded GET/PUT round-trip, bounds, optional fields, and session isolation.
- [ ] T003 [Plan:3.1] Add `frontend/src/utils/personalizationContext.js` for safe profile/schedule mapping and table-driven parity cases for the documented conservative factors in `frontend/tests/activity-planner.test.js` and `backend/tests/test_recommendations.py`.
- [ ] T004 [Plan:3.2] Write failing regression cases in `backend/tests/test_recommendations.py` for expanded saved-profile inputs, distinct relevant lifestyle profiles, activity/duration effects, deterministic identical inputs, and legacy request compatibility.
- [ ] T005 [Plan:3.2] Extend `backend/app.py::health_recommendations` and `get_activity_recommendation` to validate/use the optional expanded profile subset while preserving legacy GET/POST fields, response keys, defaults, and educational disclaimers.
- [ ] T006 [Plan:3.3] Extend `frontend/src/services/api.js::getHealthAwareRecommendations` and `frontend/src/components/Recommendations.jsx` to pass the saved profile through the existing endpoint and identify applied activity/profile context.
- [ ] T007 [Plan:3.3] Align `frontend/src/utils/activityPlanner.js` with the backend conservative policy and add fixed-input parity/behavior tests; retain forecast data and saved weekly schedule semantics in `frontend/src/components/SmartActivityPlanner.jsx`.
- [ ] T008 [Plan:4.1] Write failing `/api/ask` tests for optional structured context, profile consent on/off, session-scoped saved profile, validation bounds, missing data, and old `location_context` clients in a focused backend test module.
- [ ] T009 [Plan:4.1] Implement the session-scoped saved-profile reader in `backend/user_preferences.py`, optional context validation in `backend/app.py::ask_aiguard`, and safe context handling in `backend/rag/answer.py::generate_answer`; preserve existing Groq, RAG, and route behavior.
- [ ] T010 [Plan:4.2] Add a frontend context builder and explicit unchecked profile-sharing control in `frontend/src/components/AIGuardChat.jsx`; source real facts from existing `/current` and `/forecast` APIs and `UserPreferencesProvider`, label provenance/times, preserve map context, and never mix locations or imply planned activity is live.
- [ ] T011 [Plan:4.3] Add frontend context-builder tests using `frontend/tests/assistant-context.test.js` and complete mocked backend tests for consent, omitted/unavailable context, old payload compatibility, and non-diagnostic prompt constraints.
- [ ] T012 [Plan:5.1] Integrate the existing saved profile/schedule and navigation into `frontend/src/components/PollutionAlerts.jsx` and `frontend/src/components/PollutionSimulator.jsx`; retain actual environmental readings, hypothetical simulator wording, and existing alerts/history behavior.
- [ ] T013 [Plan:5.2] Run focused profile/recommendation/assistant tests, all backend and frontend tests, `npm run lint`, and `npm run build`; update `docs/api.md` and `docs/testing.md` with only verified contract/results and report unavailable live integrations.

## Dependencies and Execution Order

1. T001 safeguards the current worktree and establishes the real baseline.
2. T002 verifies the profile contract before other features depend on it.
3. T003 follows T002 and establishes the shared mapping/policy. T004 and T008 can be authored after the contract is known, but their backend implementation tasks must not overlap edits to `backend/app.py`.
4. T005 follows T004; T006 follows T005. T007 depends on the shared policy in T003.
5. T009 follows T008. T010 follows T003 and T009. T011 verifies T009/T010.
6. T012 follows the preference and assistant/recommendation integrations. T013 is the final gate and follows all implementation tasks.

## Project Structure

```text
.github/modernize/health-aware-context/
  plan.md
  .metadata/
    tasks.json
    checkpoints/
      spec-to-plan.yaml
      plan-to-tasks.yaml

backend/
  app.py                         # Existing API routes; additive validation/behavior only
  user_preferences.py            # Existing session-scoped preferences; profile reader/contract
  rag/answer.py                  # Existing Groq/RAG prompt context
  tests/
    test_user_preferences.py     # Existing persistence/authorization tests
    test_recommendations.py      # Existing recommendation behavior tests
    test_assistant_context.py    # Focused new route/context tests

frontend/src/
  components/
    AIGuardChat.jsx              # Existing chat UI; context and profile opt-in
    HealthProfile.jsx            # Existing optional profile UI; preserve current edits
    Recommendations.jsx          # Existing recommendations surface
    SmartActivityPlanner.jsx     # Existing saved schedule and forecast planner
    PollutionAlerts.jsx          # Existing profile-aware alerts
    PollutionSimulator.jsx       # Existing hypothetical pollutant simulator
  services/api.js                # Existing API client; optional request fields
  utils/
    activityPlanner.js           # Existing browser threshold policy
    personalizationContext.js    # New pure context/profile mapping helper
frontend/tests/
  activity-planner.test.js       # Existing tests extended for policy parity
  assistant-context.test.js      # New pure context-builder tests
```

## Testing Strategy

- **App type**: Authenticated React SPA backed by Flask JSON API and MongoDB Atlas; external Open-Meteo and Groq/Gemini integrations.
- **Critical user journeys**:
  1. Sign in, save an expanded optional profile, reload it, and verify another session cannot read it.
  2. Compare recommendations for the same live AQI/activity/duration with baseline and materially different self-reported profiles; verify no change to legacy clients.
  3. Ask the assistant with real current/forecast/planned context; verify dates, source labels, location and missing-value handling.
  4. Opt in to saved-profile context and verify only coarse saved categories are sent to the AI prompt; opt out and verify none are sent.
  5. Navigate from alerts/simulator to the existing profile/planner and verify no invented or clinical outputs appear.
- **Primary validation stack**: Flask `unittest` with mocked preference database and mocked external calls; Node built-in `node:test` for pure JS mapping/planner helpers; existing frontend lint/build.
- **Infrastructure fallback**: In-memory MongoDB test doubles already used by backend tests; no live Atlas required. Mock external APIs and Groq/RAG for deterministic tests.
- **Browser fallback**: No React component test library is present in `frontend/package.json`; test context mapping and API contract helpers using the existing Node test runner, then perform manual authenticated browser smoke validation if the local app/test environment is available. Do not add dependencies solely for this plan.
- **Test data**: Fixed profile/activity/forecast fixtures; isolated account IDs in existing test doubles; deterministic timestamps; no real user profile or credentials.
- **Acceptance criteria**:
  - Profile GET after PUT returns the same valid expanded profile to its owner and no profile to another account; legacy profiles remain readable.
  - Recommendation output changes in expected, explainable ways for relevant profile/activity/duration changes and is stable for identical inputs; thresholds agree between Python and JavaScript for the covered cases.
  - Existing `/api/ask` payloads still work. New context is bounded and source/time labeled; missing data is not fabricated; saved profile reaches the prompt only after opt-in and is loaded by session account.
  - The Extra Trees model/artifact, API paths, current services, and preference storage remain unchanged.
  - Backend suite, frontend tests, lint, and production build pass; any environmental blocker is reported rather than silently treated as success.

## Risks and Dependencies

| Risk/dependency | Mitigation |
|---|---|
| Existing changes are extensive and uncommitted; planned files overlap them. | T001 establishes the worktree as the starting baseline. Review existing diffs before editing and preserve all current work. |
| Expanded profile is already partly present; reimplementation could regress legacy accounts. | T002 is contract/test-first and extends only demonstrated gaps; optional fields remain optional and no schema migration is presumed. |
| Health-profile data is sensitive and the assistant uses an external AI provider. | Clear opt-in is unchecked by default; server retrieves profile by session; pass only coarse, relevant categories; never send exact age or free text; show disclosure. |
| Frontend and backend thresholds can drift. | Document one policy table and add matching fixed-input tests in both languages; backend remains authoritative for `/api/recommendations`. |
| Forecast/current data can be stale, absent, or for a different place. | Include source, time and location; do not combine mismatched locations; omit unavailable facts and report their absence. |
| MongoDB/Open-Meteo/Groq/Gemini may be unavailable in local validation. | Mock in automated tests; separately report live integration checks as unverified. Preference failure must not cause fabricated profile context. |
| Risk language may be mistaken for diagnosis or measured health state. | Keep all output framed as indicative environmental guidance; add no health progress, biometrics, or diagnostic outputs. |

## Requirement Mapping

| REQ ID | Description | Plan Items | Implementation Evidence |
|---|---|---|---|
| REQ-001 | Preserve optional expanded profile persistence, retrieval, privacy, and legacy compatibility. | 2.1 | `backend/user_preferences.py`, `backend/tests/test_user_preferences.py`, `frontend/src/components/HealthProfile.jsx` |
| REQ-002 | Make recommendations materially profile/lifestyle aware and align policy. | 3.1, 3.2, 3.3 | `backend/app.py`, `backend/tests/test_recommendations.py`, `frontend/src/services/api.js`, `frontend/src/utils/activityPlanner.js`, `frontend/tests/activity-planner.test.js` |
| REQ-003 | Supply real assistant context with opt-in saved profile. | 4.1, 4.2, 4.3 | `backend/app.py`, `backend/user_preferences.py`, `backend/rag/answer.py`, `backend/tests/test_assistant_context.py`, `frontend/src/components/AIGuardChat.jsx`, `frontend/tests/assistant-context.test.js` |
| REQ-004 | Connect existing features through shared state rather than duplicate stores. | 3.1, 3.3, 4.2, 5.1 | `frontend/src/contexts/UserPreferencesProvider.jsx`, `frontend/src/utils/personalizationContext.js`, `Recommendations.jsx`, `SmartActivityPlanner.jsx`, `PollutionAlerts.jsx`, `PollutionSimulator.jsx`, `AIGuardChat.jsx` |
| REQ-005 | Retain technologies/APIs/model and truthful, non-clinical environmental guidance. | 1.1, 2.1, 3.1, 3.2, 4.1, 4.2, 5.1 | Existing routes and model unchanged; validators, prompt/context tests, and existing educational disclaimers |
| REQ-006 | Validate profile, recommendations, assistant context, and frontend/backend regressions. | 1.1, 2.1, 3.2, 3.3, 4.1, 4.3, 5.2 | `backend/tests/`, `frontend/tests/`, `docs/testing.md`, `docs/api.md`, `npm run lint`, `npm run build` |
