# Releasing a new Desktop app version

Steps to push a new version of the desktop annotator app (`desktop/`) to every annotator PC. Installed apps pick it up by themselves.

Publishing copies the build into the server's `desktop_releases` folder. The backend reads that folder directly. No restart is needed. Below, `<server>` stands for the address of your Drishti server, for example `http://drishti.example.com`.

## One-time setup (on the build machine)

You need this for the portable build that runs on any distro:

```bash
uv tool install cargo-zigbuild
uv tool install ziglang
```

Back up the signing key at `~/.config/drishti-desktop-release/signing-key.pem`. Every release must be signed with this same key. If you lose it, every PC needs one manual reinstall.

## Every release

1. Raise the version in `desktop/Cargo.toml`, for example `version = "0.1.0"` to `version = "0.2.0"`. Apps only update to a higher number.

2. Build:

   ```bash
   cd ~/Desktop/Projects/DrishtiV2/drishti-annotation-tool/desktop
   DRISHTI_RELEASE_NOTES="Short note about what changed" ./packaging/build.sh
   ```

   The build output should say `Portable build (glibc 2.17)`. If it says `WARNING: cargo-zigbuild not found`, do the one-time setup first.

3. Publish:

   ```bash
   ./packaging/publish.sh ../backend/desktop_releases
   ```

   If the backend ever moves to another machine, pass its SSH path instead: `./packaging/publish.sh user@host:/path/to/repo/backend/desktop_releases`.

4. Check it is live:

   ```bash
   curl -s <server>/api/desktop/latest/
   ```

   It should show the new version.

Annotator apps update within 6 hours, at their next start, or right away when someone clicks **Check for updates**. They then show a **Restart to update** button. If nobody clicks it, the new version starts the next time the app is opened.

## Notes

- **First time only:** the server needs the backend code that has `backend/core/desktop_views.py`. After pulling it, restart the backend container once.
- **Rollback:** apps never move to a lower version. To undo a bad release, check out the old code, give it a higher version number (for example `0.2.1`), and release that.
- **New PCs:** install from the server instead of copying files:
  - Ubuntu/Debian: download `<server>/api/desktop/files/drishti-desktop_<version>_amd64.deb`, then `sudo apt install ./drishti-desktop_<version>_amd64.deb`
  - Other distros: download `drishti-desktop-<version>-linux-x86_64.tar.gz` from the same path, unpack it and run `./install.sh`
- **Files:** `dist/update/` has everything `publish.sh` uploads: the gzipped binary, `latest.json` (version and signature), the .deb and the tar.gz.
- More detail is in `desktop/README.md` under "Auto update".
