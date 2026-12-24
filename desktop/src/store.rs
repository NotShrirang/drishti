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
//!       conflicts.json              (saves refused because someone else changed the boxes)
//!       downloads.json              (batches being saved on this PC, to go on after a restart)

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

    // ----- batches that are downloaded by themselves -----
    /// Batches the app is saving on this PC, so the download goes on after a restart.
    pub fn auto_downloads(&self) -> Vec<i64> {
        read_json(&self.root.join("downloads.json")).unwrap_or_default()
    }
    pub fn set_auto_download(&self, batch: i64, on: bool) {
        let mut list = self.auto_downloads();
        let had = list.contains(&batch);
        if on && !had {
            list.push(batch);
        } else if !on && had {
            list.retain(|b| *b != batch);
        } else {
            return;
        }
        write_json(&self.root.join("downloads.json"), &list);
    }

    /// Image ids of a batch, from the saved list pages. Empty if the list was never saved.
    pub fn batch_image_ids(&self, batch: i64) -> Vec<i64> {
        let Some(first) = self.load_page(batch, "all", 1) else { return vec![] };
        let pages = ((first.total_count + PAGE_SIZE - 1) / PAGE_SIZE).max(1);
        let mut ids: Vec<i64> = first.results.iter().map(|i| i.id).collect();
        for p in 2..=pages {
            if let Some(pg) = self.load_page(batch, "all", p) {
                ids.extend(pg.results.iter().map(|i| i.id));
            }
        }
        ids
    }

    /// Disk space a batch uses on this PC: (bytes, images saved).
    pub fn batch_disk_use(&self, batch: i64) -> (u64, usize) {
        let mut bytes = 0;
        let mut images = 0;
        for id in self.batch_image_ids(batch) {
            let img = fs::metadata(self.image_file(id)).map(|m| m.len()).ok();
            let json = fs::metadata(self.root.join("images").join(format!("{id}.json"))).map(|m| m.len()).unwrap_or(0);
            if let Some(n) = img {
                images += 1;
                bytes += n;
            }
            bytes += json;
        }
        if let Ok(rd) = fs::read_dir(self.root.join("pages")) {
            let prefix = format!("b{batch}_");
            for e in rd.flatten() {
                if e.file_name().to_string_lossy().starts_with(&prefix) {
                    bytes += e.metadata().map(|m| m.len()).unwrap_or(0);
                }
            }
        }
        (bytes, images)
    }

    /// Delete what is saved of a batch. Images in `keep` (changes not on the server yet) stay.
    pub fn remove_batch(&self, batch: i64, keep: &std::collections::HashSet<i64>) {
        for id in self.batch_image_ids(batch) {
            if keep.contains(&id) {
                continue;
            }
            let _ = fs::remove_file(self.image_file(id));
            let _ = fs::remove_file(self.root.join("images").join(format!("{id}.json")));
        }
        if let Ok(rd) = fs::read_dir(self.root.join("pages")) {
            let prefix = format!("b{batch}_");
            for e in rd.flatten() {
                if e.file_name().to_string_lossy().starts_with(&prefix) {
                    let _ = fs::remove_file(e.path());
                }
            }
        }
        self.set_auto_download(batch, false);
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
    /// `base_hash`: the fingerprint of the server's boxes these edits started from. None for
    /// saves made by older versions, and on an old server: then the server does not check.
    Save {
        boxes: Vec<SaveBox>,
        status: String,
        time_spent: f64,
        #[serde(default)]
        base_hash: Option<String>,
    },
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
    /// "I think the AI is wrong": a ticket about one box or one fix of the AI admin.
    Ticket { box_id: Option<i64>, fix_id: Option<i64>, reason: String },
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
            OutboxKind::Ticket { reason, .. } => format!("Ticket: {reason}"),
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
    /// The number the server knows this change by (X-Drishti-Seq). Given when the item is
    /// first sent, kept for retries, and cleared when the item changes. The server applies a
    /// number from this PC only once, and never after a higher one for the same image.
    #[serde(default)]
    pub seq: Option<u64>,
    /// The image version the user saw when making the change (X-Drishti-Base-Version). If
    /// someone else changed the image after that, the server refuses the change.
    #[serde(default)]
    pub base_version: Option<i64>,
}

/// This PC's id for the server, and the next sequence number. Kept in sync_device.json.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct SyncDevice {
    device: String,
    next_seq: u64,
}

/// A random id for this PC, without an extra crate: the standard library seeds every
/// RandomState with fresh random keys.
fn new_device_id() -> String {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    let part = || {
        let mut h = RandomState::new().build_hasher();
        h.write_u128(SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
        h.write_u32(std::process::id());
        h.finish()
    };
    format!("{:016x}{:016x}", part(), part())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FailedItem {
    pub item: OutboxItem,
    pub error: String,
    pub at: u64,
}

/// A save the server refused because someone else changed the boxes meanwhile. Both
/// versions are kept until the user picks one (Merge Conflict on the annotate screen).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConflictItem {
    /// The refused save. Always an `OutboxKind::Save`.
    pub mine: OutboxItem,
    /// The server's image when it refused the save.
    pub server: ImageDetail,
    pub at: u64,
}

impl ConflictItem {
    pub fn mine_boxes(&self) -> &[SaveBox] {
        match &self.mine.kind {
            OutboxKind::Save { boxes, .. } => boxes,
            _ => &[],
        }
    }
}

pub struct Outbox {
    pub items: Vec<OutboxItem>,
    pub failed: Vec<FailedItem>,
    pub conflicts: Vec<ConflictItem>,
    path: PathBuf,
    failed_path: PathBuf,
    conflicts_path: PathBuf,
    next_rev: u64,
    device: SyncDevice,
    device_path: PathBuf,
}

pub type SharedOutbox = Arc<Mutex<Outbox>>;

impl Outbox {
    pub fn open(store: &Store) -> SharedOutbox {
        let path = store.outbox_path();
        let failed_path = store.failed_path();
        let conflicts_path = store.root.join("conflicts.json");
        let items: Vec<OutboxItem> = read_json(&path).unwrap_or_default();
        let failed: Vec<FailedItem> = read_json(&failed_path).unwrap_or_default();
        let conflicts: Vec<ConflictItem> = read_json(&conflicts_path).unwrap_or_default();
        let next_rev = items.iter().chain(conflicts.iter().map(|c| &c.mine)).map(|i| i.rev).max().unwrap_or(0) + 1;
        let device_path = store.root.join("sync_device.json");
        let mut device: SyncDevice = read_json(&device_path)
            .filter(|d: &SyncDevice| !d.device.is_empty())
            .unwrap_or_else(|| SyncDevice { device: new_device_id(), next_seq: 1 });
        // Never hand out a number again that a queued item already has.
        let highest = items.iter().filter_map(|i| i.seq).max().unwrap_or(0);
        device.next_seq = device.next_seq.max(highest + 1);
        write_json(&device_path, &device);
        Arc::new(Mutex::new(Self { items, failed, conflicts, path, failed_path, conflicts_path, next_rev, device, device_path }))
    }

    /// The device id and sequence number to send the item with. A new number the first time,
    /// the same number for a retry. None if the item changed or left the queue meanwhile.
    pub fn seq_for(&mut self, image_id: i64, rev: u64) -> Option<(String, u64)> {
        let pos = self.items.iter().position(|i| i.image_id == image_id && i.rev == rev)?;
        if let Some(seq) = self.items[pos].seq {
            return Some((self.device.device.clone(), seq));
        }
        let seq = self.device.next_seq;
        self.device.next_seq += 1;
        // The counter is on disk before the number is used, so it never repeats.
        write_json(&self.device_path, &self.device);
        self.items[pos].seq = Some(seq);
        self.persist();
        Some((self.device.device.clone(), seq))
    }

    /// After the server refused a change as overtaken: drop the other waiting changes of the
    /// image that were made on the same old view (class, review, rectify). Saves stay: the
    /// server checks their boxes on its own and shows a merge if needed.
    pub fn drop_overtaken(&mut self, image_id: i64) {
        let before = self.items.len();
        self.items.retain(|i| !(i.image_id == image_id && i.base_version.is_some()));
        if self.items.len() != before {
            self.persist();
        }
    }

    /// Remember the image version the user saw, for the changes the server checks against it
    /// (class, review, rectify). A change that already has one keeps it: merged changes build
    /// on what the user saw first.
    pub fn note_base(&mut self, image_id: i64, version: i64) {
        let mut changed = false;
        for i in self.items.iter_mut().filter(|i| i.image_id == image_id && i.base_version.is_none()) {
            if matches!(i.kind, OutboxKind::Classify { .. } | OutboxKind::Rectify) || i.kind.is_review() {
                i.base_version = Some(version);
                changed = true;
            }
        }
        if changed {
            self.persist();
        }
    }

    fn persist(&self) {
        write_json(&self.path, &self.items);
    }

    fn persist_failed(&self) {
        write_json(&self.failed_path, &self.failed);
    }

    fn persist_conflicts(&self) {
        write_json(&self.conflicts_path, &self.conflicts);
    }

    fn bump(&mut self) -> u64 {
        self.next_rev += 1;
        self.next_rev
    }

    /// `base_hash`: the fingerprint of the server's boxes the edits started from. A save that
    /// is still waiting keeps the fingerprint it started with: the newer edits build on it.
    pub fn push_save(&mut self, image_id: i64, batch_id: i64, boxes: Vec<SaveBox>, status: String, time_spent: f64, base_hash: Option<String>) {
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
            let (prev_time, prev_hash) = match &mut existing.kind {
                OutboxKind::Save { time_spent, base_hash, .. } => (*time_spent, base_hash.take()),
                _ => (0.0, None),
            };
            existing.kind = OutboxKind::Save { boxes, status, time_spent: prev_time + time_spent, base_hash: prev_hash };
            existing.rev = rev;
            // A different change now: it gets a new number when it is sent.
            existing.seq = None;
        } else {
            self.items.push(OutboxItem {
                image_id,
                batch_id,
                kind: OutboxKind::Save { boxes, status, time_spent, base_hash },
                created_at: now_secs(),
                rev,
                seq: None,
                base_version: None,
            });
        }
        self.persist();
    }

    /// After a save reached the server: a newer save of the same image that is still waiting
    /// now builds on what the server has, so it gets the server's new fingerprint.
    pub fn rebase(&mut self, image_id: i64, hash: Option<&str>) {
        let Some(hash) = hash else { return };
        let mut changed = false;
        for i in self.items.iter_mut().filter(|i| i.image_id == image_id) {
            if let OutboxKind::Save { base_hash, .. } = &mut i.kind {
                if base_hash.as_deref() != Some(hash) {
                    *base_hash = Some(hash.to_string());
                    changed = true;
                }
            }
        }
        if changed {
            self.persist();
        }
    }

    /// The server refused a save because its boxes changed. The save leaves the queue and
    /// waits, with the server's version, until the user picks one. Returns false when the
    /// item changed while it was being sent: then the loop sends the newer one first.
    pub fn conflict(&mut self, image_id: i64, rev: u64, server: ImageDetail) -> bool {
        let Some(pos) = self.items.iter().position(|i| i.image_id == image_id && i.rev == rev) else { return false };
        let mine = self.items.remove(pos);
        self.conflicts.retain(|c| c.mine.image_id != image_id);
        self.conflicts.push(ConflictItem { mine, server, at: now_secs() });
        self.persist();
        self.persist_conflicts();
        true
    }

    pub fn conflict_for(&self, image_id: i64) -> Option<&ConflictItem> {
        self.conflicts.iter().find(|c| c.mine.image_id == image_id)
    }

    /// The user went on editing while the conflict came in. Their newest boxes are "mine".
    pub fn update_conflict_mine(&mut self, image_id: i64, new_boxes: Vec<SaveBox>) {
        if let Some(c) = self.conflicts.iter_mut().find(|c| c.mine.image_id == image_id) {
            if let OutboxKind::Save { boxes, .. } = &mut c.mine.kind {
                *boxes = new_boxes;
            }
            self.persist_conflicts();
        }
    }

    /// The user picked a version. Returns the conflict, so the caller can act on it.
    pub fn take_conflict(&mut self, image_id: i64) -> Option<ConflictItem> {
        let pos = self.conflicts.iter().position(|c| c.mine.image_id == image_id)?;
        let c = self.conflicts.remove(pos);
        self.persist_conflicts();
        Some(c)
    }

    /// Forget a waiting save of an image (the user took the server's boxes instead).
    pub fn drop_save(&mut self, image_id: i64) {
        let before = self.items.len();
        self.items.retain(|i| !(i.image_id == image_id && matches!(i.kind, OutboxKind::Save { .. })));
        if self.items.len() != before {
            self.persist();
        }
    }

    /// "I think the AI is wrong". The same ticket twice is kept once.
    pub fn push_ticket(&mut self, image_id: i64, batch_id: i64, box_id: Option<i64>, fix_id: Option<i64>, reason: String) {
        let kind = OutboxKind::Ticket { box_id, fix_id, reason };
        if self.items.iter().any(|i| i.image_id == image_id && i.kind == kind) {
            return;
        }
        let rev = self.bump();
        self.items.push(OutboxItem { image_id, batch_id, kind, created_at: now_secs(), rev, seq: None, base_version: None });
        self.persist();
    }

    /// Tickets of an image that are not sent yet: (box id, fix id, reason).
    pub fn pending_tickets(&self, image_id: i64) -> Vec<(Option<i64>, Option<i64>, String)> {
        self.items
            .iter()
            .filter(|i| i.image_id == image_id)
            .filter_map(|i| match &i.kind {
                OutboxKind::Ticket { box_id, fix_id, reason } => Some((*box_id, *fix_id, reason.clone())),
                _ => None,
            })
            .collect()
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
            // A different change now: it gets a new number when it is sent.
            existing.seq = None;
        } else {
            self.items.push(OutboxItem {
                image_id,
                batch_id,
                kind: OutboxKind::Classify { class_id, time_spent },
                created_at: now_secs(),
                rev,
                seq: None,
                base_version: None,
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
            seq: None,
            base_version: None,
        });
        self.persist();
    }

    pub fn push_rectify(&mut self, image_id: i64, batch_id: i64) {
        if self.items.iter().any(|i| i.image_id == image_id && i.kind == OutboxKind::Rectify) {
            return;
        }
        let rev = self.bump();
        self.items.push(OutboxItem {
            image_id,
            batch_id,
            kind: OutboxKind::Rectify,
            created_at: now_secs(),
            rev,
            seq: None,
            base_version: None,
        });
        self.persist();
    }

    /// Verify, flag, skip or unskip. The latest review decision replaces an unsent one for
    /// the same image. Saves stay in front of it, so the server gets the fixed boxes before
    /// the verdict.
    pub fn push_review(&mut self, image_id: i64, batch_id: i64, kind: OutboxKind) {
        debug_assert!(kind.is_review());
        self.items.retain(|i| !(i.image_id == image_id && i.kind.is_review()));
        let rev = self.bump();
        self.items.push(OutboxItem { image_id, batch_id, kind, created_at: now_secs(), rev, seq: None, base_version: None });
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
        self.items.iter().filter(|i| i.image_id == image_id).find_map(|i| match &i.kind {
            OutboxKind::Save { boxes, status, .. } => Some((boxes.clone(), status.clone())),
            _ => None,
        })
    }

    /// Images whose save waits for the user to solve a merge conflict.
    pub fn conflict_ids(&self) -> std::collections::HashSet<i64> {
        self.conflicts.iter().map(|c| c.mine.image_id).collect()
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

#[cfg(test)]
mod tests {
    use super::*;

    fn outbox(name: &str) -> Outbox {
        let dir = std::env::temp_dir().join(format!("drishti-test-{}-{name}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        Outbox {
            items: vec![],
            failed: vec![],
            conflicts: vec![],
            path: dir.join("outbox.json"),
            failed_path: dir.join("failed.json"),
            conflicts_path: dir.join("conflicts.json"),
            next_rev: 1,
            device: SyncDevice { device: "test-device".into(), next_seq: 1 },
            device_path: dir.join("sync_device.json"),
        }
    }

    fn seq_of(ob: &mut Outbox, image: i64) -> u64 {
        let item = ob.items.iter().find(|i| i.image_id == image).cloned().unwrap();
        ob.seq_for(item.image_id, item.rev).unwrap().1
    }

    #[test]
    fn a_retry_keeps_its_number_and_a_change_gets_a_new_one() {
        let mut ob = outbox("seq-retry");
        ob.push_classify(5, 1, Some(0), 1.0);
        let first = seq_of(&mut ob, 5);
        assert_eq!(seq_of(&mut ob, 5), first, "a retry sends the same number");
        ob.push_classify(5, 1, Some(1), 1.0);
        let second = seq_of(&mut ob, 5);
        assert!(second > first, "a changed item is a new change with a higher number");
    }

    #[test]
    fn numbers_follow_the_order_of_sending_not_of_queueing() {
        // The class choice is queued first, changed after the verify was queued, and keeps
        // its place. It is sent first, so it must get the lower number, or the server would
        // drop the verify as older.
        let mut ob = outbox("seq-order");
        ob.push_classify(5, 1, Some(0), 1.0);
        ob.push_review(5, 1, OutboxKind::Verify);
        ob.push_classify(5, 1, Some(1), 1.0);
        let front = ob.front().unwrap();
        assert!(matches!(front.kind, OutboxKind::Classify { .. }));
        let (_, a) = ob.seq_for(front.image_id, front.rev).unwrap();
        ob.complete(front.image_id, front.rev);
        let next = ob.front().unwrap();
        assert!(matches!(next.kind, OutboxKind::Verify));
        let (_, b) = ob.seq_for(next.image_id, next.rev).unwrap();
        assert!(b > a);
    }

    #[test]
    fn the_counter_survives_a_restart() {
        let mut ob = outbox("seq-restart");
        ob.push_status(9, 1, "being_annotated");
        let used = seq_of(&mut ob, 9);
        let saved: SyncDevice = read_json(&ob.device_path).unwrap();
        assert_eq!(saved.device, "test-device");
        assert!(saved.next_seq > used, "the next number is on disk before this one is used");
    }

    #[test]
    fn the_base_version_is_the_first_one_seen_and_overtaken_changes_go() {
        let mut ob = outbox("base");
        ob.push_classify(5, 1, Some(0), 1.0);
        ob.note_base(5, 3);
        ob.push_classify(5, 1, Some(1), 1.0);
        ob.note_base(5, 4);
        ob.push_review(5, 1, OutboxKind::Verify);
        ob.note_base(5, 4);
        ob.push_save(6, 1, bx(0.5), "annotated".into(), 1.0, None);
        ob.note_base(6, 2);
        let class = ob.items.iter().find(|i| matches!(i.kind, OutboxKind::Classify { .. })).unwrap();
        assert_eq!(class.base_version, Some(3), "a merged class choice keeps what the user saw first");
        let save = ob.items.iter().find(|i| i.image_id == 6).unwrap();
        assert_eq!(save.base_version, None, "saves are checked by their boxes, not by the version");
        ob.drop_overtaken(5);
        assert!(ob.items.iter().all(|i| i.image_id != 5));
        assert_eq!(ob.items.len(), 1);
    }

    fn bx(x: f32) -> Vec<SaveBox> {
        vec![SaveBox { class_label_id: 1, x_center: x, y_center: 0.5, width: 0.1, height: 0.1 }]
    }

    fn base(ob: &Outbox, image: i64) -> Option<String> {
        ob.items.iter().find_map(|i| match &i.kind {
            OutboxKind::Save { base_hash, .. } if i.image_id == image => base_hash.clone(),
            _ => None,
        })
    }

    #[test]
    fn a_newer_save_keeps_the_first_base_hash() {
        let mut ob = outbox("keep");
        ob.push_save(7, 1, bx(0.2), "annotated".into(), 1.0, Some("aaa".into()));
        ob.push_save(7, 1, bx(0.3), "annotated".into(), 2.0, Some("bbb".into()));
        assert_eq!(ob.items.len(), 1);
        assert_eq!(base(&ob, 7).as_deref(), Some("aaa"));
        // After the first one reached the server, the waiting one builds on the server's boxes.
        ob.rebase(7, Some("ccc"));
        assert_eq!(base(&ob, 7).as_deref(), Some("ccc"));
    }

    #[test]
    fn a_conflict_moves_the_save_out_of_the_queue() {
        let mut ob = outbox("conflict");
        ob.push_status(7, 1, "being_annotated");
        ob.push_rectify(7, 1);
        ob.push_save(7, 1, bx(0.2), "annotated".into(), 0.0, Some("aaa".into()));
        // pending_save finds the save even behind other changes of the same image.
        assert!(ob.pending_save(7).is_some());
        let rev = ob.items.iter().find(|i| matches!(i.kind, OutboxKind::Save { .. })).unwrap().rev;
        // A stale rev (the save changed while it was on its way) is not a conflict yet.
        assert!(!ob.conflict(7, rev + 100, ImageDetail::default()));
        assert!(ob.conflict(7, rev, ImageDetail { id: 7, boxes_hash: Some("zzz".into()), ..Default::default() }));
        assert!(ob.pending_save(7).is_none());
        assert_eq!(ob.conflict_ids().len(), 1);
        assert_eq!(ob.conflict_for(7).unwrap().mine_boxes(), bx(0.2).as_slice());
        ob.update_conflict_mine(7, bx(0.4));
        let c = ob.take_conflict(7).unwrap();
        assert_eq!(c.mine_boxes(), bx(0.4).as_slice());
        assert_eq!(c.server.boxes_hash.as_deref(), Some("zzz"));
        assert!(ob.conflicts.is_empty());
    }

    #[test]
    fn the_same_ticket_is_kept_once() {
        let mut ob = outbox("ticket");
        ob.push_ticket(3, 1, Some(10), None, "it is a car".into());
        ob.push_ticket(3, 1, Some(10), None, "it is a car".into());
        ob.push_ticket(3, 1, None, Some(4), "the fix is wrong".into());
        assert_eq!(ob.items.len(), 2);
        assert_eq!(ob.pending_tickets(3).len(), 2);
    }

    #[test]
    fn an_old_outbox_file_still_reads() {
        // Saved by an older version: no base_hash.
        let old = r#"[{"image_id":5,"batch_id":2,"kind":{"Save":{"boxes":[],"status":"annotated","time_spent":0.0}},"created_at":1,"rev":3}]"#;
        let items: Vec<OutboxItem> = serde_json::from_str(old).unwrap();
        assert!(matches!(&items[0].kind, OutboxKind::Save { base_hash: None, .. }));
    }
}
