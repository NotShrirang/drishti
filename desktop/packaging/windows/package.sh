#!/usr/bin/env bash
# Package a built drishti-desktop.exe into the Windows installer and a portable zip.
# Called by packaging/build.sh. Needs makensis, ImageMagick and zip. packaging/build.sh runs
# this inside the Docker image from packaging/windows/Dockerfile when they are not installed.
#
#   package.sh <version> <path to drishti-desktop.exe> <output folder>

set -euo pipefail
VERSION="$1"
EXE="$2"
# Absolute, because makensis reads OutFile relative to the .nsi file's folder.
OUT="$(cd "$3" && pwd)"
HERE="$(cd "$(dirname "$0")" && pwd)"

STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
cp "$EXE" "$STAGE/drishti-desktop.exe"
# One .ico with the sizes Windows uses for the Start Menu, desktop and taskbar.
convert "$HERE/../../assets/icon.png" -background none -define icon:auto-resize=256,64,48,32,16 "$STAGE/drishti.ico"

SETUP="$OUT/drishti-desktop-${VERSION}-windows-x64-setup.exe"
makensis -V2 -DVERSION="$VERSION" -DSRC="$STAGE" -DOUT="$SETUP" "$HERE/installer.nsi"
echo ">> Built $SETUP"

# Portable zip, for PCs where installers are blocked. Unzip anywhere and run the exe.
Z="$STAGE/zip/Drishti-${VERSION}"
mkdir -p "$Z"
cp "$STAGE/drishti-desktop.exe" "$STAGE/drishti.ico" "$Z/"
ZIP="$OUT/drishti-desktop-${VERSION}-windows-x64.zip"
rm -f "$ZIP"
(cd "$STAGE/zip" && zip -qr9 - "Drishti-${VERSION}") > "$ZIP"
echo ">> Built $ZIP"
