//! Remote auto update.
//!
//! 1. The backend publishes `latest.json` and a gzipped binary under `/api/desktop/`.
//! 2. A background thread checks it soon after start, after each login and every 6 hours.
//! 3. A newer version only shows a popup. The user picks "Update now", "Later" or "Skip this
//!    version". Nothing is downloaded until they pick "Update now".
//! 4. The download's ed25519 signature is checked against the public key baked into this
//!    build. Then it is saved in `~/.local/share/drishti-desktop/app/` and the app restarts
//!    into it. If that restart fails, the next start of the installed app switches to the
//!    newer copy by itself (`run_newer_if_any`).
//!
//! The update lives in the user's home folder. So it works the same for the .deb (root owned
//! /usr/bin) and the tar.gz install, and it never needs sudo.
//!
//! Windows works the same way. The update goes to `%LOCALAPPDATA%\drishti-desktop\app\`, and
//! latest.json has a `windows` section with its own file and signature. Linux apps ignore it.
//!
//! Builds without a public key (plain `cargo build`) never update. This keeps dev builds safe.

use std::io::{Read, Write};
#[cfg(unix)]
use std::os::unix::fs::PermissionsExt;
#[cfg(unix)]
use std::os::unix::process::CommandExt;
use std::path::PathBuf;
use std::process::Command;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use eframe::egui;
use serde::Deserialize;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
/// Hex ed25519 public key. Set by packaging/build.sh from the release signing key.
const PUBKEY_HEX: Option<&str> = option_env!("DRISHTI_UPDATE_PUBKEY");

const FIRST_CHECK_DELAY: Duration = Duration::from_secs(20);
const CHECK_EVERY: Duration = Duration::from_secs(6 * 3600);
const MAX_DOWNLOAD: u64 = 64 << 20;
const MAX_BINARY: u64 = 128 << 20;
/// The signature covers the binary followed by this text and the version. So an old signed
/// binary cannot be passed off as a newer version.
const SIGN_SUFFIX: &str = "drishti-desktop-version:";
/// Set on a process started from the update folder, so it never re-runs itself in a loop.
const ENV_CHILD: &str = "DRISHTI_UPDATED_CHILD";
/// Set by "Restart to update": wait for the old window to close instead of focusing it.
pub const ENV_WAIT: &str = "DRISHTI_WAIT_FOR_OLD";

pub fn enabled() -> bool {
    PUBKEY_HEX.is_some() && std::env::var_os("DRISHTI_NO_UPDATE").is_none()
}

fn app_dir() -> PathBuf {
    crate::store::data_root().join("app")
}

fn bin_path(version: &str) -> PathBuf {
    // ".exe" on Windows, nothing on Linux.
    app_dir().join(format!("drishti-desktop-{version}{}", std::env::consts::EXE_SUFFIX))
}

/// "1.2.3" or "v1.2.3". Anything after "-" or "+" is ignored.
pub fn parse_version(s: &str) -> Option<(u64, u64, u64)> {
    let s = s.trim().trim_start_matches('v');
    let s = s.split(['-', '+']).next()?;
    let mut it = s.split('.').map(|p| p.parse::<u64>().ok());
    let v = (it.next()??, it.next().unwrap_or(Some(0))?, it.next().unwrap_or(Some(0))?);
    if it.next().is_some() {
        return None;
    }
    Some(v)
}

fn is_newer(a: &str, b: &str) -> bool {
    match (parse_version(a), parse_version(b)) {
        (Some(a), Some(b)) => a > b,
        _ => false,
    }
}

/// Version of the update saved in the home folder, if its binary is there.
fn installed_update() -> Option<String> {
    let v = std::fs::read_to_string(app_dir().join("current")).ok()?.trim().to_string();
    parse_version(&v)?;
    bin_path(&v).is_file().then_some(v)
}

/// Called first thing in main. If a newer version was downloaded earlier, run it instead.
pub fn run_newer_if_any() {
    if !enabled() || std::env::var_os(ENV_CHILD).is_some() {
        return;
    }
    let Some(v) = installed_update() else { return };
    if !is_newer(&v, VERSION) {
        // The installed package is as new or newer (someone installed a new .deb). The old
        // download is not needed any more.
        let _ = std::fs::remove_dir_all(app_dir());
        return;
    }
    let path = bin_path(&v);
    let mut cmd = Command::new(&path);
    cmd.args(std::env::args_os().skip(1)).env(ENV_CHILD, "1");
    // Linux: replace this process with the new version. exec only returns on failure.
    #[cfg(unix)]
    let err = cmd.exec();
    // Windows has no exec. Start the new version and quit this one.
    #[cfg(windows)]
    let err = match cmd.spawn() {
        Ok(_) => std::process::exit(0),
        Err(e) => e,
    };
    // Fall back to the installed version.
    eprintln!("Could not start update {}: {err}. Using version {VERSION}.", path.display());
}

/// Start the downloaded version for "Restart to update". The caller then closes this window.
pub fn spawn_new_version() -> Result<(), String> {
    let v = installed_update().ok_or("the update is missing")?;
    Command::new(bin_path(&v))
        .args(std::env::args_os().skip(1))
        .env(ENV_CHILD, "1")
        .env(ENV_WAIT, "1")
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[derive(Clone, Default, PartialEq)]
pub enum State {
    #[default]
    Idle,
    /// Built without a signing key, or turned off with DRISHTI_NO_UPDATE.
    Disabled,
    Checking,
    UpToDate,
    /// A newer version is on the server. Not downloaded until the user says so.
    Available { version: String, notes: String },
    Downloading(String),
    Ready { version: String, notes: String },
    Failed(String),
}

/// One release for one OS. The top level of latest.json is the Linux release (older Linux
/// apps only know that). The `windows` key holds the same fields for Windows.
#[derive(Deserialize)]
struct Manifest {
    version: String,
    /// File name served by `/api/desktop/files/<file>`, or a full http(s) URL.
    file: String,
    /// Hex ed25519 signature of: binary bytes + SIGN_SUFFIX + version.
    signature: String,
    #[serde(default)]
    notes: String,
    #[serde(default)]
    windows: Option<Box<Manifest>>,
}

impl Manifest {
    /// The release for the OS this app runs on. None if the server has none for it.
    fn for_this_os(self) -> Option<Manifest> {
        if cfg!(windows) {
            self.windows.map(|b| *b)
        } else {
            Some(self)
        }
    }
}

/// First bytes of a program file for this OS, so a Linux binary is never saved on Windows.
fn is_program_for_this_os(bin: &[u8]) -> bool {
    if cfg!(windows) {
        bin.starts_with(b"MZ")
    } else {
        bin.starts_with(b"\x7fELF")
    }
}

enum Cmd {
    Check(String),
    Download,
}

pub struct Updater {
    state: Arc<Mutex<State>>,
    tx: Option<mpsc::Sender<Cmd>>,
}

impl Updater {
    pub fn start(ctx: egui::Context, server: String) -> Self {
        if !enabled() {
            return Self { state: Arc::new(Mutex::new(State::Disabled)), tx: None };
        }
        let state = Arc::new(Mutex::new(State::Idle));
        // A download from an earlier run that was never started.
        if let Some(v) = installed_update().filter(|v| is_newer(v, VERSION)) {
            *state.lock().unwrap() = State::Ready { version: v, notes: String::new() };
        }
        let (tx, rx) = mpsc::channel::<Cmd>();
        let st = state.clone();
        std::thread::Builder::new()
            .name("update".into())
            .spawn(move || update_loop(server, rx, st, ctx))
            .ok();
        Self { state, tx: Some(tx) }
    }

    /// Check now (after login, or the "Check for updates" button).
    pub fn check(&self, server: &str) {
        if let Some(tx) = &self.tx {
            let _ = tx.send(Cmd::Check(server.to_string()));
        }
    }

    /// The user said yes. Download, check and save the newest version.
    pub fn download(&self) {
        if let Some(tx) = &self.tx {
            // Set now, so the UI shows progress at once instead of the old "Available".
            *self.state.lock().unwrap() = State::Checking;
            let _ = tx.send(Cmd::Download);
        }
    }

    pub fn state(&self) -> State {
        self.state.lock().unwrap().clone()
    }
}

fn update_loop(mut server: String, rx: mpsc::Receiver<Cmd>, state: Arc<Mutex<State>>, ctx: egui::Context) {
    let set = |s: State| {
        *state.lock().unwrap() = s;
        ctx.request_repaint();
    };
    let mut wait = FIRST_CHECK_DELAY;
    loop {
        let mut download = false;
        let mut take = |c: Cmd| match c {
            Cmd::Check(s) => server = s,
            Cmd::Download => download = true,
        };
        match rx.recv_timeout(wait) {
            Ok(c) => take(c),
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
        while let Ok(c) = rx.try_recv() {
            take(c);
        }
        wait = CHECK_EVERY;

        let before = state.lock().unwrap().clone();
        if !matches!(before, State::Ready { .. } | State::Available { .. }) || download {
            set(State::Checking);
        }
        match check_once(&server, &set, download) {
            Ok(s) => set(s),
            // Keep showing a found update even if a later check fails. A failed download
            // shows its error, so the user knows why nothing happened.
            Err(_) if !download && matches!(before, State::Ready { .. } | State::Available { .. }) => set(before),
            Err(e) => {
                eprintln!("Update check failed: {e}");
                set(State::Failed(e));
            }
        }
    }
}

/// Look for a newer version. Only downloads it when `download` is true (the user said yes).
fn check_once(base: &str, set: &dyn Fn(State), download: bool) -> Result<State, String> {
    let base = crate::api::normalize_base_url(base);
    if base.is_empty() {
        return Err("no server address".into());
    }
    let agent = ureq::AgentBuilder::new().timeout_connect(Duration::from_secs(10)).timeout_read(Duration::from_secs(60)).build();

    let m: Manifest = match agent.get(&format!("{base}/desktop/latest/")).call() {
        Ok(r) => r.into_json().map_err(|e| format!("bad latest.json: {e}"))?,
        // Nothing published on this server.
        Err(ureq::Error::Status(404, _)) => return Ok(State::UpToDate),
        Err(ureq::Error::Status(code, _)) => return Err(format!("server said HTTP {code}")),
        Err(_) => return Err("server not reachable".into()),
    };
    // No release for this OS published yet.
    let Some(m) = m.for_this_os() else { return Ok(State::UpToDate) };
    if parse_version(&m.version).is_none() {
        return Err(format!("bad version in latest.json: {:?}", m.version));
    }
    // A download from earlier that is not running yet.
    if let Some(have) = installed_update().filter(|v| is_newer(v, VERSION)) {
        if !is_newer(&m.version, &have) {
            return Ok(State::Ready { version: have, notes: m.notes });
        }
    }
    if !is_newer(&m.version, VERSION) {
        return Ok(State::UpToDate);
    }
    if !download {
        return Ok(State::Available { version: m.version, notes: m.notes });
    }

    set(State::Downloading(m.version.clone()));
    let url = if m.file.starts_with("http://") || m.file.starts_with("https://") {
        m.file.clone()
    } else if !m.file.is_empty() && m.file.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c)) {
        format!("{base}/desktop/files/{}", m.file)
    } else {
        return Err(format!("bad file name in latest.json: {:?}", m.file));
    };
    let resp = agent.get(&url).call().map_err(|e| match e {
        ureq::Error::Status(code, _) => format!("download failed: HTTP {code}"),
        _ => "download failed: server not reachable".to_string(),
    })?;
    let mut raw = Vec::new();
    resp.into_reader().take(MAX_DOWNLOAD + 1).read_to_end(&mut raw).map_err(|e| format!("download failed: {e}"))?;
    if raw.len() as u64 > MAX_DOWNLOAD {
        return Err("download is too big".into());
    }

    let bin = if raw.starts_with(&[0x1f, 0x8b]) {
        let mut out = Vec::new();
        flate2::read::GzDecoder::new(&raw[..]).take(MAX_BINARY + 1).read_to_end(&mut out).map_err(|e| format!("could not unpack update: {e}"))?;
        if out.len() as u64 > MAX_BINARY {
            return Err("update is too big".into());
        }
        out
    } else {
        raw
    };
    if !is_program_for_this_os(&bin) {
        return Err(format!("download is not a {} program", if cfg!(windows) { "Windows" } else { "Linux" }));
    }
    verify(&bin, &m.version, &m.signature)?;
    install(&bin, &m.version).map_err(|e| format!("could not save update: {e}"))?;
    Ok(State::Ready { version: m.version, notes: m.notes })
}

fn from_hex(s: &str) -> Option<Vec<u8>> {
    let s = s.trim();
    if s.len() & 1 == 1 {
        return None;
    }
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(s.get(i..i + 2)?, 16).ok()).collect()
}

fn verify(bin: &[u8], version: &str, sig_hex: &str) -> Result<(), String> {
    let pk = PUBKEY_HEX
        .and_then(from_hex)
        .and_then(|b| ed25519_compact::PublicKey::from_slice(&b).ok())
        .ok_or("this build has a bad update key")?;
    let sig = from_hex(sig_hex)
        .and_then(|b| ed25519_compact::Signature::from_slice(&b).ok())
        .ok_or("bad signature in latest.json")?;
    let mut msg = Vec::with_capacity(bin.len() + 64);
    msg.extend_from_slice(bin);
    msg.extend_from_slice(SIGN_SUFFIX.as_bytes());
    msg.extend_from_slice(version.as_bytes());
    pk.verify(&msg, &sig).map_err(|_| "signature check failed. The update was not installed.".to_string())
}

fn install(bin: &[u8], version: &str) -> std::io::Result<()> {
    let dir = app_dir();
    std::fs::create_dir_all(&dir)?;
    let tmp = dir.join(format!(".download-{version}"));
    {
        let mut f = std::fs::File::create(&tmp)?;
        f.write_all(bin)?;
        #[cfg(unix)]
        f.set_permissions(std::fs::Permissions::from_mode(0o755))?;
        f.sync_all()?;
    }
    let path = bin_path(version);
    std::fs::rename(&tmp, &path)?;
    crate::store::write_atomic(&dir.join("current"), version.as_bytes())?;
    // Remove older downloads. A running copy keeps working after its file is deleted.
    let keep = path.file_name().map(|n| n.to_os_string());
    for e in std::fs::read_dir(&dir)?.flatten() {
        let name = e.file_name();
        if name.to_string_lossy().starts_with("drishti-desktop-") && Some(&name) != keep.as_ref() {
            let _ = std::fs::remove_file(e.path());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions() {
        assert_eq!(parse_version("0.1.0"), Some((0, 1, 0)));
        assert_eq!(parse_version("v1.2"), Some((1, 2, 0)));
        assert_eq!(parse_version("1.2.3-beta"), Some((1, 2, 3)));
        assert_eq!(parse_version("1.x"), None);
        assert_eq!(parse_version("1.2.3.4"), None);
        assert!(is_newer("0.10.0", "0.9.9"));
        assert!(!is_newer("0.1.0", "0.1.0"));
        assert!(!is_newer("junk", "0.1.0"));
    }

    #[test]
    fn manifest_per_os() {
        let linux_only = r#"{"version":"0.1.2","file":"a.gz","signature":"00"}"#;
        let both = r#"{"version":"0.1.3","file":"a.gz","signature":"00",
            "windows":{"version":"0.1.3","file":"w.gz","signature":"11","notes":"hi"}}"#;
        let m: Manifest = serde_json::from_str(linux_only).unwrap();
        assert_eq!(m.for_this_os().map(|m| m.file), (!cfg!(windows)).then(|| "a.gz".to_string()));
        let m: Manifest = serde_json::from_str(both).unwrap();
        let want = if cfg!(windows) { "w.gz" } else { "a.gz" };
        assert_eq!(m.for_this_os().unwrap().file, want);
    }

    #[test]
    fn hex() {
        assert_eq!(from_hex("00ff10"), Some(vec![0, 255, 16]));
        assert_eq!(from_hex("0"), None);
        assert_eq!(from_hex("zz"), None);
    }
}
