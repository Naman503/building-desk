#!/bin/sh
# Runs a k6 scenario against the API running in Docker compose.
#   load/run.sh api|stress|photos|portal [target]
# target: http://api:3000 (one instance, the default) or http://gateway:3000 (scaled setup).
# Needs load test accounts first: pnpm --filter @building-desk/api load:seed (see load/README.md).
set -e
cd "$(dirname "$0")"
scenario=${1:?usage: load/run.sh api|stress|photos|portal [target]}
target=${2:-http://api:3000}
[ "$scenario" = portal ] || [ -f .tokens.json ] || { echo "No load test accounts: run the load seed first (load/README.md)."; exit 1; }
if [ "$scenario" = photos ] && [ ! -f photo.jpg ]; then
  # A 2048x1536 JPEG of about 600 KB, the size the app sends.
  (cd ../apps/api && node -e "
    const sharp = require('sharp');
    const w = 2048, h = 1536, px = Buffer.alloc(w * h * 3);
    for (let i = 0; i < px.length; i++) px[i] = ((i % (w * 3)) / 24 + Math.random() * 18) & 255;
    sharp(px, { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality: 85 }).toFile('../../load/photo.jpg');
  ")
fi
mkdir -p results
name="$scenario-$(echo "$target" | sed 's|http://||; s|:.*||')"
docker run --rm --network building-desk_default -v "$PWD:/load" -w /load -e TARGET="$target" \
  grafana/k6:latest run --quiet --summary-export "/load/results/$name.json" "$scenario.js" \
  | tee "results/$name.txt"
