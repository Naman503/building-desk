# Building Desk

Tenants report maintenance problems (a leaking tap, a broken AC) from a mobile app; the facility
team tracks each one until it is fixed in a web portal. One API and database serve both.

| Part | Stack | Folder |
|---|---|---|
| API | Node 22, Hono, Drizzle ORM, Postgres 18, OpenAPI docs | `apps/api` |
| Web portal (managers, technicians, admin) | React 19, Vite, TanStack Query, Tailwind | `apps/portal` |
| Mobile app (tenants) | Expo SDK 58, React Native, Expo Router | `apps/mobile` |
| Shared schemas and status machine | Zod | `packages/shared` |

Design decisions, the data model, API errors and the security design are in
[DESIGN.md](DESIGN.md). Load-test results are in [docs/performance.md](docs/performance.md).

## Run it (about 10 minutes)

You need **Docker Desktop**, **Node 22** and **pnpm 10** (`corepack enable`). For the iOS app:
**Xcode 27** with an iOS simulator (Android Studio works for Android).

```bash
git clone https://github.com/Naman503/building-desk.git
cd building-desk
docker compose up --build -d
```

That starts Postgres, photo storage, the API and the portal, runs the migrations and seeds demo
data. No `.env` file is needed: Compose has local demo defaults (see `.env.example` to change
them).

- Portal: <http://localhost:8080>
- API: <http://localhost:3000> (interactive docs at <http://localhost:3000/docs>)

### Mobile app

```bash
pnpm install
cd apps/mobile
LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 pnpm ios       # or: pnpm android
```

The first build takes a few minutes (it is a development build, because the app uses native
modules for secure storage, encrypted offline storage and photos). In development the app calls
the API on the machine running Metro, port 3000, so nothing needs setting. For a phone on the same
Wi-Fi it works the same way; to use another API set `EXPO_PUBLIC_API_URL` (see
`apps/mobile/.env.example`).

## Seeded sign-ins

Every account uses the password **`BuildingDesk!2026`** (demo data, local only).

| Role | Email | Where | Sees |
|---|---|---|---|
| Tenant | `ana.tenant@example.com` | App | Her requests, flat 2A, Maple Court |
| Tenant | `ben.tenant@example.com` | App | Flat 3B, Maple Court |
| Tenant | `carla.tenant@example.com` | App | Flat 101, Harbour View |
| Manager | `maya.manager@example.com` | Portal | Everything in Maple Court; assigns and progresses |
| Manager | `omar.manager@example.com` | Portal | Everything in Harbour View |
| Technician | `tom.tech@example.com`, `priya.tech@example.com` | Portal | Jobs assigned to them in Maple Court |
| Technician | `leo.tech@example.com` | Portal | Jobs assigned to them in Harbour View |
| Admin | `admin@example.com` | Portal | Every building (read-only on requests), people, activity, AI settings |

New tenant: in the app choose **I have an invite code** and use `MAPLE1A2` with
`new.tenant@example.com` (flat 1A). Managers and the admin can create more invites in the portal.

### Try the main flow

1. In the app, sign in as Ana and report a problem (try it with flight mode on: it is queued and
   sent once when you are back online).
2. In the portal, sign in as Maya: the request appears live. Assign it to Tom and move it to
   *In progress*, then *Resolved*.
3. Ana's app shows each change within a second.

## Screenshots

Tenant app on the iOS Simulator (iPhone 17, iOS 26), development build:

| Home | Live request | Report |
|---|---|---|
| <img src="docs/screenshots/01-home.png" width="240"> | <img src="docs/screenshots/02-request-live.png" width="240"> | <img src="docs/screenshots/03-report-form.png" width="240"> |

## AI (optional)

AI is off until the admin turns it on (portal → Settings → AI). Without a provider, triage
falls back to a keyword list. Providers: Anthropic, OpenAI, Gemini, or a local model.

- **Cloud key:** paste it under Settings → API keys (encrypted on the server), or set
  `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `GEMINI_API_KEY` in a `.env` file. Before saving a real
  key, set your own `AI_KEYS_SECRET` (`openssl rand -base64 48`).
- **Local model, free:** install [Ollama](https://ollama.com/download), then start the stack with
  `LOCAL_AI_BASE_URL=http://host.docker.internal:11434/v1 docker compose up -d`. Settings → Local
  models lists installed models by memory need and can download more.

## Development

```bash
pnpm install
scripts/verify.sh     # lint, typecheck and every test (API tests start a throwaway Postgres in Docker)
pnpm e2e              # Playwright against the portal on :8080 (stack must be running)
```

Reset the demo data: `docker compose exec api node dist/seed.mjs --reset`.
Dev servers: `pnpm --filter @building-desk/api dev` (port 3000) and
`pnpm --filter @building-desk/portal dev` (port 5173).

## Troubleshooting

- **CocoaPods fails with an encoding error:** run `pnpm ios` with `LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8` as shown.
- **Port in use:** set `API_PORT` or `PORTAL_PORT` in a `.env` file (see `.env.example`).
- **The app cannot reach the API:** check `docker compose ps` shows the API healthy and port 3000 open.

## Built with

Claude Code (Anthropic) as a pair programmer for code, tests and reviews; every change was run,
checked in the browser or iOS simulator, and committed step by step.
