<p align="center">
  <img src="docs/banner.png" alt="Building Desk: every leak, flicker and stuck lock, from first report to fixed" width="100%">
</p>

<p align="center">
  <a href="https://github.com/Naman503/building-desk/actions/workflows/ci.yml"><img src="https://github.com/Naman503/building-desk/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/API-Hono%20%2B%20Postgres%2018-1f4bff" alt="API">
  <img src="https://img.shields.io/badge/app-Expo%20SDK%2058-000020" alt="Expo">
  <img src="https://img.shields.io/badge/portal-React%2019-149eca" alt="React">
  <img src="https://img.shields.io/badge/tests-450%2B-2ea44f" alt="Tests">
</p>

<p align="center">
  <b><a href="#-run-it-in-one-command">Run it</a></b> ·
  <b><a href="#-sign-in">Sign in</a></b> ·
  <b><a href="#-screenshots">Screenshots</a></b> ·
  <b><a href="DESIGN.md">Design note</a></b> ·
  <b><a href="#-ai-optional">AI</a></b>
</p>

**Building Desk** is a small app for residential buildings. Tenants report a problem (a leaking
tap, a broken AC) from their phone, the facility team tracks it in a web portal until it is
fixed, and the tenant sees every step live. One API and database serve both.

|                   | Who uses it                                                 | Built with                                       | Folder                               |
| ----------------- | ----------------------------------------------------------- | ------------------------------------------------ | ------------------------------------ |
| 📱 **Mobile app** | Tenants: report with photos, follow progress, works offline | Expo SDK 58 · React Native · Expo Router         | [`apps/mobile`](apps/mobile)         |
| 🖥 **Web portal**  | Managers, technicians and the admin                         | React 19 · Vite · TanStack Query · Tailwind      | [`apps/portal`](apps/portal)         |
| ⚙️ **API**        | Both, over REST + live events                               | Node 22 · Hono · Drizzle · Postgres 18 · OpenAPI | [`apps/api`](apps/api)               |
| 🧩 **Shared**     | Schemas, enums and the status machine                       | Zod                                              | [`packages/shared`](packages/shared) |

---

## 🚀 Run it in one command

**You need:** [Docker Desktop](https://www.docker.com/products/docker-desktop/) (running).
For the mobile app also [Node 22](https://nodejs.org) with pnpm (`corepack enable`) and Xcode
(or Android Studio).

```bash
git clone https://github.com/Naman503/building-desk.git
cd building-desk
scripts/start.sh
```

That builds and starts Postgres, photo storage, the API and the portal, applies migrations,
seeds demo data, waits until everything answers, and prints where to go:

| Open                               | Address                      |
| ---------------------------------- | ---------------------------- |
| **Web portal**                     | <http://localhost:8080>      |
| **API docs** (interactive OpenAPI) | <http://localhost:3000/docs> |

> **No `.env` file needed.** Docker Compose has safe local defaults. To change ports or
> secrets, copy `.env.example` to `.env`. On Windows without Bash, run
> `docker compose up --build -d` instead; it does the same.

### 📱 The tenant app

```bash
scripts/start.sh --app
```

or step by step:

```bash
pnpm install
cd apps/mobile
pnpm ios          # or: pnpm android
```

The first build takes a few minutes: it is a development build because the app uses native
modules (Keychain storage, an encrypted offline outbox, photos). The app finds the API on the
computer running Metro by itself, so a simulator or a phone on the same Wi-Fi needs no setup.

### Useful commands

|                                |                                                                                    |
| ------------------------------ | ---------------------------------------------------------------------------------- |
| Put the demo data back         | `scripts/start.sh --reset`                                                         |
| Stop everything                | `docker compose down`                                                              |
| Lint, typecheck and every test | `scripts/verify.sh`                                                                |
| End-to-end browser tests       | `pnpm e2e` (with the stack running)                                                |
| Dev servers with hot reload    | `pnpm --filter @building-desk/api dev` · `pnpm --filter @building-desk/portal dev` |

---

## 🔑 Sign in

Every demo account uses the password **`BuildingDesk!2026`**.

| Role          | Email                                             | Where  | What they see and do                                                 |
| ------------- | ------------------------------------------------- | ------ | -------------------------------------------------------------------- |
| 🏠 Tenant     | `ana.tenant@example.com`                          | App    | Her own requests, flat 2A, Maple Court                               |
| 🏠 Tenant     | `ben.tenant@example.com`                          | App    | Flat 3B, Maple Court                                                 |
| 🏠 Tenant     | `carla.tenant@example.com`                        | App    | Flat 101, Harbour View                                               |
| 🧑‍💼 Manager    | `maya.manager@example.com`                        | Portal | Everything in Maple Court: assigns, progresses, invites              |
| 🧑‍💼 Manager    | `omar.manager@example.com`                        | Portal | Everything in Harbour View                                           |
| 🔧 Technician | `tom.tech@example.com` · `priya.tech@example.com` | Portal | Jobs assigned to them in Maple Court                                 |
| 🔧 Technician | `leo.tech@example.com`                            | Portal | Jobs assigned to them in Harbour View                                |
| 🛡 Admin       | `admin@example.com`                               | Portal | Every building (read-only on repairs), people, activity, AI settings |

**New tenant:** in the app tap _I have an invite code_ and use **`MAPLE1A2`** with
`new.tenant@example.com` (flat 1A). Managers and the admin can create more invites.

### Try the whole flow in two minutes

1. **App:** sign in as Ana and report a problem. Try it in flight mode: it waits in the outbox
   and is sent exactly once when you are back online.
2. **Portal:** sign in as Maya. The request appears live. Assign it to Tom, then move it to
   _In progress_ and _Resolved_.
3. **App:** Ana's screen changes within a second, with no refresh.

---

## 📸 Screenshots

### Tenant app (iOS Simulator, iPhone 17)

<p align="center">
  <img src="docs/screenshots/01-home.png" width="30%" alt="Tenant home with the live request">
  &nbsp;
  <img src="docs/screenshots/02-request-live.png" width="30%" alt="Request progress and technician">
  &nbsp;
  <img src="docs/screenshots/03-report-form.png" width="30%" alt="Report a problem">
</p>

### Web portal

| Manager home                                                                | Request detail                                                              |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| <img src="docs/screenshots/portal-dashboard-light.png" alt="Manager home">  | <img src="docs/screenshots/portal-request-detail.png" alt="Request detail"> |
| **Board**                                                                   | **Requests**                                                                |
| <img src="docs/screenshots/portal-board.png" alt="Board">                   | <img src="docs/screenshots/portal-requests.png" alt="Requests list">        |
| **Admin overview (dark)**                                                   | **Local AI models (dark)**                                                  |
| <img src="docs/screenshots/portal-admin-overview.png" alt="Admin overview"> | <img src="docs/screenshots/portal-local-models.png" alt="Local models">     |

<details>
<summary>More: sign-in, dark mode, API keys</summary>

|                                                                 |                                                                                 |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| <img src="docs/screenshots/portal-login.png" alt="Sign-in">     | <img src="docs/screenshots/portal-dashboard-dark.png" alt="Manager home, dark"> |
| <img src="docs/screenshots/portal-api-keys.png" alt="API keys"> |                                                                                 |

</details>

---

## 🧭 How it fits together

```mermaid
flowchart LR
  T["📱 Tenant app<br/>Expo / React Native"] -- "REST + live events" --> API
  P["🖥 Staff portal<br/>React"] -- "REST + live events" --> API
  API["⚙️ API<br/>Hono · Zod · OpenAPI"] --> DB[("Postgres 18")]
  API --> S3[("Photo storage<br/>S3 API")]
  API -. "optional" .-> AI["✦ AI provider<br/>Anthropic · OpenAI · Gemini · Ollama"]
  DB -- "LISTEN / NOTIFY" --> API
```

- **Access control on the server, in every query.** Tenants see their own requests,
  technicians their jobs, managers their buildings. Anything else is a 404.
- **Safe tokens.** Short-lived access tokens in memory; rotating refresh tokens in the
  Keychain (app) or an `httpOnly` cookie (portal).
- **No duplicates on a bad network.** Every report carries an `Idempotency-Key`; retries
  return the original.
- **Live.** Postgres notifies the API, which streams only what each person may see.

The data model, endpoints and error codes, security design, release plan and trade-offs are in
**[DESIGN.md](DESIGN.md)**. Load tests: [docs/performance.md](docs/performance.md).

---

## ✦ AI (optional)

AI is **off** until the admin turns it on (portal → **Settings → AI**). Without it, triage falls
back to a keyword list, so everything works with no key.

- **Free, on your computer:** install [Ollama](https://ollama.com/download).
  `scripts/start.sh` finds it by itself. **Settings → Local models** shows installed models by
  memory need and can download more.
- **Cloud:** paste a key under **Settings → API keys** (encrypted on the server, never shown
  again), or set `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or `GEMINI_API_KEY` in `.env`. Before
  saving a real key, set your own `AI_KEYS_SECRET` (`openssl rand -base64 48`).

The model is only ever called from the API, never from the app.

---

## 🛠 Troubleshooting

| Problem                                | Fix                                                                              |
| -------------------------------------- | -------------------------------------------------------------------------------- |
| _Docker is not running_                | Open Docker Desktop, wait for it to start, run the script again                  |
| Port 3000 or 8080 is busy              | Set `API_PORT` / `PORTAL_PORT` in `.env` (see `.env.example`)                    |
| CocoaPods fails with an encoding error | Run `pnpm ios` with `LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8` (the script does this) |
| The app cannot reach the API           | Check `docker compose ps` shows the API healthy; on a phone, use the same Wi-Fi  |
| Want a clean slate                     | `scripts/start.sh --reset`                                                       |

---

## Built with

Claude Code (Anthropic) as a pair programmer for code, tests and reviews. Every change was run
and checked in the browser or the iOS Simulator, and committed step by step: the history shows
how it was built.
