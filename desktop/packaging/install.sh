#!/usr/bin/env bash
# Install Drishti Desktop from the portable tar.gz.
#   ./install.sh           install for this user only (no sudo), into ~/.local
#   sudo ./install.sh      install for all users, into /usr/local
#   ./install.sh --remove  uninstall (use sudo if it was installed with sudo)

set -euo pipefail
cd "$(dirname "$0")"
NAME=drishti-desktop

if [ "$(id -u)" = "0" ]; then
    PREFIX=/usr/local
else
    PREFIX="$HOME/.local"
fi
BIN_DIR="$PREFIX/bin"
APP_DIR="$PREFIX/share/applications"
ICON_DIR="$PREFIX/share/icons/hicolor/256x256/apps"

if [ "${1:-}" = "--remove" ]; then
    rm -f "$BIN_DIR/$NAME" "$APP_DIR/$NAME.desktop" "$ICON_DIR/$NAME.png"
    echo "Removed Drishti from $PREFIX."
    echo "Your saved work and cache are in ~/.local/share/drishti-desktop (not deleted)."
    exit 0
fi

install -Dm755 "$NAME" "$BIN_DIR/$NAME"
install -Dm644 "$NAME.png" "$ICON_DIR/$NAME.png"
# Use the full path so the menu entry works even if ~/.local/bin is not on PATH.
sed "s|^Exec=.*|Exec=$BIN_DIR/$NAME|" "$NAME.desktop" > "$NAME.desktop.tmp"
install -Dm644 "$NAME.desktop.tmp" "$APP_DIR/$NAME.desktop"
rm -f "$NAME.desktop.tmp"
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$APP_DIR" >/dev/null 2>&1 || true

echo "Installed Drishti to $BIN_DIR/$NAME"
echo "Open it from the applications menu (search for \"Drishti\") or run: $BIN_DIR/$NAME"
