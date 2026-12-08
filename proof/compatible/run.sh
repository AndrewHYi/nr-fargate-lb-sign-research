#!/usr/bin/env bash
set -euo pipefail
if [ "$#" -ne 1 ]; then echo "Usage: $0 --interactive | NEW_OUTPUT_DIRECTORY" >&2; exit 2; fi
mode=$1
if [[ "$mode" != --interactive ]]; then
  mode=$(node -p 'require("path").resolve(process.argv[1])' "$mode")
fi
cd "$(dirname "$0")/../.."
node scripts/check-pins.mjs
for component in proof demos/evaporate demos/sublimate; do
  npm ci --prefix "$component" --no-audit --no-fund
done
for demo in demos/evaporate demos/sublimate; do npm run build --prefix "$demo"; done
if [[ "$mode" != --interactive ]]; then (cd proof && npx --no-install playwright install chromium); fi
exec node proof/compatible/run.mjs "$(proof/compatible/minio.sh)" "$mode"
