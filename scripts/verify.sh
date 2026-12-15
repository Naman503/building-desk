#!/usr/bin/env bash
# One command for "is everything still working?": lint, typecheck and tests across the workspace.
# The API tests start a throwaway Postgres in Docker, so Docker must be running.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
fail=0
run() { echo "▶ $*"; "$@" || { echo "✗ failed: $*"; fail=1; }; }

run pnpm -s lint
run pnpm -s typecheck
run pnpm -s test

exit $fail
