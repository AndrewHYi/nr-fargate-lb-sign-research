#!/usr/bin/env bash
# Run after installing the pinned dependencies, building Evaporate, and installing both browsers.
set -euo pipefail
cd "$(dirname "$0")/../.."
if [[ $# != 2 || $2 == --interactive ]]; then
  echo 'Usage: qa.sh MINIO_BINARY NEW_EVIDENCE_DIRECTORY' >&2
  exit 2
fi
npm run test:security --prefix demos/sublimate
npm test --prefix demos/sublimate
node site/build-session-gallery.mjs
npm run test:browser --prefix demos/sublimate
node proof/compatible/check-interactive.mjs "$1"
node proof/compatible/run.mjs "$1" "$2"
