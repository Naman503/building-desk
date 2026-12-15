#!/bin/sh
# Applies migrations, optionally seeds demo data, then starts the API.
set -e
node dist/migrate.mjs
if [ "$DEMO_MODE" = "true" ]; then
  node dist/seed.mjs
fi
exec node dist/server.mjs
