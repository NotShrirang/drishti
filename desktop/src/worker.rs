//! Background threads. The UI thread never touches the network or decodes images.
//!
//! 1. Two job workers. They serve a high priority queue (things the user is waiting for)
//!    before a low priority queue (prefetch of the next/previous images).
//! 2. One sync thread that sends the offline outbox to the server, oldest first.
//! 3. One download thread, only while "Download for offline" is running.
//!
//! Results come back to the UI as `Msg` values over a channel.

use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Arc, Condvar, Mutex, RwLock};
use std::thread;
use std::time::{Duration, Instant};

use eframe::egui;

use crate::api::{Api, ApiError};
use crate::models::*;
use crate::store::*;

/// Largest texture side we upload. Bigger images are downscaled once while decoding.
/// 4096 is supported by every OpenGL 3 driver, including old Intel iGPUs.
const MAX_TEXTURE_SIDE: u32 = 4096;

/// Starts with this text when an image failed only because we are offline. The UI retries those.
pub const OFFLINE_MISS: &str = "This image is not saved on this PC and the server is not reachable.\nIt will load by itself when the network is back.\nTip: use \"Download for offline\" on My Work before working without network.";

pub enum Job {
    MyWork,
    /// All batches, for admins.
    Batches,
    Batch { batch_id: i64 },
    Page { batch_id: i64, query: ImageQuery, page: i64 },
    Image { image_id: i64, batch_id: i64, prefetch: bool },
    Review { batch_id: i64, call: ReviewCall },
}

/// Review screens. These need the server. Nothing here is cached on this PC.
#[derive(Clone, Debug)]
pub enum ReviewCall {
    /// Batch stats and the per-annotator QA table (admins).
    Stats,
    /// Flagged and rectified images. Annotators get only their own.
    Flagged,
    /// Boxes with QA issues. `status` None means all kinds. `suppressed` is "true", "false" or "all".
    Issues { status: Option<String>, suppressed: String },
    Suppress { annotation_id: i64, suppress: bool, note: String },
}

pub enum ReviewData {
    Stats(Box<BatchStats>, Result<Vec<AnnotatorQa>, String>),
    Flagged(Vec<ImageListItem>),
    Issues(Vec<QualityIssue>),
    Suppressed,
}

pub enum Msg {
    LoginOk(Session),
    LoginErr(String),
    MyWork { work: Result<MyWork, String>, from_cache: bool, offline_counts: HashMap<i64, usize> },
    Batches { result: Result<Vec<BatchSummary>, String>, from_cache: bool, offline_counts: HashMap<i64, usize> },
    Batch(BatchDetail),
    Review { batch_id: i64, call: ReviewCall, result: Result<ReviewData, String> },
    /// Progress of "Check quality" on a batch.
    Validate { batch_id: i64, done: usize, total: usize, issues: usize, finished: bool, error: Option<String> },
    Page { batch_id: i64, query: ImageQuery, page: i64, result: Result<ImagePage, String>, from_cache: bool, cached: Vec<bool> },
    Image { image_id: i64, detail: Option<ImageDetail>, pixels: Option<Arc<egui::ColorImage>>, error: Option<String>, prefetch: bool },
    Download { batch_id: i64, done: usize, total: usize, failed: usize, finished: bool, error: Option<String> },
    /// A queued prefetch was thrown away to keep the queue short.
    Dropped(i64),
    Synced { image_id: i64, detail: Option<ImageDetail> },
    SyncRejected { image_id: i64, error: String },
    Unauthorized,
}

struct Queues {
    hi: VecDeque<Job>,
    lo: VecDeque<Job>,
    /// Image ids a worker is loading right now. Kept under the same lock as the queues,
    /// so a job is never both "popped" and "not running" at the same time.
    running: HashSet<i64>,
    stop: bool,
}

fn image_id_of(j: &Job) -> Option<i64> {
    match j {
        Job::Image { image_id, .. } => Some(*image_id),
        _ => None,
    }
}

pub struct Shared {
    pub api: RwLock<Api>,
    pub store: Store,
    pub outbox: SharedOutbox,
    pub online: AtomicBool,
    /// Set when the server answered 401. Sync pauses until the user logs in again.
    pub auth_failed: AtomicBool,
    pub downloading: AtomicBool,
    pub cancel_download: AtomicBool,
    pub validating: AtomicBool,
    pub cancel_validate: AtomicBool,
    /// Unix time of the last successful contact with the server.
    pub last_contact: AtomicU64,
    tx: Sender<Msg>,
    ctx: egui::Context,
    queues: Mutex<Queues>,
    cv: Condvar,
    sync_cv: Condvar,
    sync_lock: Mutex<bool>,
}

impl Shared {
    pub fn send(&self, m: Msg) {
        let _ = self.tx.send(m);
        self.ctx.request_repaint();
    }

    fn api(&self) -> Api {
        self.api.read().unwrap().clone()
    }

    /// Update the online flag from the result of a request.
    fn note<T>(&self, r: &Result<T, ApiError>) {
        match r {
            Ok(_) => {
                self.online.store(true, Ordering::Relaxed);
                self.last_contact.store(now_secs(), Ordering::Relaxed);
            }
            Err(ApiError::Network(_)) => self.online.store(false, Ordering::Relaxed),
            Err(ApiError::Unauthorized(_)) => {
                self.online.store(true, Ordering::Relaxed);
                if !self.auth_failed.swap(true, Ordering::Relaxed) {
                    self.send(Msg::Unauthorized);
                }
            }
            Err(_) => {
                self.online.store(true, Ordering::Relaxed);
                self.last_contact.store(now_secs(), Ordering::Relaxed);
            }
        }
    }

    pub fn is_online(&self) -> bool {
        self.online.load(Ordering::Relaxed)
    }

    /// Wake the sync thread right away (after a local save).
    pub fn kick_sync(&self) {
        let mut g = self.sync_lock.lock().unwrap();
        *g = true;
        self.sync_cv.notify_one();
    }

    pub fn submit(&self, job: Job, high: bool) {
        let mut dropped = Vec::new();
        {
            let mut q = self.queues.lock().unwrap();
            let id = image_id_of(&job);
            if let Some(id) = id {
                // Already loading, or already queued at this or a higher priority: the result is coming.
                if q.running.contains(&id) || q.hi.iter().any(|j| image_id_of(j) == Some(id)) {
                    return;
                }
                if !high && q.lo.iter().any(|j| image_id_of(j) == Some(id)) {
                    return;
                }
            }
            if high {
                if id.is_some() {
                    // A user action makes old prefetches less useful. Drop them to keep the CPU free.
                    // A prefetch for this same image is simply promoted.
                    dropped.extend(q.lo.drain(..).filter_map(|j| image_id_of(&j)).filter(|d| Some(*d) != id));
                }
                q.hi.push_back(job);
            } else {
                // Do not let prefetches pile up when the user holds the D key.
                while q.lo.len() > 4 {
                    if let Some(d) = q.lo.pop_front().as_ref().and_then(image_id_of) {
                        dropped.push(d);
                    }
                }
                q.lo.push_back(job);
            }
            self.cv.notify_one();
        }
        // Tell the UI so it can request these images again later.
        for image_id in dropped {
            let _ = self.tx.send(Msg::Dropped(image_id));
        }
    }

    pub fn set_token(&self, token: String) {
        let base = self.api.read().unwrap().base().to_string();
        *self.api.write().unwrap() = Api::new(&base, Some(token));
        self.auth_failed.store(false, Ordering::Relaxed);
        self.kick_sync();
    }

    pub fn shutdown(&self) {
        self.queues.lock().unwrap().stop = true;
        self.cv.notify_all();
        self.cancel_download.store(true, Ordering::Relaxed);
        self.cancel_validate.store(true, Ordering::Relaxed);
        let mut g = self.sync_lock.lock().unwrap();
        *g = true;
        self.sync_cv.notify_one();
    }
}

/// Run a login in a one-off thread. The store does not exist yet because it depends on the user id.
pub fn spawn_login(server: String, username: String, password: String, tx: Sender<Msg>, ctx: egui::Context) {
    thread::spawn(move || {
        let api = Api::new(&server, None);
        let msg = match api.login(&username, &password) {
            Ok(r) => Msg::LoginOk(Session { server: api.base().to_string(), token: r.token, user: r.user }),
            Err(ApiError::Network(e)) => Msg::LoginErr(format!(
                "Cannot reach the server at {}.\nCheck the server address under Advanced, or your network.\n({e})",
                api.base()
            )),
            Err(ApiError::Http(400, m)) => Msg::LoginErr(if m.contains("Invalid") {
                "Wrong username or password.".into()
            } else {
                m
            }),
            Err(e) => Msg::LoginErr(e.to_string()),
        };
        let _ = tx.send(msg);
        ctx.request_repaint();
    });
}

pub fn start(session: &Session, tx: Sender<Msg>, ctx: egui::Context) -> Arc<Shared> {
    let store = Store::new(&session.server, session.user.id);
    let outbox = Outbox::open(&store);
    let shared = Arc::new(Shared {
        api: RwLock::new(Api::new(&session.server, Some(session.token.clone()))),
        store,
        outbox,
        // Assume online until a request says otherwise.
        online: AtomicBool::new(true),
        auth_failed: AtomicBool::new(false),
        downloading: AtomicBool::new(false),
        cancel_download: AtomicBool::new(false),
        validating: AtomicBool::new(false),
        cancel_validate: AtomicBool::new(false),
        last_contact: AtomicU64::new(0),
        tx,
        ctx,
        queues: Mutex::new(Queues { hi: VecDeque::new(), lo: VecDeque::new(), running: HashSet::new(), stop: false }),
        cv: Condvar::new(),
        sync_cv: Condvar::new(),
        sync_lock: Mutex::new(false),
    });

    // Two job workers are enough for a dual core PC: one can download while the other decodes.
    for i in 0..2 {
        let s = shared.clone();
        thread::Builder::new()
            .name(format!("drishti-worker-{i}"))
            .spawn(move || worker_loop(s))
            .expect("spawn worker");
    }
    let s = shared.clone();
    thread::Builder::new().name("drishti-sync".into()).spawn(move || sync_loop(s)).expect("spawn sync");
    shared
}

fn worker_loop(s: Arc<Shared>) {
    loop {
        let job = {
            let mut q = s.queues.lock().unwrap();
            loop {
                if q.stop {
                    return;
                }
                if let Some(j) = q.hi.pop_front().or_else(|| q.lo.pop_front()) {
                    if let Some(id) = image_id_of(&j) {
                        q.running.insert(id);
                    }
                    break j;
                }
                q = s.cv.wait(q).unwrap();
            }
        };
        let id = image_id_of(&job);
        run_job(&s, job);
        if let Some(id) = id {
            s.queues.lock().unwrap().running.remove(&id);
        }
    }
}

fn run_job(s: &Shared, job: Job) {
    match job {
        Job::MyWork => {
            let r = s.api().my_work();
            s.note(&r);
            let (work, from_cache) = match r {
                Ok(w) => {
                    s.store.save_my_work(&w);
                    (Ok(w), false)
                }
                Err(e) => match s.store.load_my_work() {
                    Some(w) => (Ok(w), true),
                    None => (Err(e.to_string()), false),
                },
            };
            let mut offline_counts = HashMap::new();
            if let Ok(w) = &work {
                for b in &w.batches {
                    offline_counts.insert(b.batch.id, count_cached(&s.store, b.batch.id));
                }
            }
            s.send(Msg::MyWork { work, from_cache, offline_counts });
        }
        Job::Batches => {
            let r = s.api().batches();
            s.note(&r);
            let (result, from_cache) = match r {
                Ok(b) => {
                    s.store.save_batches(&b);
                    (Ok(b), false)
                }
                Err(e) => match s.store.load_batches() {
                    Some(b) => (Ok(b), true),
                    None => (Err(e.to_string()), false),
                },
            };
            let mut offline_counts = HashMap::new();
            if let Ok(list) = &result {
                for b in list {
                    offline_counts.insert(b.id, count_cached(&s.store, b.id));
                }
            }
            s.send(Msg::Batches { result, from_cache, offline_counts });
        }
        Job::Review { batch_id, call } => {
            let api = s.api();
            let result = match &call {
                ReviewCall::Stats => {
                    let r = api.batch_stats(batch_id);
                    s.note(&r);
                    r.map(|st| {
                        let qa = api.annotator_qa_stats(batch_id).map_err(|e| e.to_string());
                        ReviewData::Stats(Box::new(st), qa)
                    })
                }
                ReviewCall::Flagged => {
                    let r = api.flagged_images(batch_id);
                    s.note(&r);
                    r.map(ReviewData::Flagged)
                }
                ReviewCall::Issues { status, suppressed } => {
                    let r = api.quality_issues(batch_id, status.as_deref(), suppressed);
                    s.note(&r);
                    r.map(ReviewData::Issues)
                }
                ReviewCall::Suppress { annotation_id, suppress, note } => {
                    let r = api.suppress_issue(*annotation_id, *suppress, note);
                    s.note(&r);
                    r.map(|_| ReviewData::Suppressed)
                }
            };
            s.send(Msg::Review { batch_id, call, result: result.map_err(|e| e.to_string()) });
        }
        Job::Batch { batch_id } => {
            let r = s.api().batch_detail(batch_id);
            s.note(&r);
            match r {
                Ok(b) => {
                    s.store.save_batch(&b);
                    s.send(Msg::Batch(b));
                }
                Err(_) => {
                    if let Some(b) = s.store.load_batch(batch_id) {
                        s.send(Msg::Batch(b));
                    }
                }
            }
        }
        Job::Page { batch_id, query, page } => {
            let r = s.api().batch_images(batch_id, page, PAGE_SIZE, &query);
            s.note(&r);
            let key = query.cache_key();
            let (result, from_cache) = match r {
                Ok(p) => {
                    s.store.save_page(batch_id, &key, page, &p);
                    (Ok(p), false)
                }
                Err(e) => {
                    let cached = s
                        .store
                        .load_page(batch_id, &key, page)
                        .or_else(|| s.store.build_page_offline(batch_id, &query, page));
                    match cached {
                        Some(p) => (Ok(p), true),
                        None => (Err(e.to_string()), false),
                    }
                }
            };
            let cached = match &result {
                Ok(p) => p.results.iter().map(|i| s.store.is_cached(i.id)).collect(),
                Err(_) => vec![],
            };
            s.send(Msg::Page { batch_id, query, page, result, from_cache, cached });
        }
        Job::Image { image_id, batch_id, prefetch } => {
            let (detail, pixels, error) = load_image(s, image_id, batch_id);
            s.send(Msg::Image { image_id, detail, pixels, error, prefetch });
        }
    }
}

fn count_cached(store: &Store, batch_id: i64) -> usize {
    let Some(first) = store.load_page(batch_id, "all", 1) else { return 0 };
    let pages = ((first.total_count + PAGE_SIZE - 1) / PAGE_SIZE).max(1);
    let mut n = first.results.iter().filter(|i| store.is_cached(i.id)).count();
    for p in 2..=pages {
        if let Some(pg) = store.load_page(batch_id, "all", p) {
            n += pg.results.iter().filter(|i| store.is_cached(i.id)).count();
        }
    }
    n
}

/// Get detail (fresh from server if possible, else cache), apply unsynced local edits,
/// then get the image file (cache first) and decode it.
fn load_image(s: &Shared, image_id: i64, batch_id: i64) -> (Option<ImageDetail>, Option<Arc<egui::ColorImage>>, Option<String>) {
    let api = s.api();
    let mut presigned = None;
    let mut detail = {
        let r = if s.is_online() || !s.store.is_cached(image_id) { Some(api.image_detail(image_id)) } else { None };
        if let Some(r) = &r {
            s.note(r);
        }
        match r {
            Some(Ok(d)) => {
                presigned = d.image_url.clone();
                s.store.save_image_detail(&d);
                Some(d)
            }
            Some(Err(e)) => match s.store.load_image_detail(image_id) {
                Some(d) => Some(d),
                None if e.is_network() => {
                    return (None, None, Some(format!("{OFFLINE_MISS}\n\n({e})")));
                }
                None => return (None, None, Some(e.to_string())),
            },
            None => s.store.load_image_detail(image_id),
        }
    };

    if let Some(d) = detail.as_mut() {
        if d.batch == 0 {
            d.batch = batch_id;
        }
        apply_local_edits(s, d);
    }

    let bytes = match std::fs::read(s.store.image_file(image_id)) {
        Ok(b) => b,
        Err(_) => {
            let r = api.image_bytes(image_id, presigned.as_deref());
            s.note(&r);
            match r {
                Ok(b) => {
                    s.store.save_image_bytes(image_id, &b);
                    b
                }
                Err(e) if e.is_network() => return (detail, None, Some(format!("{OFFLINE_MISS}\n\n({e})"))),
                Err(e) => return (detail, None, Some(format!("Image file not available: {e}"))),
            }
        }
    };

    match decode(&bytes) {
        Ok(img) => (detail, Some(Arc::new(img)), None),
        Err(e) => {
            // A broken cache file should not block the image forever.
            let _ = std::fs::remove_file(s.store.image_file(image_id));
            (detail, None, Some(format!("Cannot decode image: {e}")))
        }
    }
}

/// Unsynced saves and rectify actions in the outbox are newer than anything the server has.
fn apply_local_edits(s: &Shared, d: &mut ImageDetail) {
    let ob = s.outbox.lock().unwrap();
    if let Some((boxes, status)) = ob.pending_save(d.id) {
        let labels: HashMap<i64, &ClassLabel> = d.class_labels.iter().map(|c| (c.id, c)).collect();
        d.annotations = boxes
            .iter()
            .map(|b| {
                let c = labels.get(&b.class_label_id);
                Annotation {
                    id: None,
                    class_label: b.class_label_id,
                    class_id: c.map(|c| c.class_id).unwrap_or(0),
                    class_name: c.map(|c| c.name.clone()).unwrap_or_else(|| "?".into()),
                    class_color: c.map(|c| c.color.clone()).unwrap_or_default(),
                    x_center: b.x_center,
                    y_center: b.y_center,
                    width: b.width,
                    height: b.height,
                    quality_status: String::new(),
                    quality_issue_suppressed: false,
                }
            })
            .collect();
        if d.status != "verified" {
            d.status = status;
        }
    }
    if ob.pending_rectify(d.id) {
        d.verification_status = "rectified".into();
    }
    apply_review(d, ob.pending_review(d.id).as_ref());
}

/// What the server does on verify / flag, done locally so the UI shows it before sync.
pub fn apply_review(d: &mut ImageDetail, kind: Option<&OutboxKind>) {
    match kind {
        Some(OutboxKind::Verify) => {
            d.verification_status = "verified".into();
            d.status = "verified".into();
            d.flag_reason = None;
            d.flagged_by_name = None;
        }
        Some(OutboxKind::Flag { reason }) => {
            d.verification_status = "flagged".into();
            d.flag_reason = Some(reason.clone());
        }
        _ => {}
    }
}

fn decode(bytes: &[u8]) -> Result<egui::ColorImage, String> {
    let img = image::load_from_memory(bytes).map_err(|e| e.to_string())?;
    let img = if img.width() > MAX_TEXTURE_SIDE || img.height() > MAX_TEXTURE_SIDE {
        img.resize(MAX_TEXTURE_SIDE, MAX_TEXTURE_SIDE, image::imageops::FilterType::Triangle)
    } else {
        img
    };
    let rgba = img.to_rgba8();
    let size = [rgba.width() as usize, rgba.height() as usize];
    Ok(egui::ColorImage::from_rgba_unmultiplied(size, rgba.as_raw()))
}

// ---------------------------------------------------------------------------
// Offline download
// ---------------------------------------------------------------------------

pub fn start_download(s: &Arc<Shared>, batch_id: i64) {
    if s.downloading.swap(true, Ordering::SeqCst) {
        return;
    }
    s.cancel_download.store(false, Ordering::SeqCst);
    let s = s.clone();
    thread::Builder::new()
        .name("drishti-download".into())
        .spawn(move || {
            let r = download_batch(&s, batch_id);
            s.downloading.store(false, Ordering::SeqCst);
            if let Err(e) = r {
                s.send(Msg::Download { batch_id, done: 0, total: 0, failed: 0, finished: true, error: Some(e) });
            }
        })
        .expect("spawn download");
}

fn download_batch(s: &Shared, batch_id: i64) -> Result<(), String> {
    let api = s.api();
    let b = api.batch_detail(batch_id);
    s.note(&b);
    s.store.save_batch(&b.map_err(|e| e.to_string())?);

    // 1. All list pages, so the list works offline.
    let mut ids = Vec::new();
    let mut page = 1;
    loop {
        if s.cancel_download.load(Ordering::Relaxed) {
            return Err("Download cancelled".into());
        }
        let r = api.batch_images(batch_id, page, PAGE_SIZE, &ImageQuery::default());
        s.note(&r);
        let p = r.map_err(|e| e.to_string())?;
        s.store.save_page(batch_id, "all", page, &p);
        ids.extend(p.results.iter().map(|i| i.id));
        if !p.has_next {
            break;
        }
        page += 1;
    }

    // 2. Detail + image file for every image we do not have yet.
    let total = ids.len();
    let mut done = 0;
    let mut failed = 0;
    let mut last_msg = Instant::now();
    for id in ids {
        if s.cancel_download.load(Ordering::Relaxed) {
            s.send(Msg::Download { batch_id, done, total, failed, finished: true, error: Some("Download cancelled".into()) });
            return Ok(());
        }
        if !s.store.is_cached(id) {
            let ok = (|| -> Result<(), ApiError> {
                let d = api.image_detail(id)?;
                s.store.save_image_detail(&d);
                if !s.store.has_image_file(id) {
                    let bytes = api.image_bytes(id, d.image_url.as_deref())?;
                    s.store.save_image_bytes(id, &bytes);
                }
                Ok(())
            })();
            s.note(&ok);
            if let Err(e) = ok {
                failed += 1;
                if e.is_network() {
                    s.send(Msg::Download { batch_id, done, total, failed, finished: true, error: Some(e.to_string()) });
                    return Ok(());
                }
            }
        }
        done += 1;
        if last_msg.elapsed() > Duration::from_millis(300) {
            last_msg = Instant::now();
            s.send(Msg::Download { batch_id, done, total, failed, finished: false, error: None });
        }
    }
    s.send(Msg::Download { batch_id, done, total, failed, finished: true, error: None });
    Ok(())
}

// ---------------------------------------------------------------------------
// Quality check (admins): run the webapp's blur / pixelation / size checks
// ---------------------------------------------------------------------------

pub fn start_validate(s: &Arc<Shared>, batch_id: i64) {
    if s.validating.swap(true, Ordering::SeqCst) {
        return;
    }
    s.cancel_validate.store(false, Ordering::SeqCst);
    let s = s.clone();
    thread::Builder::new()
        .name("drishti-validate".into())
        .spawn(move || {
            validate_batch(&s, batch_id);
            s.validating.store(false, Ordering::SeqCst);
        })
        .expect("spawn validate");
}

fn validate_batch(s: &Shared, batch_id: i64) {
    let api = s.api();
    let r = api.all_image_ids(batch_id);
    s.note(&r);
    let ids = match r {
        Ok(ids) => ids,
        Err(e) => {
            s.send(Msg::Validate { batch_id, done: 0, total: 0, issues: 0, finished: true, error: Some(e.to_string()) });
            return;
        }
    };
    let total = ids.len();
    let (mut done, mut issues, mut errors) = (0, 0, 0);
    let mut last_msg = Instant::now();
    for id in ids {
        if s.cancel_validate.load(Ordering::Relaxed) {
            s.send(Msg::Validate { batch_id, done, total, issues, finished: true, error: Some("Stopped".into()) });
            return;
        }
        // One image at a time, like the webapp. The server decodes each image, so this is slow.
        let r = api.validate_image(batch_id, id);
        s.note(&r);
        match r {
            Ok(v) => {
                if let Some(f) = v.get("issues_found") {
                    for k in ["blurry", "pixelated", "small_object"] {
                        issues += f.get(k).and_then(|x| x.as_u64()).unwrap_or(0) as usize;
                    }
                }
            }
            Err(e) if e.is_network() => {
                s.send(Msg::Validate { batch_id, done, total, issues, finished: true, error: Some(e.to_string()) });
                return;
            }
            // A missing image file only skips that image.
            Err(_) => errors += 1,
        }
        done += 1;
        if last_msg.elapsed() > Duration::from_millis(300) {
            last_msg = Instant::now();
            s.send(Msg::Validate { batch_id, done, total, issues, finished: false, error: None });
        }
    }
    let error = (errors > 0).then(|| format!("{errors} image(s) could not be checked"));
    s.send(Msg::Validate { batch_id, done, total, issues, finished: true, error });
}

// ---------------------------------------------------------------------------
// Sync thread
// ---------------------------------------------------------------------------

const MAX_BACKOFF: Duration = Duration::from_secs(30);

fn sync_loop(s: Arc<Shared>) {
    let mut backoff = Duration::from_secs(3);
    loop {
        if s.queues.lock().unwrap().stop {
            return;
        }

        let item = if s.auth_failed.load(Ordering::Relaxed) { None } else { s.outbox.lock().unwrap().front() };

        let wait = match item {
            Some(item) => {
                let api = s.api();
                let r = match &item.kind {
                    OutboxKind::Save { boxes, status, time_spent } => {
                        api.save_annotations(item.image_id, boxes, status, *time_spent).map(Some)
                    }
                    OutboxKind::SetStatus { status } => api.update_status(item.image_id, status).map(Some),
                    OutboxKind::Rectify => api.rectify(item.image_id).map(Some),
                    OutboxKind::Verify => api.verify(item.image_id).map(Some),
                    OutboxKind::Flag { reason } => api.flag(item.image_id, reason).map(Some),
                };
                s.note(&r);
                match r {
                    Ok(detail) => {
                        backoff = Duration::from_secs(3);
                        s.outbox.lock().unwrap().complete(item.image_id, item.rev);
                        if let Some(d) = &detail {
                            // Keep the cache in step with the server, but only if no newer edit is waiting.
                            if !s.outbox.lock().unwrap().has_pending(item.image_id) {
                                s.store.save_image_detail(d);
                            }
                        }
                        s.send(Msg::Synced { image_id: item.image_id, detail });
                        Duration::ZERO
                    }
                    Err(ApiError::Network(_)) => {
                        let w = backoff;
                        backoff = (backoff * 2).min(MAX_BACKOFF);
                        w
                    }
                    Err(ApiError::Unauthorized(_)) => Duration::from_secs(30),
                    Err(ApiError::Http(code, msg)) if (400..500).contains(&code) => {
                        // 400: invalid data, 403: image reassigned, 404: image deleted.
                        // Retrying will never work. Park it in failed.json and tell the user.
                        let err = format!("{code}: {msg}");
                        s.outbox.lock().unwrap().fail(item.image_id, item.rev, err.clone());
                        s.send(Msg::SyncRejected { image_id: item.image_id, error: err });
                        Duration::ZERO
                    }
                    Err(_) => {
                        // 5xx or parse error: server side trouble, retry later.
                        let w = backoff;
                        backoff = (backoff * 2).min(MAX_BACKOFF);
                        w
                    }
                }
            }
            None => {
                // Nothing to send. If we think we are offline, check every 15 s so the
                // status light and list refresh come back on their own.
                if !s.is_online() && !s.auth_failed.load(Ordering::Relaxed) {
                    let r = s.api().me();
                    s.note(&r);
                    if r.is_ok() {
                        backoff = Duration::from_secs(3);
                        s.ctx.request_repaint();
                        continue;
                    }
                    Duration::from_secs(15)
                } else {
                    Duration::from_secs(60)
                }
            }
        };

        if !wait.is_zero() {
            let g = s.sync_lock.lock().unwrap();
            let (mut g, _) = s.sync_cv.wait_timeout_while(g, wait, |kicked| !*kicked).unwrap();
            *g = false;
        }
    }
}
