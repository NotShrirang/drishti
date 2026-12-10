#!/usr/bin/env bash
# Build Drishti Desktop for distribution.
#
# Output (in desktop/dist/):
#   drishti-desktop_<version>_amd64.deb        for Ubuntu / Debian / Mint / Pop!_OS
#   drishti-desktop-<version>-linux-x86_64.tar.gz   for any other distro (has install.sh)
#   drishti-desktop-<version>-windows-x64-setup.exe  Windows 10/11 installer (no admin needed)
#   drishti-desktop-<version>-windows-x64.zip        Windows portable zip
#
# The Windows build needs cargo-zigbuild (below), the Rust target
# (rustup target add x86_64-pc-windows-gnu), and either makensis + ImageMagick + zip or Docker.
# Skip it with DRISHTI_SKIP_WINDOWS=1.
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
Maintainer: Shrirang Mahajan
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

# ---------------- Windows .exe, installer and zip ----------------
WIN_EXE=""
if [ "${DRISHTI_SKIP_WINDOWS:-0}" != "1" ]; then
    if ! command -v cargo-zigbuild >/dev/null 2>&1; then
        echo ">> WARNING: cargo-zigbuild not found, skipping Windows. See the notes at the top."
    elif ! rustup target list --installed | grep -qx x86_64-pc-windows-gnu; then
        echo ">> WARNING: Rust Windows target missing, skipping Windows. Run: rustup target add x86_64-pc-windows-gnu"
    else
        echo ">> Windows build with cargo-zigbuild"
        cargo zigbuild --release --target x86_64-pc-windows-gnu
        WIN_EXE="target/x86_64-pc-windows-gnu/release/${NAME}.exe"
        if command -v makensis >/dev/null 2>&1 && command -v convert >/dev/null 2>&1 && command -v zip >/dev/null 2>&1; then
            packaging/windows/package.sh "$VERSION" "$WIN_EXE" dist
        else
            echo ">> Packaging the Windows installer in Docker (makensis not installed here)"
            docker build -q -t drishti-desktop-wintools packaging/windows >/dev/null
            docker run --rm -u "$(id -u):$(id -g)" -v "$PWD:/src" -w /src drishti-desktop-wintools \
                packaging/windows/package.sh "$VERSION" "$WIN_EXE" dist
        fi
    fi
fi

# ---------------- auto update files ----------------
# Copy everything in dist/update/ to the server's backend/desktop_releases/ (see publish.sh).
U=dist/update
rm -rf "$U"
mkdir -p "$U"

# The signature covers the binary plus its version, so an old build cannot pose as a new one.
sign() {
    local msg
    msg=$(mktemp)
    { cat "$1"; printf 'drishti-desktop-version:%s' "$VERSION"; } > "$msg"
    openssl pkeyutl -sign -inkey "$KEY" -rawin -in "$msg" | od -An -v -tx1 | tr -d ' \n'
    rm -f "$msg"
}

GZ="${NAME}-${VERSION}.gz"
gzip -9 -n -c "$BIN" > "$U/$GZ"
SIG=$(sign "$BIN")
# Optional release notes, shown in the app's tooltip:
#   DRISHTI_RELEASE_NOTES="Fixed zoom on small screens" ./packaging/build.sh
NOTES=$(printf '%s' "${DRISHTI_RELEASE_NOTES:-}" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/\t/ /g' | awk 'NR>1{printf "\\n"} {printf "%s", $0}')

# The top level is the Linux release (older Linux apps only read that). Windows apps read the
# "windows" section. Old Linux apps ignore it.
WIN_JSON=""
if [ -n "$WIN_EXE" ]; then
    WGZ="${NAME}-${VERSION}-windows.gz"
    gzip -9 -n -c "$WIN_EXE" > "$U/$WGZ"
    WIN_JSON=$(cat <<EOF
,
  "windows": {
    "version": "${VERSION}",
    "file": "${WGZ}",
    "signature": "$(sign "$WIN_EXE")",
    "size": $(stat -c%s "$WIN_EXE"),
    "notes": "${NOTES}"
  }
EOF
)
fi

cat > "$U/latest.json" <<EOF
{
  "version": "${VERSION}",
  "file": "${GZ}",
  "signature": "${SIG}",
  "size": $(stat -c%s "$BIN"),
  "notes": "${NOTES}",
  "released": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"${WIN_JSON}
}
EOF
python3 -m json.tool "$U/latest.json" >/dev/null || { echo ">> ERROR: latest.json is not valid JSON"; exit 1; }
cp "$DEB" "$TGZ" "$U/"
[ -n "$WIN_EXE" ] && cp dist/${NAME}-${VERSION}-windows-x64-setup.exe dist/${NAME}-${VERSION}-windows-x64.zip "$U/"
echo ">> Built $U/ (auto update files)"

ls -la dist/ "$U"
