#!/usr/bin/env bash
# Publish the Android APK to the backend, so the web app's Downloads page offers it.
#
#   ./packaging/publish.sh user@server:/path/to/desktop_releases
#   ./packaging/publish.sh /path/to/repo/backend/desktop_releases      (local folder)
#
# Build first, after raising "version" in pubspec.yaml:
#
#   flutter build apk --release
#
# The APK goes into the same releases folder as the desktop installers, named
# drishti-mobile-<version>.apk. The Downloads page always offers the highest version.
# The Android app does not update itself. Users install the new APK over the old one.

set -euo pipefail
DEST="${1:?Usage: $0 <user@host:/path/to/desktop_releases | local folder>}"
# A relative local folder means "relative to where you ran the script", not to mobile/.
if [[ "$DEST" != *:* && "$DEST" != /* ]]; then
    DEST="$PWD/$DEST"
fi
cd "$(dirname "$0")/.."

APK=build/app/outputs/flutter-apk/app-release.apk
[ -f "$APK" ] || { echo "No $APK. Run: flutter build apk --release"; exit 1; }

# "version: 0.1.0+1" in pubspec.yaml -> 0.1.0 (the part after + is the Android build number).
VERSION=$(grep -E '^version:' pubspec.yaml | head -1 | sed -E 's/^version:[[:space:]]*//; s/\+.*$//' | tr -d '[:space:]')
[[ "$VERSION" =~ ^[0-9]+(\.[0-9]+)*$ ]] || { echo "Could not read the version from pubspec.yaml (got '$VERSION')."; exit 1; }
NAME="drishti-mobile-${VERSION}.apk"

# Copy under a temporary name and rename, so nobody downloads a half-copied file.
if [[ "$DEST" == *:* ]]; then
    HOST="${DEST%%:*}"
    DIR="${DEST#*:}"
    ssh "$HOST" "mkdir -p '$DIR'"
    scp "$APK" "$DEST/$NAME.tmp"
    ssh "$HOST" "chmod 644 '$DIR/$NAME.tmp' && mv '$DIR/$NAME.tmp' '$DIR/$NAME'"
else
    mkdir -p "$DEST"
    cp "$APK" "$DEST/$NAME.tmp"
    chmod 644 "$DEST/$NAME.tmp"
    mv "$DEST/$NAME.tmp" "$DEST/$NAME"
fi
echo ">> Published $NAME. It is on the Downloads page now."
