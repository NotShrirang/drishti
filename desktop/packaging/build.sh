#!/usr/bin/env bash
# Build Drishti Desktop for distribution.
#
# Output (in desktop/dist/):
#   drishti-desktop_<version>_amd64.deb        for Ubuntu / Debian / Mint / Pop!_OS
#   drishti-desktop-<version>-linux-x86_64.tar.gz   for any other distro (has install.sh)
#
# The binary is linked against glibc 2.17 using cargo-zigbuild, so it runs on any
# x86-64 distro from about 2014 onwards. Without cargo-zigbuild it falls back to a
# normal build, which only runs on distros as new as the build machine.
#
# Optional: bake in the server address so annotators never need the Advanced field:
#   DRISHTI_DEFAULT_SERVER=http://10.0.0.5:8000/api ./packaging/build.sh
#
# One-time setup for the portable build:
#   uv tool install cargo-zigbuild && uv tool install ziglang
#   (or: pip install cargo-zigbuild ziglang)

set -euo pipefail
cd "$(dirname "$0")/.."

NAME=drishti-desktop
VERSION=$(grep -m1 '^version' Cargo.toml | cut -d'"' -f2)
TARGET=x86_64-unknown-linux-gnu

# ---------------- update signing key ----------------
# The public key is baked into the app. The app only installs updates signed with the
# private key. Keep the private key safe and backed up: if it is lost, installed apps can
# no longer auto update and must be reinstalled by hand once.
KEY="${DRISHTI_SIGNING_KEY:-$HOME/.config/drishti-desktop-release/signing-key.pem}"
if [ ! -f "$KEY" ]; then
    echo ">> Creating a new update signing key: $KEY"
    echo ">> BACK IT UP. Every future release must be signed with this same key."
    mkdir -p "$(dirname "$KEY")"
    (umask 077 && openssl genpkey -algorithm ed25519 -out "$KEY")
fi
DRISHTI_UPDATE_PUBKEY=$(openssl pkey -in "$KEY" -pubout -outform DER | tail -c 32 | od -An -v -tx1 | tr -d ' \n')
export DRISHTI_UPDATE_PUBKEY
echo ">> Update public key: $DRISHTI_UPDATE_PUBKEY"

if command -v cargo-zigbuild >/dev/null 2>&1; then
    echo ">> Portable build (glibc 2.17) with cargo-zigbuild"
    cargo zigbuild --release --target "${TARGET}.2.17"
    BIN="target/${TARGET}/release/${NAME}"
else
    echo ">> WARNING: cargo-zigbuild not found. Building for this machine's glibc only."
    echo ">>          Older distros may fail to start it. See the setup notes at the top of this file."
    cargo build --release
    BIN="target/release/${NAME}"
fi

mkdir -p dist
rm -rf dist/deb dist/tar

# ---------------- .deb ----------------
D=dist/deb
install -Dm755 "$BIN" "$D/usr/bin/${NAME}"
install -Dm644 packaging/${NAME}.desktop "$D/usr/share/applications/${NAME}.desktop"
install -Dm644 assets/icon.png "$D/usr/share/icons/hicolor/256x256/apps/${NAME}.png"
mkdir -p "$D/DEBIAN"
cat > "$D/DEBIAN/control" <<EOF
Package: ${NAME}
Version: ${VERSION}
Section: graphics
Priority: optional
Architecture: amd64
Maintainer: Skylark Labs
Depends: libc6 (>= 2.17), libgl1 | libgl1-mesa-glx, libx11-6, libx11-xcb1, libxcursor1, libxi6, libxkbcommon0, libxkbcommon-x11-0
Recommends: libegl1, libwayland-client0, libwayland-egl1 | libwayland-egl1-mesa, libxrandr2
Description: Drishti annotator desktop app
 Annotator-only desktop client for the Drishti annotation webapp.
 Works offline and syncs changes when the server is reachable.
EOF
DEB="dist/${NAME}_${VERSION}_amd64.deb"
dpkg-deb --root-owner-group --build "$D" "$DEB" >/dev/null
echo ">> Built $DEB"

# ---------------- portable tar.gz ----------------
T="dist/tar/${NAME}-${VERSION}"
install -Dm755 "$BIN" "$T/${NAME}"
install -Dm644 packaging/${NAME}.desktop "$T/${NAME}.desktop"
install -Dm644 assets/icon.png "$T/${NAME}.png"
install -Dm755 packaging/install.sh "$T/install.sh"
TGZ="dist/${NAME}-${VERSION}-linux-x86_64.tar.gz"
tar -C dist/tar -czf "$TGZ" "${NAME}-${VERSION}"
echo ">> Built $TGZ"

rm -rf dist/deb dist/tar

# ---------------- auto update files ----------------
# Copy everything in dist/update/ to the server's backend/desktop_releases/ (see publish.sh).
U=dist/update
rm -rf "$U"
mkdir -p "$U"
GZ="${NAME}-${VERSION}.gz"
gzip -9 -n -c "$BIN" > "$U/$GZ"
# The signature covers the binary plus its version, so an old build cannot pose as a new one.
MSG=$(mktemp)
{ cat "$BIN"; printf 'drishti-desktop-version:%s' "$VERSION"; } > "$MSG"
SIG=$(openssl pkeyutl -sign -inkey "$KEY" -rawin -in "$MSG" | od -An -v -tx1 | tr -d ' \n')
rm -f "$MSG"
# Optional release notes, shown in the app's tooltip:
#   DRISHTI_RELEASE_NOTES="Fixed zoom on small screens" ./packaging/build.sh
NOTES=$(printf '%s' "${DRISHTI_RELEASE_NOTES:-}" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/\t/ /g' | awk 'NR>1{printf "\\n"} {printf "%s", $0}')
cat > "$U/latest.json" <<EOF
{
  "version": "${VERSION}",
  "file": "${GZ}",
  "signature": "${SIG}",
  "size": $(stat -c%s "$BIN"),
  "notes": "${NOTES}",
  "released": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
EOF
cp "$DEB" "$TGZ" "$U/"
echo ">> Built $U/ (auto update files)"

ls -la dist/ "$U"
