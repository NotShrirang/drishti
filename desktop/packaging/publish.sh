#!/usr/bin/env bash
# Publish the build from dist/update/ to the backend, so installed apps update themselves.
#
#   ./packaging/publish.sh user@server:/path/to/repo/backend/desktop_releases
#   ./packaging/publish.sh /path/to/repo/backend/desktop_releases      (local folder)
#
# Run ./packaging/build.sh first, after raising "version" in Cargo.toml.
# The binary and packages are copied first and latest.json last. So an app that checks in
# the middle never sees a latest.json that points to a missing file.

set -euo pipefail
cd "$(dirname "$0")/.."

DEST="${1:?Usage: $0 <user@host:/path/to/backend/desktop_releases | local folder>}"
U=dist/update
[ -f "$U/latest.json" ] || { echo "No $U/latest.json. Run ./packaging/build.sh first."; exit 1; }
# The first "version" is the top one. The windows section has its own.
VERSION=$(grep -o '"version": *"[^"]*"' "$U/latest.json" | head -1 | cut -d'"' -f4)
FILES=("$U/drishti-desktop-${VERSION}.gz" "$U"/*.deb "$U"/*.tar.gz)
# Windows files, if this build has them.
shopt -s nullglob
FILES+=("$U"/drishti-desktop-"${VERSION}"-windows*)
shopt -u nullglob

if [[ "$DEST" == *:* ]]; then
    HOST="${DEST%%:*}"
    DIR="${DEST#*:}"
    ssh "$HOST" "mkdir -p '$DIR'"
    scp "${FILES[@]}" "$DEST/"
    scp "$U/latest.json" "$DEST/"
else
    mkdir -p "$DEST"
    cp "${FILES[@]}" "$DEST/"
    cp "$U/latest.json" "$DEST/latest.json.tmp"
    mv "$DEST/latest.json.tmp" "$DEST/latest.json"
fi
echo ">> Published v${VERSION}. Apps pick it up within 6 hours, at their next start, or on 'Check for updates'."
