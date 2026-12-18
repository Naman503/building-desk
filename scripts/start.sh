#!/usr/bin/env bash
# Starts everything for a demo: Postgres, photo storage, the API and the portal in Docker,
# then waits until they answer and prints where to go and how to sign in.
#   scripts/start.sh          start the stack
#   scripts/start.sh --app    also install dependencies and run the tenant app on the iOS Simulator
#   scripts/start.sh --reset  put the demo data back to how it was seeded
set -euo pipefail
cd "$(dirname "$0")/.." || exit 1

API_PORT="${API_PORT:-3000}"
PORTAL_PORT="${PORTAL_PORT:-8080}"
bold() { printf '\033[1m%s\033[0m\n' "$*"; }
fail() { printf '\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

command -v docker >/dev/null || fail "Docker is not installed. Get Docker Desktop: https://www.docker.com/products/docker-desktop/"
docker info >/dev/null 2>&1 || fail "Docker is installed but not running. Open Docker Desktop and try again."

if [[ "${1:-}" == "--reset" ]]; then
  docker compose exec api node dist/seed.mjs --reset
  bold "Demo data reset."
  exit 0
fi

# Use a local Ollama server for AI if one is running (optional; AI is off until the admin turns it on).
if [[ -z "${LOCAL_AI_BASE_URL:-}" ]] && curl -sf -m 2 http://localhost:11434/api/version >/dev/null; then
  export LOCAL_AI_BASE_URL=http://host.docker.internal:11434/v1
  echo "Found Ollama on this computer: the admin can use it under Settings → Local models."
fi

bold "Building and starting the stack (the first time takes a few minutes)…"
docker compose up --build -d

printf 'Waiting for the API'
for _ in $(seq 1 90); do
  if curl -sf -m 2 "http://localhost:${API_PORT}/ready" >/dev/null; then break; fi
  printf '.'
  sleep 2
done
echo
curl -sf -m 2 "http://localhost:${API_PORT}/ready" >/dev/null ||
  fail "The API did not start. See: docker compose logs api"

cat <<EOF

$(bold "Building Desk is running")
  Portal (staff, admin)   http://localhost:${PORTAL_PORT}
  API docs                http://localhost:${API_PORT}/docs

$(bold "Sign in")  (password for every account: BuildingDesk!2026)
  Manager      maya.manager@example.com    portal
  Technician   tom.tech@example.com        portal
  Admin        admin@example.com           portal
  Tenant       ana.tenant@example.com      mobile app

Tenant app:   scripts/start.sh --app   (or: pnpm install && cd apps/mobile && pnpm ios)
Stop:         docker compose down
EOF

if [[ "${1:-}" == "--app" ]]; then
  command -v pnpm >/dev/null || fail "pnpm is needed for the app: run 'corepack enable' (Node 22), then try again."
  bold "Installing dependencies and starting the tenant app…"
  pnpm install
  cd apps/mobile
  if [[ "$(uname)" == "Darwin" ]]; then
    LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 pnpm ios
  else
    pnpm android
  fi
fi
