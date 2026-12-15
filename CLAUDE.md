# Building Desk

Maintenance requests for residential buildings. Tenants report problems in a React Native app,
the facility team (managers and technicians) tracks them in a React web portal, and both use
one HTTP API backed by Postgres. Design decisions are in @DESIGN.md.

## Layout

- `apps/api`: Hono API, Drizzle ORM, Postgres. `src/routes` (HTTP + OpenAPI), `src/domain`
  (business rules), `src/auth`, `src/db` (schema, migrations in `drizzle/`, seed), `test/`.
- `apps/portal`: Vite + React web portal for staff.
- `apps/mobile`: Expo (React Native) app for tenants.
- `packages/shared`: Zod schemas, enums and the request status machine used by all three.

## Commands

- Install: `pnpm install`
- Everything in Docker (API, Postgres, portal): `docker compose up --build`
- API dev server: `pnpm --filter @building-desk/api dev` (port 3000, docs at `/docs`)
- Tests: `pnpm test` (API tests start a throwaway Postgres in Docker)
- End-to-end: `docker compose up --build -d`, then `pnpm e2e` (Playwright against the portal on :8080)
- Portal dev server: `pnpm --filter @building-desk/portal dev` (port 5173, proxies `/v1` to the API on 3000)
- Lint and format: `pnpm lint`, `pnpm format` (Biome)
- Typecheck: `pnpm typecheck`
- **Verify everything:** `scripts/verify.sh`
- New migration after editing `apps/api/src/db/schema.ts`: `pnpm --filter @building-desk/api db:generate`

## Definition of done

1. `scripts/verify.sh` passes.
2. New behaviour has a test; access-control changes have a test for every role.
3. UI changes were checked in the running app, including loading, empty and error states.
4. No TODOs, debug logs or commented-out code.

## Project rules

- Validate every input with a Zod schema; shared request/response shapes live in `packages/shared`.
- Every protected route uses `requireAuth`, and every query is scoped to what the caller may see.
  A record the caller may not see returns 404, never 403, so its existence is not revealed.
- Status changes go through the transition table in `packages/shared/src/transitions.ts`.
  Assignment is its own action: it moves an open request to `assigned`.
- Errors are `application/problem+json` via `HttpError`; never return raw error messages.
- Never log tokens, passwords or tenant personal data. The logger redacts known fields.
- Secrets come from environment variables only. New settings go in `.env.example` with a fake value.
- Schema changes are made in `schema.ts` and shipped as a generated migration. Never edit applied migrations.

## Staying current

Check library APIs against current docs (Context7 MCP server, `.mcp.json`) before using them,
matching the versions in the package.json files.
