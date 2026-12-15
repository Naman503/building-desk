#!/bin/sh
# Applies migrations, optionally seeds demo data, then starts the API.
set -e
node dist/migrate.mjs
if [ "$SEED_DEMO_DATA" = "true" ]; then
  node dist/seed.mjs
fi
exec node dist/server.mjs
