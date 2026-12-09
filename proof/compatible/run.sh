#!/usr/bin/env bash
set -euo pipefail
pin_mode=--pinned
if [[ ${1:-} == --candidate-worktree ]]; then
  pin_mode=--candidate-worktree
  shift
fi
qa=false
if [[ ${1:-} == --qa ]]; then
  qa=true
  shift
fi
if [[ $# != 1 || ($qa == true && $1 == --interactive) ]]; then
  echo "Usage: $0 [--candidate-worktree] {--interactive | [--qa] NEW_OUTPUT_DIRECTORY}" >&2
  exit 2
fi
mode=$1
if [[ "$mode" != --interactive ]]; then
  mode=$(node -p 'require("path").resolve(process.argv[1])' "$mode")
fi
cd "$(dirname "$0")/../.."
node scripts/check-pins.mjs "$pin_mode"
for component in proof demos/evaporate demos/sublimate; do
  npm ci --prefix "$component" --no-audit --no-fund
done
npm run build --prefix demos/evaporate
if [[ $qa == true ]]; then
  (cd proof && npx --no-install playwright install chromium firefox)
  exec proof/compatible/qa.sh "$(proof/compatible/minio.sh)" "$mode"
fi
node site/build-session-gallery.mjs
npm run build --prefix demos/sublimate
if [[ "$mode" != --interactive ]]; then (cd proof && npx --no-install playwright install chromium); fi
exec node proof/compatible/run.mjs "$(proof/compatible/minio.sh)" "$mode"
