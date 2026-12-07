#!/usr/bin/env bash
# Fetch the upstream OSS release into a user cache, verifying GitHub's release-asset SHA-256.
set -euo pipefail
release=RELEASE.2025-09-07T16-13-09Z
case "$(uname -s)/$(uname -m)" in
  Darwin/arm64) platform=darwin-arm64; digest=7c3b3039b76e55a1b80935848ed83998d5e8d317374f87851f46a019ff5c0aa4 ;;
  Darwin/x86_64) platform=darwin-amd64; digest=4759080aeef7385aaceaac1131c30aaeb99605921553967dc6d3ef4e16ac64f9 ;;
  Linux/aarch64) platform=linux-arm64; digest=5c83cd2cf151717ba0243f73e1c7802ff36e272b67144bdd7f1f7d684fd6f03d ;;
  Linux/x86_64) platform=linux-amd64; digest=7c5bd8512c6e966455b1d198209358b2d191c77a83ab377c4073281065fb855f ;;
  *) echo 'Supported platforms: macOS and Linux on arm64 or x86_64.' >&2; exit 1 ;;
esac
cache="${XDG_CACHE_HOME:-$HOME/.cache}/sublimate-proof"
mkdir -p "$cache"
asset="minio.$platform.$release"
binary="$cache/$asset"
verify() {
  node -e 'const fs=require("node:fs"), h=require("node:crypto").createHash("sha256"); fs.createReadStream(process.argv[1]).on("error",()=>process.exit(1)).on("data",c=>h.update(c)).on("end",()=>process.exit(h.digest("hex")===process.argv[2]?0:1));' "$1" "$digest"
}
if ! verify "$binary"; then
  download=$(mktemp "$cache/download-XXXXXX")
  trap 'rm -f "$download"' EXIT
  curl --fail --location --silent --show-error --retry 2 "https://github.com/minio/minio/releases/download/$release/$asset" -o "$download"
  verify "$download" || { echo 'MinIO binary SHA-256 mismatch' >&2; exit 1; }
  chmod 755 "$download"
  mv "$download" "$binary"
fi
echo "$binary"
