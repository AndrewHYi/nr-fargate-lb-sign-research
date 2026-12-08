#!/usr/bin/env bash
set -euo pipefail
pin_mode=--pinned
if [[ ${1:-} == --candidate-worktree ]]; then
  pin_mode=--candidate-worktree
  shift
fi
if [ "$#" -ne 1 ]; then echo "Usage: $0 [--candidate-worktree] --interactive | NEW_OUTPUT_DIRECTORY" >&2; exit 2; fi
mode=$1
if [[ "$mode" != --interactive ]]; then
  mode=$(node -p 'require("path").resolve(process.argv[1])' "$mode")
fi
cd "$(dirname "$0")/../.."
node scripts/check-pins.mjs "$pin_mode"
for component in proof demos/evaporate demos/sublimate; do
  npm ci --prefix "$component" --no-audit --no-fund
done
for demo in demos/evaporate demos/sublimate; do npm run build --prefix "$demo"; done
if [[ "$mode" != --interactive ]]; then (cd proof && npx --no-install playwright install chromium); fi
exec node proof/compatible/run.mjs "$(proof/compatible/minio.sh)" "$mode"
