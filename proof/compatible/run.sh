#!/usr/bin/env bash
set -euo pipefail
if [ "$#" -ne 1 ]; then echo "Usage: $0 NEW_OUTPUT_DIRECTORY" >&2; exit 2; fi
output_dir=$(node -p 'require("path").resolve(process.argv[1])' "$1")
cd "$(dirname "$0")/../.."
node scripts/check-pins.mjs
for component in proof demos/evaporate demos/sublimate; do
  npm ci --prefix "$component" --no-audit --no-fund
done
for demo in demos/evaporate demos/sublimate; do npm run build --prefix "$demo"; done
(cd proof && npx --no-install playwright install chromium)
node proof/compatible/run.mjs "$(proof/compatible/minio.sh)" "$output_dir"
