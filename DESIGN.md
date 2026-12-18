# Building Desk: design note

Tenants report problems in an Expo app; managers and technicians run repairs in a React portal;
an admin oversees every building. One Hono API on Postgres serves both. Shared Zod schemas in
`packages/shared` give the API, portal and app the same types, validation and status machine.

## Data model

| Table                                                            | What it holds                                                                                       | Why it is shaped this way                                                           |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `buildings`, `units`                                             | A building and its flats                                                                            | Every request belongs to one unit, so access can be scoped by building              |
| `users`                                                          | One row per person, `role` = tenant / technician / manager / admin, `status`                        | One login table; the role decides what each query may return                        |
| `tenancies`                                                      | Tenant ↔ unit, with `active`                                                                        | A tenant who moves out keeps their history but loses access                         |
| `staff_buildings`                                                | Technician/manager ↔ building                                                                       | Staff can work in several buildings                                                 |
| `invites`                                                        | Hashed one-time code, role, unit or buildings, expiry                                               | Nobody self-registers: a manager or admin invites                                   |
| `refresh_tokens`                                                 | Hashed token, family, `replaced_by`, `revoked_at`                                                   | Rotation with reuse detection                                                       |
| `maintenance_requests`                                           | Ref `BD-1042`, unit, tenant, category, urgency, status, assignee, `idempotency_key`, `request_hash` | Unique `(tenant_id, idempotency_key)` makes create safe to retry                    |
| `request_events`                                                 | Timeline: created, assigned, status, comment, photo, with `visibility` all/staff                    | One table is both the audit trail and the timeline; staff notes never reach tenants |
| `attachments`                                                    | Photo object key, size, processing status                                                           | Bytes live in S3-compatible storage (SeaweedFS), never in Postgres                  |
| `ai_settings`, `ai_provider_keys`, `ai_calls`, `duplicate_hints` | Chosen provider and model, encrypted keys, result and latency of each call, stored duplicate hints  | AI is configurable and measurable without code changes                              |
| `audit_log`, `user_preferences`, `rate_limits`                   | Admin actions, per-user defaults, shared rate-limit counters                                        | Rate limits in Postgres work across several API instances                           |

Status changes go through one transition table (`packages/shared/src/transitions.ts`):
`open → assigned → in_progress → resolved → closed`, plus `on_hold`, tenant cancel while open and
tenant reopen within 7 days. Each transition lists the roles allowed to make it.

## API (`/v1`, OpenAPI at `/docs`)

`auth`: login, refresh, logout, me, invites/accept · `requests`: list (filters, search, cursor),
create, get, patch, transitions, assign, comments, attachments · `staff`, `stats`, `dashboard` ·
`events` (Server-Sent Events) · `ai/triage`, duplicate hint · `admin/*`: overview, people, access,
buildings, invites, activity, preferences, AI settings, keys, local models · `health`, `ready`.

Errors are `application/problem+json`. Main codes: **400** validation, **401** no or expired token,
**403** role not allowed for the action, **404** not found _or not yours_ (existence is never
revealed), **409** invalid transition or state conflict, **413/415** photo too large or wrong type,
**422** idempotency key reused with a different body, **429** rate limited.

## Security design

- **Sign-in:** Argon2id password hashes. A 15-minute JWT access token (`iss`/`aud` checked, kept
  in memory) and an opaque 30-day refresh token, stored hashed and rotated on every use; reusing an
  old one revokes the whole family. The app keeps the refresh token in the iOS Keychain / Android
  Keystore (`expo-secure-store`); the portal gets it as an `httpOnly; SameSite=Strict` cookie on
  the auth path, with an Origin check. No token is ever in a URL, `localStorage` or `AsyncStorage`.
  Login, refresh and invite accept are rate-limited.
- **Access control:** `requireAuth` on every protected route, `requireRole` on staff and admin
  routes, and every query is scoped in SQL (`visibleTo`): tenants see their own requests,
  technicians what is assigned to them, managers their buildings, admins everything read-only.
  Suspending a user revokes their sessions at once. The live event stream applies the same rule
  before sending an event, and sends only `{requestId, type}`, so clients refetch through the API.
- **How it was tested:** 225 API integration tests on a real Postgres, including a role × endpoint
  matrix (every role against every route, 404 for other people's records), token rotation and
  reuse, expired/forged tokens, invite single use, rate limits, and stream filtering. Playwright
  runs the portal end to end; gitleaks scans the history in CI.
- **Input:** Every body, query and parameter is a Zod schema (shared with the clients). Photos are
  checked by their bytes, re-encoded with EXIF/GPS removed, capped at 32 MP and 5 per request.
- **Secrets:** Environment variables only (`.env.example` holds fake values). AI provider keys
  can also be saved by an admin: encrypted with AES-256-GCM using a key derived from
  `AI_KEYS_SECRET`, with the provider name bound in, and never sent back (only the last four
  characters). The model is only ever called from the API.
- **Personal data:** Technicians see a tenant's name and unit, never their email or phone. Logs go
  through pino with redaction (auth headers, cookies, passwords, emails, keys). AI calls send only
  the description, no names or units. The offline outbox on the phone is encrypted (MMKV, key in
  the Keychain), and queued photos are excluded from device backups by a small native module.

## No duplicate requests on a bad network

The app makes a UUID for each draft and sends it as `Idempotency-Key`. The insert uses
`ON CONFLICT (tenant_id, idempotency_key) DO NOTHING`; on a conflict the server compares a hash
of the body: the same body returns the original request (`Idempotent-Replayed: true`), a
different body returns 422. Drafts wait in the encrypted outbox with their key until the server
answers, so retries, app restarts and offline sends create exactly one request. Photos have their
own keys, so a report that went through but whose photo failed is not created twice.

## AI (bonus)

Triage suggests category, urgency and a short title while the tenant types; duplicate hints help
managers; staff helpers summarise. The admin picks Anthropic, OpenAI, Gemini or a local model
(Ollama, with installed models listed by memory need and a download screen). **Wrong answers:**
it is only a suggestion the tenant can change and the manager can override; the answer must
match a Zod schema (known categories and urgencies) or it is thrown away, and a keyword list
answers instead on timeout, error, bad output or no provider. The description is passed as
untrusted text, so instructions inside it are ignored. **Cost:** only the description is sent
(no names or units), output tokens are capped, each user is rate-limited (30 triage calls per
10 minutes), duplicate hints are stored so each pair is judged once, AI is off until an admin
turns it on, each feature can be switched off, and every call's latency and result are
recorded in `ai_calls` and shown on the admin AI page. A local model costs nothing per call.

## Before 5,000 tenants on the stores

- **Signing and builds:** EAS Build with managed credentials, App Store / Play signing keys in
  EAS, not on laptops; separate bundle IDs for staging and production.
- **Environments:** staging and production with their own databases and secrets in a secret
  manager; HTTPS only (the app already refuses a non-HTTPS release API URL); `TRUST_PROXY` behind
  the load balancer; managed Postgres with backups and point-in-time recovery; S3 for photos.
- **Monitoring:** Sentry (app, portal, API), metrics and alerts on error rate, latency and the
  photo queue; health and ready checks already exist.
- **Rollout:** TestFlight and Play internal testing first, then a staged rollout (1 → 10 → 100%),
  EAS Update for JS fixes with a kill switch, and a minimum-version check in the API.
- Also: real push credentials (APNs/FCM), privacy policy and data deletion flow, accessibility
  audit, load tested beyond the laptop runs in `docs/performance.md`.

## Skipped, next, and shortcuts taken on purpose

- **Skipped:** push notifications (the app is live while open; push needs store credentials), a
  staff phone app (staff use the portal), Android device testing (Kotlin compiles; iOS simulator
  was the test device), sharding and read replicas (not needed at this size).
- **Next week:** push, a persisted query cache so the last list shows offline, per-user outbox
  keys, staff phone app, Sentry, deploy to a staging environment.
- **Shortcuts:** the Docker Compose defaults (secrets, `DEMO_MODE`) are demo values for a laptop;
  the portal warns when the demo `AI_KEYS_SECRET` is in use. Model download progress lives in the
  API's memory, so with several instances each sees only its own download.
