//! Everything that lives on disk: app config, saved session, cached server data,
//! cached image files, and the offline outbox (changes waiting to be sent).
//!
//! Layout (on Windows: %APPDATA%\drishti-desktop and %LOCALAPPDATA%\drishti-desktop):
//!   ~/.config/drishti-desktop/config.json
//!   ~/.local/share/drishti-desktop/<server>/u<user_id>/
//!       my_work.json
//!       batches/<batch_id>.json
//!       pages/b<batch>_<query key>_p<page>.json   ("all", or a hash of filters + sort)
//!       images/<image_id>.json      (image detail with annotations)
//!       images/<image_id>.img       (raw image file)
//!       keys.json                   (keyboard shortcuts this user changed)
//!       outbox.json                 (unsynced changes)
//!       failed.json                 (changes the server rejected)

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use crate::models::*;

pub const PAGE_SIZE: i64 = 100;

pub fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

#[cfg(not(windows))]
fn home() -> PathBuf {
    std::env::var_os("HOME").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("/tmp"))
}

#[cfg(not(windows))]
fn config_dir() -> PathBuf {
    std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .unwrap_or_else(|| home().join(".config"))
        .join("drishti-desktop")
}

#[cfg(not(windows))]
pub fn data_root() -> PathBuf {
    std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .unwrap_or_else(|| home().join(".local/share"))
        .join("drishti-desktop")
}

/// A Windows folder from an environment variable, like `%APPDATA%`.
#[cfg(windows)]
fn win_dir(var: &str) -> PathBuf {
    std::env::var_os(var)
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| std::env::var_os("USERPROFILE").map(PathBuf::from))
        .unwrap_or_else(std::env::temp_dir)
}

/// `%APPDATA%\drishti-desktop`: settings and the login token. Private to the Windows user.
#[cfg(windows)]
fn config_dir() -> PathBuf {
    win_dir("APPDATA").join("drishti-desktop")
}

/// `%LOCALAPPDATA%\drishti-desktop`: cache, outbox and downloaded updates. Local, because
/// image caches should not roam with the user profile.
#[cfg(windows)]
pub fn data_root() -> PathBuf {
    win_dir("LOCALAPPDATA").join("drishti-desktop")
}

/// Write to a temp file and rename, so a crash or power cut never leaves a half written file.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let tmp = path.with_extension("tmp");
    {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
    }
    fs::rename(&tmp, path)
}

fn write_json<T: Serialize>(path: &Path, v: &T) {
    if let Ok(bytes) = serde_json::to_vec(v) {
        if let Err(e) = write_atomic(path, &bytes) {
            eprintln!("drishti: failed to write {}: {e}", path.display());
        }
    }
}

fn read_json<T: DeserializeOwned>(path: &Path) -> Option<T> {
    let bytes = fs::read(path).ok()?;
    serde_json::from_slice(&bytes).ok()
}

// ---------------------------------------------------------------------------
// Config + session
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Session {
    pub server: String,
    pub token: String,
    pub user: User,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Config {
    pub server_url: String,
    pub last_username: String,
    pub auto_save: bool,
    pub keep_aspect: bool,
    pub session: Option<Session>,
    /// Version the user chose "Skip this version" for. No popup for it, the button stays.
    pub skipped_update: String,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            // Set DRISHTI_DEFAULT_SERVER when building to bake in the real server address.
            server_url: option_env!("DRISHTI_DEFAULT_SERVER").unwrap_or("http://localhost:8000/api").into(),
            last_username: String::new(),
            auto_save: true,
            keep_aspect: false,
            session: None,
            skipped_update: String::new(),
        }
    }
}

impl Config {
    pub fn load() -> Self {
        read_json(&config_dir().join("config.json")).unwrap_or_default()
    }

    pub fn save(&self) {
        let path = config_dir().join("config.json");
        write_json(&path, self);
        // The file holds the login token. Keep it private to this Linux user.
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
        }
    }
}

// ---------------------------------------------------------------------------
// Per user data store
// ---------------------------------------------------------------------------

#[derive(Clone)]
pub struct Store {
    root: PathBuf,
}

fn sanitize(s: &str) -> String {
    s.chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '-' { c } else { '_' })
        .collect()
}

impl Store {
    pub fn new(server: &str, user_id: i64) -> Self {
        let root = data_root().join(sanitize(server)).join(format!("u{user_id}"));
        let _ = fs::create_dir_all(root.join("images"));
        let _ = fs::create_dir_all(root.join("pages"));
        let _ = fs::create_dir_all(root.join("batches"));
        Self { root }
    }

    // ----- my work -----
    pub fn save_my_work(&self, w: &MyWork) {
        write_json(&self.root.join("my_work.json"), w);
    }
    pub fn load_my_work(&self) -> Option<MyWork> {
        read_json(&self.root.join("my_work.json"))
    }

    // ----- all batches (admins) -----
    pub fn save_batches(&self, b: &[BatchSummary]) {
        write_json(&self.root.join("batches.json"), &b);
    }
    pub fn load_batches(&self) -> Option<Vec<BatchSummary>> {
        read_json(&self.root.join("batches.json"))
    }

    // ----- batch detail -----
    pub fn save_batch(&self, b: &BatchDetail) {
        write_json(&self.root.join("batches").join(format!("{}.json", b.id)), b);
    }
    pub fn load_batch(&self, id: i64) -> Option<BatchDetail> {
        read_json(&self.root.join("batches").join(format!("{id}.json")))
    }

    // ----- keyboard shortcuts of this user -----
    pub fn load_keys(&self) -> crate::keys::KeyMap {
        match read_json(&self.root.join("keys.json")) {
            Some(file) => crate::keys::KeyMap::from_file(&file),
            None => crate::keys::KeyMap::default(),
        }
    }
    /// Default keys are not kept on disk, so a later version can change a default.
    pub fn save_keys(&self, keys: &crate::keys::KeyMap) {
        let path = self.root.join("keys.json");
        if keys.is_default() {
            let _ = fs::remove_file(path);
        } else {
            write_json(&path, &keys.to_file());
        }
    }

    // ----- where the user stopped -----
    /// The image the user had open last in a batch, and the list page it was on.
    /// The page is only a fallback for offline use. Online, the server finds the page.
    pub fn last_image(&self, batch: i64) -> Option<(i64, i64)> {
        let all: std::collections::HashMap<String, (i64, i64)> = read_json(&self.root.join("last_images.json"))?;
        all.get(&batch.to_string()).copied()
    }
    pub fn save_last_image(&self, batch: i64, image: i64, page: i64) {
        let path = self.root.join("last_images.json");
        let mut all: std::collections::HashMap<String, (i64, i64)> = read_json(&path).unwrap_or_default();
        if all.insert(batch.to_string(), (image, page)) != Some((image, page)) {
            write_json(&path, &all);
        }
    }

    // ----- image list pages -----
    /// `key` is `ImageQuery::cache_key()`. "all" is the plain list with no filter or sort.
    fn page_path(&self, batch: i64, key: &str, page: i64) -> PathBuf {
        self.root.join("pages").join(format!("b{batch}_{key}_p{page}.json"))
    }
    pub fn save_page(&self, batch: i64, key: &str, page: i64, p: &ImagePage) {
        write_json(&self.page_path(batch, key, page), p);
    }
    pub fn load_page(&self, batch: i64, key: &str, page: i64) -> Option<ImagePage> {
        read_json(&self.page_path(batch, key, page))
    }

    /// Offline fallback when a filtered or sorted page was never fetched: build it from the
    /// cached "all" pages. Returns None if we have no "all" pages for this batch.
    pub fn build_page_offline(&self, batch: i64, query: &ImageQuery, page: i64) -> Option<ImagePage> {
        let first = self.load_page(batch, "all", 1)?;
        let pages = ((first.total_count + PAGE_SIZE - 1) / PAGE_SIZE).max(1);
        let mut all: Vec<ImageListItem> = first.results;
        for p in 2..=pages {
            if let Some(pg) = self.load_page(batch, "all", p) {
                all.extend(pg.results);
            }
        }
        all.retain(|i| query.matches(i));
        let classes = self.load_batch(batch).map(|b| b.class_labels).unwrap_or_default();
        query.sort_items(&mut all, |id| classes.iter().find(|c| c.class_id == id).map(|c| c.name.clone()).unwrap_or_default());
        let total = all.len() as i64;
        let start = ((page - 1) * PAGE_SIZE).max(0) as usize;
        let results: Vec<_> = all.into_iter().skip(start).take(PAGE_SIZE as usize).collect();
        Some(ImagePage {
            results,
            total_count: total,
            page,
            page_size: PAGE_SIZE,
            has_next: (start as i64 + PAGE_SIZE) < total,
            has_previous: page > 1,
        })
    }

    // ----- image detail + bytes -----
    pub fn save_image_detail(&self, d: &ImageDetail) {
        write_json(&self.root.join("images").join(format!("{}.json", d.id)), d);
    }
    pub fn load_image_detail(&self, id: i64) -> Option<ImageDetail> {
        read_json(&self.root.join("images").join(format!("{id}.json")))
    }
    pub fn image_file(&self, id: i64) -> PathBuf {
        self.root.join("images").join(format!("{id}.img"))
    }
    pub fn has_image_file(&self, id: i64) -> bool {
        self.image_file(id).exists()
    }
    pub fn save_image_bytes(&self, id: i64, bytes: &[u8]) {
        let _ = write_atomic(&self.image_file(id), bytes);
    }

    /// Fully usable offline = we have both the detail JSON and the image file.
    pub fn is_cached(&self, id: i64) -> bool {
        self.has_image_file(id) && self.root.join("images").join(format!("{id}.json")).exists()
    }

    /// Delete cached server data and image files. Keeps outbox and failed log.
    pub fn clear_cache(&self) {
        for sub in ["images", "pages", "batches"] {
            let _ = fs::remove_dir_all(self.root.join(sub));
            let _ = fs::create_dir_all(self.root.join(sub));
        }
        let _ = fs::remove_file(self.root.join("my_work.json"));
    }

    /// Size of the image cache in bytes. Cheap enough to call when the work screen opens.
    pub fn cache_size(&self) -> u64 {
        fs::read_dir(self.root.join("images"))
            .map(|rd| rd.filter_map(|e| e.ok()?.metadata().ok()).map(|m| m.len()).sum())
            .unwrap_or(0)
    }

    pub fn outbox_path(&self) -> PathBuf {
        self.root.join("outbox.json")
    }
    pub fn failed_path(&self) -> PathBuf {
        self.root.join("failed.json")
    }
}

// ---------------------------------------------------------------------------
// Outbox: local changes waiting to reach the server
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum OutboxKind {
    Save { boxes: Vec<SaveBox>, status: String, time_spent: f64 },
    SetStatus { status: String },
    Rectify,
    /// Admin review. Saved like the rest, so review also works offline.
    Verify,
    Flag { reason: String },
    /// Admin: there is nothing to annotate in this image. It leaves the work lists.
    Skip,
    /// Admin: undo a skip.
    Unskip,
    /// Classification batches: the class of the image (class_id). None clears it.
    Classify { class_id: Option<i64>, time_spent: f64 },
}

impl OutboxKind {
    /// A reviewer's decision about an image. Only the latest unsent one per image is kept.
    pub fn is_review(&self) -> bool {
        matches!(self, OutboxKind::Verify | OutboxKind::Flag { .. } | OutboxKind::Skip | OutboxKind::Unskip)
    }

    pub fn describe(&self) -> String {
        match self {
            OutboxKind::Save { boxes, .. } => format!("Save {} boxes", boxes.len()),
            OutboxKind::SetStatus { status } => format!("Status {status}"),
            OutboxKind::Rectify => "Rectify".into(),
            OutboxKind::Verify => "Verify".into(),
            OutboxKind::Flag { reason } => format!("Flag: {reason}"),
            OutboxKind::Skip => "Skip".into(),
            OutboxKind::Unskip => "Unskip".into(),
            OutboxKind::Classify { class_id: Some(c), .. } => format!("Set class {c}"),
            OutboxKind::Classify { class_id: None, .. } => "Clear class".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OutboxItem {
    pub image_id: i64,
    pub batch_id: i64,
    pub kind: OutboxKind,
    pub created_at: u64,
    /// Bumped every time the item is merged with a newer change. The sync thread only
    /// removes an item if the rev did not change while it was being sent.
    pub rev: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FailedItem {
    pub item: OutboxItem,
    pub error: String,
    pub at: u64,
}

pub struct Outbox {
    pub items: Vec<OutboxItem>,
    pub failed: Vec<FailedItem>,
    path: PathBuf,
    failed_path: PathBuf,
    next_rev: u64,
}

pub type SharedOutbox = Arc<Mutex<Outbox>>;

impl Outbox {
    pub fn open(store: &Store) -> SharedOutbox {
        let path = store.outbox_path();
        let failed_path = store.failed_path();
        let items: Vec<OutboxItem> = read_json(&path).unwrap_or_default();
        let failed: Vec<FailedItem> = read_json(&failed_path).unwrap_or_default();
        let next_rev = items.iter().map(|i| i.rev).max().unwrap_or(0) + 1;
        Arc::new(Mutex::new(Self { items, failed, path, failed_path, next_rev }))
    }

    fn persist(&self) {
        write_json(&self.path, &self.items);
    }

    fn persist_failed(&self) {
        write_json(&self.failed_path, &self.failed);
    }

    fn bump(&mut self) -> u64 {
        self.next_rev += 1;
        self.next_rev
    }

    pub fn push_save(&mut self, image_id: i64, batch_id: i64, boxes: Vec<SaveBox>, status: String, time_spent: f64) {
        let rev = self.bump();
        // A queued "being_annotated" status for this image is pointless once a save exists.
        self.items.retain(|i| {
            !(i.image_id == image_id && matches!(&i.kind, OutboxKind::SetStatus { status } if status == "being_annotated"))
        });
        if let Some(existing) = self
            .items
            .iter_mut()
            .find(|i| i.image_id == image_id && matches!(i.kind, OutboxKind::Save { .. }))
        {
            let prev_time = match &existing.kind {
                OutboxKind::Save { time_spent, .. } => *time_spent,
                _ => 0.0,
            };
            existing.kind = OutboxKind::Save { boxes, status, time_spent: prev_time + time_spent };
            existing.rev = rev;
        } else {
            self.items.push(OutboxItem {
                image_id,
                batch_id,
                kind: OutboxKind::Save { boxes, status, time_spent },
                created_at: now_secs(),
                rev,
            });
        }
        self.persist();
    }

    /// Classification: the class of an image. A newer choice replaces an unsent one for the
    /// same image, and keeps its place in the queue (in front of a later review decision).
    pub fn push_classify(&mut self, image_id: i64, batch_id: i64, class_id: Option<i64>, time_spent: f64) {
        let rev = self.bump();
        self.items.retain(|i| {
            !(i.image_id == image_id && matches!(&i.kind, OutboxKind::SetStatus { status } if status == "being_annotated"))
        });
        if let Some(existing) =
            self.items.iter_mut().find(|i| i.image_id == image_id && matches!(i.kind, OutboxKind::Classify { .. }))
        {
            let prev_time = match &existing.kind {
                OutboxKind::Classify { time_spent, .. } => *time_spent,
                _ => 0.0,
            };
            existing.kind = OutboxKind::Classify { class_id, time_spent: prev_time + time_spent };
            existing.rev = rev;
        } else {
            self.items.push(OutboxItem {
                image_id,
                batch_id,
                kind: OutboxKind::Classify { class_id, time_spent },
                created_at: now_secs(),
                rev,
            });
        }
        self.persist();
    }

    /// Unsent class choice for an image: Some(None) means "cleared".
    pub fn pending_classify(&self, image_id: i64) -> Option<Option<i64>> {
        self.items.iter().find_map(|i| match &i.kind {
            OutboxKind::Classify { class_id, .. } if i.image_id == image_id => Some(*class_id),
            _ => None,
        })
    }

    pub fn push_status(&mut self, image_id: i64, batch_id: i64, status: &str) {
        if self
            .items
            .iter()
            .any(|i| i.image_id == image_id && matches!(i.kind, OutboxKind::Save { .. } | OutboxKind::Classify { .. }))
        {
            return;
        }
        if self.items.iter().any(|i| i.image_id == image_id && i.kind == OutboxKind::SetStatus { status: status.into() }) {
            return;
        }
        let rev = self.bump();
        self.items.push(OutboxItem {
            image_id,
            batch_id,
            kind: OutboxKind::SetStatus { status: status.into() },
            created_at: now_secs(),
            rev,
        });
        self.persist();
    }

    pub fn push_rectify(&mut self, image_id: i64, batch_id: i64) {
        if self.items.iter().any(|i| i.image_id == image_id && i.kind == OutboxKind::Rectify) {
            return;
        }
        let rev = self.bump();
        self.items.push(OutboxItem { image_id, batch_id, kind: OutboxKind::Rectify, created_at: now_secs(), rev });
        self.persist();
    }

    /// Verify, flag, skip or unskip. The latest review decision replaces an unsent one for
    /// the same image. Saves stay in front of it, so the server gets the fixed boxes before
    /// the verdict.
    pub fn push_review(&mut self, image_id: i64, batch_id: i64, kind: OutboxKind) {
        debug_assert!(kind.is_review());
        self.items.retain(|i| !(i.image_id == image_id && i.kind.is_review()));
        let rev = self.bump();
        self.items.push(OutboxItem { image_id, batch_id, kind, created_at: now_secs(), rev });
        self.persist();
    }

    /// Unsent review decision for an image.
    pub fn pending_review(&self, image_id: i64) -> Option<OutboxKind> {
        self.items
            .iter()
            .rev()
            .find(|i| i.image_id == image_id && i.kind.is_review())
            .map(|i| i.kind.clone())
    }

    pub fn front(&self) -> Option<OutboxItem> {
        self.items.first().cloned()
    }

    /// Remove the item after a successful send, unless it was updated meanwhile.
    pub fn complete(&mut self, image_id: i64, rev: u64) {
        let before = self.items.len();
        self.items.retain(|i| !(i.image_id == image_id && i.rev == rev));
        if self.items.len() != before {
            self.persist();
        }
    }

    /// Server rejected the item for good (403, 404, 400). Keep a record so work is never lost silently.
    pub fn fail(&mut self, image_id: i64, rev: u64, error: String) {
        if let Some(pos) = self.items.iter().position(|i| i.image_id == image_id && i.rev == rev) {
            let item = self.items.remove(pos);
            self.failed.push(FailedItem { item, error, at: now_secs() });
            self.persist();
            self.persist_failed();
        }
    }

    pub fn clear_failed(&mut self) {
        self.failed.clear();
        self.persist_failed();
    }

    /// Latest unsynced save for an image, if any. Local edits always win over server data.
    pub fn pending_save(&self, image_id: i64) -> Option<(Vec<SaveBox>, String)> {
        self.items.iter().find(|i| i.image_id == image_id).and_then(|i| match &i.kind {
            OutboxKind::Save { boxes, status, .. } => Some((boxes.clone(), status.clone())),
            _ => None,
        })
    }

    pub fn has_pending(&self, image_id: i64) -> bool {
        self.items.iter().any(|i| i.image_id == image_id)
    }

    pub fn pending_rectify(&self, image_id: i64) -> bool {
        self.items.iter().any(|i| i.image_id == image_id && i.kind == OutboxKind::Rectify)
    }

    pub fn pending_count_for_batch(&self, batch_id: i64) -> usize {
        self.items.iter().filter(|i| i.batch_id == batch_id).count()
    }
}
