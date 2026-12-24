//! Background threads. The UI thread never touches the network or decodes images.
//!
//! 1. Two job workers. They serve a high priority queue (things the user is waiting for)
//!    before a low priority queue (prefetch of the next/previous images).
//! 2. One sync thread that sends the offline outbox to the server, oldest first. It also
//!    asks for new notifications once a minute.
//! 3. One download thread, only while a batch is being saved on this PC: by "Download for
//!    offline", or by itself once an annotator opens an image of the batch. It runs at low
//!    priority, one file at a time, and waits while the user waits for an image.
//!
//! Results come back to the UI as `Msg` values over a channel.

use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU32, AtomicU64, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Arc, Condvar, Mutex, RwLock};
use std::thread;
use std::time::{Duration, Instant};

use eframe::egui;

use crate::api::{Api, ApiError, NetKind};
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
    /// `around`: ask for the page that holds this image. `page` is then only the fallback.
    Page { batch_id: i64, query: ImageQuery, page: i64, around: Option<i64> },
    Image { image_id: i64, batch_id: i64, prefetch: bool },
    Review { batch_id: i64, call: ReviewCall },
    /// How much disk each of these batches uses on this PC (for Settings).
    DiskUse { batches: Vec<i64> },
    /// Delete the PC copy of a batch, then measure `batches` again.
    RemoveBatch { batch_id: i64, batches: Vec<i64> },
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
    Page { batch_id: i64, query: ImageQuery, page: i64, around: Option<i64>, result: Result<ImagePage, String>, from_cache: bool, cached: Vec<bool> },
    Image { image_id: i64, detail: Option<ImageDetail>, pixels: Option<Arc<egui::ColorImage>>, error: Option<String>, prefetch: bool },
    /// `auto`: the app started it by itself. Then it ends without a message to the user.
    Download { batch_id: i64, done: usize, total: usize, failed: usize, finished: bool, error: Option<String>, auto: bool },
    /// The server refused a save of this image: someone else changed its boxes.
    Conflict { image_id: i64 },
    /// A ticket against the AI admin reached the server.
    TicketSent { image_id: i64, ticket: AiTicket },
    /// New notifications. Sent only when they changed.
    Notifications(NotificationList),
    /// Disk use per batch: (batch, bytes, images saved), and the size of the whole cache.
    DiskUse(Vec<(i64, u64, usize)>, u64),
    /// A queued prefetch was thrown away to keep the queue short.
    Dropped(i64),
    Synced { image_id: i64, detail: Option<ImageDetail> },
    SyncRejected { image_id: i64, error: String },
    /// Someone else changed the image before this PC's change arrived. The change was not
    /// applied. `message` says who and what.
    Overtaken { image_id: i64, message: String },
    Unauthorized,
    /// The server's answer about planned downtime. None means nothing is planned (any more).
    Downtime(Option<DowntimeInfo>),
    /// Progress of saving images for offline work before a planned downtime.
    Prepare { done: usize, total: usize, finished: bool },
}

/// A planned stop of the server, as the server described it at `seen`.
#[derive(Clone, Debug)]
pub struct DowntimeInfo {
    pub id: i64,
    pub seen: Instant,
    /// Seconds from `seen` until the stop starts. Negative if it had already started.
    pub starts_in: f64,
    /// Seconds from `seen` until the server should be back.
    pub ends_in: f64,
    pub expected_minutes: i64,
    pub notes: String,
}

impl DowntimeInfo {
    /// Seconds until the stop starts, counted from now. Zero or less once it has started.
    pub fn until_start(&self) -> f64 {
        self.starts_in - self.seen.elapsed().as_secs_f64()
    }

    /// Seconds until the server should be back, counted from now.
    pub fn until_end(&self) -> f64 {
        self.ends_in - self.seen.elapsed().as_secs_f64()
    }
}

struct Queues {
    hi: VecDeque<Job>,
    lo: VecDeque<Job>,
    /// Image ids a worker is loading right now. Kept under the same lock as the queues,
    /// so a job is never both "popped" and "not running" at the same time.
    running: HashSet<i64>,
    /// Images the user waits for that a worker is loading now. The download waits meanwhile.
    running_hi: usize,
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
    /// Changed only under the `dl_queue` lock.
    pub downloading: AtomicBool,
    /// The user pressed "Cancel download", or the app closes.
    pub cancel_download: AtomicBool,
    /// The batch being downloaded now, and whether the app started it by itself.
    pub dl_batch: AtomicI64,
    pub dl_auto: AtomicBool,
    /// Stop the running download for another batch. The stopped one goes on later.
    dl_switch: AtomicBool,
    /// Batches to download next: (batch, started by the app itself).
    dl_queue: Mutex<VecDeque<(i64, bool)>>,
    /// Batches downloaded in this session. The app does not start them again by itself.
    dl_done: Mutex<HashSet<i64>>,
    /// The server has no notifications (an old server). Stop asking.
    pub notif_off: AtomicBool,
    /// Ask for notifications now (the user opened the list).
    notif_now: AtomicBool,
    /// Notifications to mark as read on the server. Empty list = all of them.
    mark_read: Mutex<Option<Vec<i64>>>,
    /// The server has no AI admin overlay (an old server). Stop asking.
    ai_off: AtomicBool,
    pub validating: AtomicBool,
    pub cancel_validate: AtomicBool,
    /// Unix time of the last successful contact with the server.
    pub last_contact: AtomicU64,
    /// Requests in a row that did not reach the server.
    fails: AtomicU32,
    /// Why the last request did not reach the server. Shown in the red ribbon.
    down_kind: Mutex<NetKind>,
    /// Unix time of the next check for the server while offline. 0 when none is planned.
    next_probe: AtomicU64,
    /// Set by retry_now(): check for the server right away.
    probe_now: AtomicBool,
    /// The batch the user opened last, 0 if none. Its images are saved first before a downtime.
    pub focus_batch: AtomicI64,
    is_admin: bool,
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
    /// Every request reports its result here. This decides between online and offline mode.
    fn note<T>(&self, r: &Result<T, ApiError>) {
        match r {
            Ok(_) => self.mark_up(),
            Err(e) if e.is_down() => {
                *self.down_kind.lock().unwrap() = match e {
                    ApiError::Network(n) => n.kind,
                    // A gateway error: the proxy is there, the server behind it is not.
                    _ => NetKind::Refused,
                };
                self.mark_down()
            }
            Err(ApiError::Unauthorized(_)) => {
                self.mark_up();
                if !self.auth_failed.swap(true, Ordering::Relaxed) {
                    self.send(Msg::Unauthorized);
                }
            }
            // Any other answer still means the server is there.
            Err(_) => self.mark_up(),
        }
    }

    /// The server answered.
    fn mark_up(&self) {
        self.fails.store(0, Ordering::Relaxed);
        self.last_contact.store(now_secs(), Ordering::Relaxed);
        if !self.online.swap(true, Ordering::Relaxed) {
            self.next_probe.store(0, Ordering::Relaxed);
            // Wake the sync thread: it sends what is waiting.
            self.kick_sync();
            self.ctx.request_repaint();
        }
    }

    /// A request did not reach the server. One miss can be a hiccup, so the app goes into
    /// offline mode only after OFFLINE_AFTER misses in a row. From then on the sync thread
    /// checks for the server with growing waits (see sync_loop).
    fn mark_down(&self) {
        let n = self.fails.fetch_add(1, Ordering::Relaxed) + 1;
        if n >= OFFLINE_AFTER && self.online.swap(false, Ordering::Relaxed) {
            self.kick_sync();
            self.ctx.request_repaint();
        }
    }

    /// Check for the server now and do not wait for the next planned check. For "Refresh".
    pub fn retry_now(&self) {
        self.probe_now.store(true, Ordering::Relaxed);
        self.kick_sync();
    }

    /// Seconds until the next check for the server while offline. None when online, or
    /// while a check is running.
    pub fn next_check_in(&self) -> Option<u64> {
        match self.next_probe.load(Ordering::Relaxed) {
            0 => None,
            t => Some(t.saturating_sub(now_secs())),
        }
    }

    pub fn is_online(&self) -> bool {
        self.online.load(Ordering::Relaxed)
    }

    /// Why the server can not be reached right now. Only means something while offline.
    pub fn down_kind(&self) -> NetKind {
        *self.down_kind.lock().unwrap()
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

    /// The user waits for an image right now. Background downloads pause meanwhile.
    fn user_waiting(&self) -> bool {
        let q = self.queues.lock().unwrap();
        q.running_hi > 0 || q.hi.iter().any(|j| matches!(j, Job::Image { .. }))
    }

    /// The user cancelled the download. The app does not start it again by itself.
    pub fn stop_download(&self) {
        let b = self.dl_batch.load(Ordering::SeqCst);
        if b != 0 {
            self.dl_done.lock().unwrap().insert(b);
            self.store.set_auto_download(b, false);
        }
        self.cancel_download.store(true, Ordering::SeqCst);
    }

    /// The user removed the PC copy of a batch in Settings. Stop saving it.
    pub fn forget_download(&self, batch: i64) {
        self.dl_done.lock().unwrap().insert(batch);
        self.store.set_auto_download(batch, false);
        self.dl_queue.lock().unwrap().retain(|(b, _)| *b != batch);
        if self.dl_batch.load(Ordering::SeqCst) == batch {
            self.dl_switch.store(true, Ordering::SeqCst);
        }
    }

    /// Ask for notifications now, not at the next minute.
    pub fn refresh_notifications(&self) {
        self.notif_now.store(true, Ordering::Relaxed);
        self.kick_sync();
    }

    /// Mark notifications as read. An empty list marks all of them. Sent by the sync thread.
    pub fn mark_read(&self, ids: Vec<i64>) {
        {
            let mut m = self.mark_read.lock().unwrap();
            match (m.as_mut(), ids.is_empty()) {
                (Some(cur), false) if !cur.is_empty() => cur.extend(ids),
                (Some(_), false) => {}
                _ => *m = Some(ids),
            }
        }
        self.kick_sync();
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
                "Cannot reach the server at {}.\n{}.\n{}\nIf the internet works, check the server address under Advanced.\n(Details: {})",
                api.base(),
                e.kind.title(),
                e.kind.hint(),
                e.detail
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
        dl_batch: AtomicI64::new(0),
        dl_auto: AtomicBool::new(false),
        dl_switch: AtomicBool::new(false),
        dl_queue: Mutex::new(VecDeque::new()),
        dl_done: Mutex::new(HashSet::new()),
        notif_off: AtomicBool::new(false),
        notif_now: AtomicBool::new(false),
        mark_read: Mutex::new(None),
        ai_off: AtomicBool::new(false),
        validating: AtomicBool::new(false),
        cancel_validate: AtomicBool::new(false),
        last_contact: AtomicU64::new(0),
        fails: AtomicU32::new(0),
        down_kind: Mutex::new(NetKind::Other),
        next_probe: AtomicU64::new(0),
        probe_now: AtomicBool::new(false),
        focus_batch: AtomicI64::new(0),
        is_admin: session.user.is_admin(),
        tx,
        ctx,
        queues: Mutex::new(Queues { hi: VecDeque::new(), lo: VecDeque::new(), running: HashSet::new(), running_hi: 0, stop: false }),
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
    let s = shared.clone();
    thread::Builder::new().name("drishti-downtime".into()).spawn(move || downtime_loop(s)).expect("spawn downtime");
    // Batches whose download was running when the app closed go on where they stopped.
    if !shared.is_admin {
        for b in shared.store.auto_downloads() {
            start_download(&shared, b, true);
        }
    }
    shared
}

// ---------------------------------------------------------------------------
// Planned downtime: ask the server once a minute, and get ready to work offline
// ---------------------------------------------------------------------------

/// How often we ask the server about planned downtime. A stop is announced at least a few
/// minutes ahead, so one minute leaves enough time to save images.
const DOWNTIME_POLL: Duration = Duration::from_secs(60);
/// The same, from the last minute before a stop until it is over.
const DOWNTIME_POLL_RUNNING: Duration = Duration::from_secs(15);
/// The most images we save ahead of one downtime. An annotator does not get through more
/// than this while the server is away, and it keeps the load on the server small when every
/// PC does this at the same moment.
const PREPARE_LIMIT: usize = 400;

impl Shared {
    fn stopped(&self) -> bool {
        self.queues.lock().unwrap().stop
    }

    /// Sleep, but wake up early when the app logs out or closes. Returns false in that case.
    fn sleep_unless_stopped(&self, d: Duration) -> bool {
        let end = Instant::now() + d;
        while Instant::now() < end {
            if self.stopped() {
                return false;
            }
            thread::sleep(Duration::from_millis(500));
        }
        !self.stopped()
    }
}

fn downtime_loop(s: Arc<Shared>) {
    // The downtime we already saved images for. One round per downtime is enough.
    let mut prepared: Option<i64> = None;
    let mut started = false;
    // Let the first screen load before the first question.
    if !s.sleep_unless_stopped(Duration::from_secs(5)) {
        return;
    }
    loop {
        // In offline mode this thread asks nothing. The sync thread alone checks for the
        // server, with its growing waits. We ask again as soon as the server is back.
        while !s.is_online() {
            if !s.sleep_unless_stopped(Duration::from_secs(1)) {
                return;
            }
        }
        if !s.auth_failed.load(Ordering::Relaxed) {
            // No s.note() here: a background question must not open the "Session expired"
            // box. On an error we keep the last answer, and the UI goes on counting down by
            // itself. A miss is counted like any other, so the app also notices a dead
            // server when the user is not doing anything.
            let r = s.api().downtime();
            match &r {
                Ok(_) => s.mark_up(),
                Err(e) if e.is_down() => s.mark_down(),
                Err(_) => {}
            }
            if let Ok(d) = r {
                let info = d.map(|d| DowntimeInfo {
                    id: d.id,
                    seen: Instant::now(),
                    starts_in: d.starts_in,
                    ends_in: d.ends_in,
                    expected_minutes: d.expected_minutes,
                    notes: d.notes,
                });
                if let Some(i) = &info {
                    if i.starts_in > 0.0 && prepared != Some(i.id) {
                        prepared = Some(i.id);
                        let s2 = s.clone();
                        let deadline = i.seen + Duration::from_secs_f64(i.starts_in);
                        thread::Builder::new()
                            .name("drishti-prepare".into())
                            .spawn(move || prepare_for_downtime(&s2, deadline))
                            .expect("spawn prepare");
                    }
                }
                // Once the stop has begun, ask more often, so the note goes away soon after
                // the server is back.
                started = info.as_ref().map(|i| i.starts_in <= DOWNTIME_POLL.as_secs_f64()).unwrap_or(false);
                s.send(Msg::Downtime(info));
            }
        }
        // After a miss, ask once more soon: two misses in a row mean offline mode.
        let wait = if s.fails.load(Ordering::Relaxed) > 0 {
            Duration::from_secs(2)
        } else if started {
            DOWNTIME_POLL_RUNNING
        } else {
            DOWNTIME_POLL
        };
        if !s.sleep_unless_stopped(wait) {
            return;
        }
    }
}

/// Save the images the user will most likely work on next, so they can go on while the
/// server is away. That is: images that are not done yet, in list order, the batch the user
/// has open first. Annotators get all their batches, admins only the open batch.
/// Stops at `deadline` (the start of the downtime), on logout, or when the server is gone.
fn prepare_for_downtime(s: &Shared, deadline: Instant) {
    let api = s.api();
    let over = || Instant::now() >= deadline || s.stopped();

    let mut batches: Vec<i64> = Vec::new();
    if !s.is_admin {
        if let Ok(w) = api.my_work() {
            s.store.save_my_work(&w);
            batches.extend(w.batches.iter().filter(|b| b.pending > 0).map(|b| b.batch.id));
        }
    }
    let focus = s.focus_batch.load(Ordering::Relaxed);
    if focus != 0 {
        batches.retain(|b| *b != focus);
        batches.insert(0, focus);
    }

    // 1. The lists, so they open offline. Collect the images that are not done and not saved.
    let mut todo: Vec<i64> = Vec::new();
    'batches: for batch_id in batches {
        if over() {
            break;
        }
        match api.batch_detail(batch_id) {
            Ok(b) => s.store.save_batch(&b),
            Err(e) if e.is_down() => break,
            Err(_) => continue,
        }
        let mut page = 1;
        loop {
            if over() {
                break 'batches;
            }
            let p = match api.batch_images(batch_id, page, PAGE_SIZE, &ImageQuery::default(), None) {
                Ok(p) => p,
                Err(e) if e.is_down() => break 'batches,
                Err(_) => break,
            };
            s.store.save_page(batch_id, "all", page, &p);
            if todo.len() < PREPARE_LIMIT {
                let room = PREPARE_LIMIT - todo.len();
                todo.extend(p.results.iter().filter(|i| !is_done(&i.status) && !s.store.is_cached(i.id)).map(|i| i.id).take(room));
            }
            if !p.has_next {
                break;
            }
            page += 1;
        }
    }

    // 2. The images themselves.
    let total = todo.len();
    let mut done = 0;
    let mut last_msg = Instant::now();
    s.send(Msg::Prepare { done, total, finished: total == 0 });
    for id in todo {
        if over() {
            break;
        }
        let r = (|| -> Result<(), ApiError> {
            let d = fetch_detail(s, &api, id)?;
            if !s.store.has_image_file(id) {
                let bytes = api.image_bytes(id, d.image_url.as_deref())?;
                s.store.save_image_bytes(id, &bytes);
            }
            Ok(())
        })();
        match r {
            Ok(()) => done += 1,
            Err(e) if e.is_down() => break,
            // One image that fails (for example a missing file) only skips that image.
            Err(_) => {}
        }
        if last_msg.elapsed() > Duration::from_millis(500) {
            last_msg = Instant::now();
            s.send(Msg::Prepare { done, total, finished: false });
        }
    }
    if total > 0 {
        s.send(Msg::Prepare { done, total, finished: true });
    }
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
                    if matches!(j, Job::Image { prefetch: false, .. }) {
                        q.running_hi += 1;
                    }
                    break j;
                }
                q = s.cv.wait(q).unwrap();
            }
        };
        let id = image_id_of(&job);
        let waited_for = matches!(job, Job::Image { prefetch: false, .. });
        run_job(&s, job);
        if id.is_some() || waited_for {
            let mut q = s.queues.lock().unwrap();
            if let Some(id) = id {
                q.running.remove(&id);
            }
            if waited_for {
                q.running_hi -= 1;
            }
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
                    clear_finished_batches(s, &w);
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
        Job::Page { batch_id, query, page, around } => {
            let r = s.api().batch_images(batch_id, page, PAGE_SIZE, &query, around);
            s.note(&r);
            let key = query.cache_key();
            let mut page = page;
            let (result, from_cache) = match r {
                Ok(p) => {
                    // With `around`, the server picked the page.
                    if around.is_some() && p.page > 0 {
                        page = p.page;
                    }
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
            s.send(Msg::Page { batch_id, query, page, around, result, from_cache, cached });
        }
        Job::Image { image_id, batch_id, prefetch } => {
            let (detail, pixels, error) = load_image(s, image_id, batch_id);
            s.send(Msg::Image { image_id, detail, pixels, error, prefetch });
        }
        Job::RemoveBatch { batch_id, batches } => {
            s.forget_download(batch_id);
            // Images with changes that are not on the server yet stay.
            let keep: HashSet<i64> = {
                let ob = s.outbox.lock().unwrap();
                ob.items.iter().map(|i| i.image_id).chain(ob.conflicts.iter().map(|c| c.mine.image_id)).collect()
            };
            s.store.remove_batch(batch_id, &keep);
            run_job(s, Job::DiskUse { batches });
        }
        Job::DiskUse { batches } => {
            let list = batches.into_iter().map(|b| {
                let (bytes, n) = s.store.batch_disk_use(b);
                (b, bytes, n)
            });
            let list = list.collect();
            s.send(Msg::DiskUse(list, s.store.cache_size()));
        }
    }
}

/// The PC copy of a batch is kept after the work is sent. It goes away by itself only when
/// every image of the batch is done and verified, and nothing of it waits to be sent.
fn clear_finished_batches(s: &Shared, w: &MyWork) {
    for b in &w.batches {
        let bs = &b.batch;
        let finished = b.pending == 0 && bs.total_images > 0 && bs.verified_images >= bs.total_images;
        if !finished || s.store.load_page(bs.id, "all", 1).is_none() {
            continue;
        }
        let ob = s.outbox.lock().unwrap();
        if ob.pending_count_for_batch(bs.id) > 0 || ob.conflicts.iter().any(|c| c.mine.batch_id == bs.id) {
            continue;
        }
        drop(ob);
        s.store.remove_batch(bs.id, &HashSet::new());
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
        let r = if s.is_online() || !s.store.is_cached(image_id) { Some(fetch_detail(s, &api, image_id)) } else { None };
        if let Some(r) = &r {
            s.note(r);
        }
        match r {
            Some(Ok(d)) => {
                presigned = d.image_url.clone();
                Some(d)
            }
            Some(Err(e)) => match s.store.load_image_detail(image_id) {
                Some(d) => Some(d),
                None if e.is_down() => {
                    return (None, None, Some(format!("{OFFLINE_MISS}\n\n{e}")));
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
                Err(e) if e.is_down() => return (detail, None, Some(format!("{OFFLINE_MISS}\n\n{e}"))),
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

/// Get an image's detail from the server and save it on this PC. When the AI admin has a
/// result for the image, also get what it thinks of each box (one more request, only for
/// those images), so the colours show offline too.
fn fetch_detail(s: &Shared, api: &Api, id: i64) -> Result<ImageDetail, ApiError> {
    let mut d = api.image_detail(id)?;
    if d.has_ai_result() && d.task_type != "classification" && !s.ai_off.load(Ordering::Relaxed) {
        match api.ai_overlay(id) {
            Ok(o) => d.ai = (!o.is_empty()).then_some(o),
            // A server without the AI admin: stop asking. "Image not found" is about the image.
            Err(ApiError::Http(404, m)) if !m.contains("Image not found") => s.ai_off.store(true, Ordering::Relaxed),
            // The colours are an extra. Keep the last copy when the server has trouble.
            Err(_) => keep_ai(s, &mut d),
        }
    }
    s.store.save_image_detail(&d);
    Ok(d)
}

/// A newer copy of an image from the server, without the AI admin's overlay: keep the overlay
/// saved on this PC. When the boxes changed since, its colours no longer fit the boxes.
fn keep_ai(s: &Shared, d: &mut ImageDetail) {
    if d.ai.is_some() || !d.has_ai_result() {
        return;
    }
    if let Some(old) = s.store.load_image_detail(d.id) {
        if let Some(mut ai) = old.ai {
            if old.boxes_hash != d.boxes_hash {
                ai.current = false;
            }
            d.ai = Some(ai);
        }
    }
}

/// Unsynced saves and rectify actions in the outbox are newer than anything the server has.
fn apply_local_edits(s: &Shared, d: &mut ImageDetail) {
    let ob = s.outbox.lock().unwrap();
    if let Some((boxes, status)) = ob.pending_save(d.id) {
        // The AI admin checked the server's boxes, not these.
        if let Some(ai) = d.ai.as_mut() {
            ai.current = false;
        }
        d.annotations = annotations_from_save(&boxes, &d.class_labels);
        if d.status != "verified" && d.status != "skipped" {
            d.status = status;
        }
    }
    if let Some(class_id) = ob.pending_classify(d.id) {
        apply_class(d, class_id);
    }
    if ob.pending_rectify(d.id) {
        d.verification_status = "rectified".into();
    }
    apply_review(d, ob.pending_review(d.id).as_ref());
}

/// Boxes of a save, as boxes to draw. The class names and colours come from `labels`.
pub fn annotations_from_save(boxes: &[SaveBox], labels: &[ClassLabel]) -> Vec<Annotation> {
    let labels: HashMap<i64, &ClassLabel> = labels.iter().map(|c| (c.id, c)).collect();
    boxes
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
        .collect()
}

/// What the server does when the class of an image is set or cleared (classification).
/// Verified and skipped images keep their status.
pub fn apply_class(d: &mut ImageDetail, class_id: Option<i64>) {
    d.class_id = class_id;
    if d.status != "verified" && d.status != "skipped" {
        if class_id.is_some() {
            d.status = "annotated".into();
        } else if d.status == "annotated" {
            d.status = "inferred".into();
        }
    }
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
        Some(OutboxKind::Skip) => {
            d.status = "skipped".into();
            d.verification_status = "pending".into();
            d.flag_reason = None;
            d.flagged_by_name = None;
        }
        Some(OutboxKind::Unskip) => {
            if d.status == "skipped" {
                d.status = if d.annotations.is_empty() { "inferred" } else { "annotated" }.into();
            }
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

/// Save a whole batch on this PC: the image list, the boxes and the image files.
/// `auto`: the app starts it by itself when an annotator opens an image. It is remembered
/// on disk, so it goes on after a restart, and it gives way to a download the user asked for.
pub fn start_download(s: &Arc<Shared>, batch_id: i64, auto: bool) {
    {
        let mut q = s.dl_queue.lock().unwrap();
        if auto {
            if s.dl_done.lock().unwrap().contains(&batch_id) {
                return;
            }
            s.store.set_auto_download(batch_id, true);
        }
        if s.downloading.load(Ordering::SeqCst) {
            let (cur, cur_auto) = (s.dl_batch.load(Ordering::SeqCst), s.dl_auto.load(Ordering::SeqCst));
            if cur == batch_id {
                // Already running. A click on "Download for offline" makes it a normal one.
                if !auto {
                    s.dl_auto.store(false, Ordering::SeqCst);
                }
                return;
            }
            q.retain(|(b, _)| *b != batch_id);
            if !auto || cur_auto {
                // The batch the user works on, or asked for, goes first. A download the app
                // started by itself stops and goes on after it.
                q.push_front((batch_id, auto));
                if cur_auto {
                    s.dl_switch.store(true, Ordering::SeqCst);
                }
            } else {
                q.push_back((batch_id, auto));
            }
            return;
        }
        s.downloading.store(true, Ordering::SeqCst);
        s.cancel_download.store(false, Ordering::SeqCst);
        q.push_back((batch_id, auto));
    }
    let s = s.clone();
    thread::Builder::new()
        .name("drishti-download".into())
        .spawn(move || {
            lower_priority();
            loop {
                let next = {
                    let mut q = s.dl_queue.lock().unwrap();
                    let n = if s.cancel_download.load(Ordering::SeqCst) { None } else { q.pop_front() };
                    if n.is_none() {
                        q.clear();
                        s.downloading.store(false, Ordering::SeqCst);
                        s.dl_batch.store(0, Ordering::SeqCst);
                    }
                    n
                };
                let Some((batch_id, auto)) = next else { break };
                s.dl_batch.store(batch_id, Ordering::SeqCst);
                s.dl_auto.store(auto, Ordering::SeqCst);
                s.dl_switch.store(false, Ordering::SeqCst);
                // Let the screen the user opened load first.
                if auto && !s.sleep_unless_stopped(Duration::from_secs(2)) {
                    continue;
                }
                match download_batch(&s, batch_id) {
                    Ok(Ended::Done) => {
                        s.dl_done.lock().unwrap().insert(batch_id);
                        s.store.set_auto_download(batch_id, false);
                    }
                    // Another batch goes first. This one goes on after it.
                    Ok(Ended::Switched) => {
                        if !s.dl_done.lock().unwrap().contains(&batch_id) {
                            s.dl_queue.lock().unwrap().push_back((batch_id, true));
                        }
                    }
                    Ok(Ended::Cancelled) => {}
                    Err((e, down)) => {
                        let auto = s.dl_auto.load(Ordering::SeqCst);
                        s.send(Msg::Download { batch_id, done: 0, total: 0, failed: 0, finished: true, error: Some(e), auto });
                        // Without the server the other batches fail too. They go on next time.
                        if down {
                            s.dl_queue.lock().unwrap().clear();
                        } else {
                            // The server said no (for example the batch is gone): don't try again.
                            s.dl_done.lock().unwrap().insert(batch_id);
                            s.store.set_auto_download(batch_id, false);
                        }
                    }
                }
            }
        })
        .expect("spawn download");
}

enum Ended {
    Done,
    Cancelled,
    Switched,
}

/// Run the download thread below normal priority, so drawing and loading the image the
/// user looks at always come first on a slow PC.
fn lower_priority() {
    #[cfg(target_os = "linux")]
    {
        extern "C" {
            fn nice(inc: i32) -> i32;
        }
        // On Linux this changes only the calling thread.
        unsafe {
            nice(10);
        }
    }
    #[cfg(windows)]
    {
        #[link(name = "kernel32")]
        extern "system" {
            fn GetCurrentThread() -> isize;
            fn SetThreadPriority(thread: isize, priority: i32) -> i32;
        }
        // -1 is THREAD_PRIORITY_BELOW_NORMAL.
        unsafe {
            SetThreadPriority(GetCurrentThread(), -1);
        }
    }
}

/// `Err((message, server down))`.
fn download_batch(s: &Shared, batch_id: i64) -> Result<Ended, (String, bool)> {
    let api = s.api();
    let auto = || s.dl_auto.load(Ordering::SeqCst);
    let fail = |e: ApiError| (e.to_string(), e.is_down());
    // Stop for the user's cancel, for the app closing, or for another batch.
    let stop = || {
        if s.cancel_download.load(Ordering::Relaxed) || s.stopped() {
            Some(Ended::Cancelled)
        } else if s.dl_switch.load(Ordering::Relaxed) {
            Some(Ended::Switched)
        } else {
            None
        }
    };
    // Wait while the user waits for an image, so it loads at full speed.
    let pause = || {
        while s.user_waiting() && stop().is_none() {
            thread::sleep(Duration::from_millis(150));
        }
    };
    let b = api.batch_detail(batch_id);
    s.note(&b);
    s.store.save_batch(&b.map_err(fail)?);

    // 1. All list pages, so the list works offline.
    let mut ids = Vec::new();
    let mut page = 1;
    loop {
        pause();
        if let Some(e) = stop() {
            return Ok(e);
        }
        let r = api.batch_images(batch_id, page, PAGE_SIZE, &ImageQuery::default(), None);
        s.note(&r);
        let p = r.map_err(fail)?;
        s.store.save_page(batch_id, "all", page, &p);
        ids.extend(p.results.iter().map(|i| i.id));
        if !p.has_next {
            break;
        }
        page += 1;
    }

    // 2. Detail + image file for every image we do not have yet, one at a time.
    let total = ids.len();
    let mut done = 0;
    let mut failed = 0;
    let mut last_msg = Instant::now();
    for id in ids {
        pause();
        if let Some(e) = stop() {
            let error = matches!(e, Ended::Cancelled).then(|| "Download cancelled".to_string());
            s.send(Msg::Download { batch_id, done, total, failed, finished: true, error, auto: auto() });
            return Ok(e);
        }
        if !s.store.is_cached(id) {
            let ok = (|| -> Result<(), ApiError> {
                let d = fetch_detail(s, &api, id)?;
                if !s.store.has_image_file(id) {
                    let bytes = api.image_bytes(id, d.image_url.as_deref())?;
                    s.store.save_image_bytes(id, &bytes);
                }
                Ok(())
            })();
            s.note(&ok);
            if let Err(e) = ok {
                failed += 1;
                if e.is_down() {
                    s.send(Msg::Download { batch_id, done, total, failed, finished: true, error: Some(e.to_string()), auto: auto() });
                    s.dl_queue.lock().unwrap().clear();
                    return Ok(Ended::Cancelled);
                }
            }
        }
        done += 1;
        // Each message redraws the screen. A download the app started by itself reports
        // rarely, so a slow PC does not spend its time drawing a counter.
        let every = if auto() { Duration::from_secs(5) } else { Duration::from_millis(300) };
        if last_msg.elapsed() > every {
            last_msg = Instant::now();
            s.send(Msg::Download { batch_id, done, total, failed, finished: false, error: None, auto: auto() });
        }
    }
    s.send(Msg::Download { batch_id, done, total, failed, finished: true, error: None, auto: auto() });
    Ok(Ended::Done)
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
            Err(e) if e.is_down() => {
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

/// Misses in a row before the app goes into offline mode.
const OFFLINE_AFTER: u32 = 2;
/// Waits between checks for the server: 1 s, 2 s, 4 s ... up to 512 s. Short at first, so a
/// brief drop is over fast. Long later, so a server that is starting again is not hit by
/// every PC at once.
const FIRST_BACKOFF: Duration = Duration::from_secs(1);
const MAX_BACKOFF: Duration = Duration::from_secs(512);

/// Offline mode: wait until the next check for the server is due. Local saves kick this
/// thread, but they must not cause extra checks. Returns early when the app closes, when
/// another request reached the server, or when the user asked to check now.
/// Returns true when the wait was cut short, false when it ran its full time.
fn wait_for_probe(s: &Shared, wait: Duration) -> bool {
    let deadline = Instant::now() + wait;
    s.next_probe.store(now_secs() + wait.as_secs(), Ordering::Relaxed);
    let cut_short = loop {
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            break false;
        }
        if s.stopped() || s.is_online() || s.probe_now.swap(false, Ordering::Relaxed) {
            break true;
        }
        let g = s.sync_lock.lock().unwrap();
        let (mut g, _) = s.sync_cv.wait_timeout_while(g, left, |kicked| !*kicked).unwrap();
        *g = false;
    };
    s.next_probe.store(0, Ordering::Relaxed);
    cut_short
}

/// How often the sync thread asks for new notifications.
const NOTIF_POLL: Duration = Duration::from_secs(60);

/// Ask the server for notifications. The UI hears about them only when they changed.
fn poll_notifications(s: &Shared, last: &mut Option<NotificationList>) {
    let api = s.api();
    // Marking as read first: the answer is the new list.
    let ids = s.mark_read.lock().unwrap().take();
    let r = match ids {
        Some(ids) => {
            let r = api.mark_read(&ids);
            if r.as_ref().err().map(|e| e.is_down()).unwrap_or(false) {
                // Try again next time.
                s.mark_read(ids);
            }
            r
        }
        None => api.notifications(),
    };
    // No s.note() here: a background question must not open the "Session expired" box.
    match r {
        Ok(list) => {
            s.mark_up();
            if last.as_ref() != Some(&list) {
                *last = Some(list.clone());
                s.send(Msg::Notifications(list));
            }
        }
        Err(e) if e.is_down() => s.mark_down(),
        // An old server has no notifications. Stop asking; the bell stays hidden.
        Err(ApiError::Http(404, _)) => s.notif_off.store(true, Ordering::Relaxed),
        Err(_) => {}
    }
}

fn sync_loop(s: Arc<Shared>) {
    let mut backoff = FIRST_BACKOFF;
    // The first question comes a few seconds after the start, when the first screen is up.
    let mut next_notif = Instant::now() + Duration::from_secs(4);
    let mut last_notif: Option<NotificationList> = None;
    loop {
        if s.queues.lock().unwrap().stop {
            return;
        }

        // Offline mode. Nothing is sent: work stays in the outbox on disk. Only a small
        // request checks if the server is back, with a wait that doubles each time.
        if !s.is_online() && !s.auth_failed.load(Ordering::Relaxed) {
            let r = s.api().me();
            s.note(&r);
            if s.is_online() {
                backoff = FIRST_BACKOFF;
                continue;
            }
            let w = backoff;
            backoff = (backoff * 2).min(MAX_BACKOFF);
            if wait_for_probe(&s, w) {
                // Another request reached the server, or the user asked: start again from 1 s.
                backoff = FIRST_BACKOFF;
            }
            continue;
        }

        let auth_failed = s.auth_failed.load(Ordering::Relaxed);
        let notif_on = !auth_failed && !s.notif_off.load(Ordering::Relaxed);
        if notif_on && (Instant::now() >= next_notif || s.notif_now.swap(false, Ordering::Relaxed) || s.mark_read.lock().unwrap().is_some()) {
            poll_notifications(&s, &mut last_notif);
            next_notif = Instant::now() + NOTIF_POLL;
        }

        let item = if auth_failed { None } else { s.outbox.lock().unwrap().front() };

        let wait = match item {
            Some(item) => {
                // The same number for every retry of this change, so the server applies it once.
                let Some((device, seq)) = s.outbox.lock().unwrap().seq_for(item.image_id, item.rev) else {
                    continue; // The item changed or left the queue meanwhile. Take the next one.
                };
                let api = s.api().for_change(device, seq, item.base_version);
                let r = match &item.kind {
                    OutboxKind::Save { boxes, status, time_spent, base_hash } => {
                        api.save_annotations(item.image_id, boxes, status, *time_spent, base_hash.as_deref()).map(Some)
                    }
                    OutboxKind::Ticket { box_id, fix_id, reason } => api.ai_ticket(item.image_id, *box_id, *fix_id, reason).map(|v| {
                        // Show the new ticket with the image's AI results, also offline later.
                        if let Ok(t) = serde_json::from_value::<AiTicket>(v) {
                            if let Some(mut d) = s.store.load_image_detail(item.image_id) {
                                if let Some(ai) = d.ai.as_mut() {
                                    ai.tickets.push(t.clone());
                                    s.store.save_image_detail(&d);
                                }
                            }
                            s.send(Msg::TicketSent { image_id: item.image_id, ticket: t });
                        }
                        None
                    }),
                    OutboxKind::SetStatus { status } => api.update_status(item.image_id, status).map(Some),
                    OutboxKind::Rectify => api.rectify(item.image_id).map(Some),
                    OutboxKind::Verify => api.verify(item.image_id).map(Some),
                    OutboxKind::Flag { reason } => api.flag(item.image_id, reason).map(Some),
                    OutboxKind::Skip => api.skip(item.image_id).map(Some),
                    OutboxKind::Unskip => api.unskip(item.image_id).map(Some),
                    OutboxKind::Classify { class_id, time_spent } => api.classify(item.image_id, *class_id, *time_spent).map(Some),
                };
                s.note(&r);
                match r {
                    Ok(mut detail) => {
                        backoff = FIRST_BACKOFF;
                        let pending = {
                            let mut ob = s.outbox.lock().unwrap();
                            ob.complete(item.image_id, item.rev);
                            // A newer save of this image, made while this one was on its way,
                            // builds on what the server has now.
                            if let Some(d) = &detail {
                                ob.rebase(item.image_id, d.boxes_hash.as_deref());
                            }
                            ob.has_pending(item.image_id)
                        };
                        if let Some(d) = detail.as_mut() {
                            // Keep the cache in step with the server, but only if no newer edit
                            // is waiting. This PC keeps its copy after the send.
                            if !pending {
                                keep_ai(&s, d);
                                s.store.save_image_detail(d);
                            }
                        }
                        s.send(Msg::Synced { image_id: item.image_id, detail });
                        Duration::ZERO
                    }
                    Err(ApiError::Conflict(server)) => {
                        // Someone else changed the boxes. Keep both versions until the user
                        // picks one. Nothing is overwritten.
                        let mut server = *server;
                        keep_ai(&s, &mut server);
                        if s.outbox.lock().unwrap().conflict(item.image_id, item.rev, server.clone()) {
                            s.store.save_image_detail(&server);
                            s.send(Msg::Conflict { image_id: item.image_id });
                        }
                        Duration::ZERO
                    }
                    Err(ApiError::Overtaken(message, server)) => {
                        // Someone else changed the image after the user saw it. The server kept
                        // their change. Drop this change and the others made on the same old view,
                        // and show the image as it is now.
                        let mut server = *server;
                        keep_ai(&s, &mut server);
                        let pending = {
                            let mut ob = s.outbox.lock().unwrap();
                            ob.complete(item.image_id, item.rev);
                            ob.drop_overtaken(item.image_id);
                            ob.has_pending(item.image_id)
                        };
                        if !pending {
                            s.store.save_image_detail(&server);
                        }
                        s.send(Msg::Synced { image_id: item.image_id, detail: Some(server) });
                        s.send(Msg::Overtaken { image_id: item.image_id, message });
                        Duration::ZERO
                    }
                    // First miss: try once more after a second. A second miss in a row puts
                    // the app into offline mode (see the top of this loop).
                    Err(e) if e.is_down() => FIRST_BACKOFF,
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
                        // 5xx or parse error: the server is there but has trouble. Retry later.
                        let w = backoff;
                        backoff = (backoff * 2).min(Duration::from_secs(32));
                        w
                    }
                }
            }
            // Nothing to send. A local save or a change of mode wakes this thread, and the
            // next question about notifications.
            None if notif_on => next_notif.saturating_duration_since(Instant::now()).max(Duration::from_millis(100)),
            None => Duration::from_secs(60),
        };

        if !wait.is_zero() {
            let g = s.sync_lock.lock().unwrap();
            let (mut g, _) = s.sync_cv.wait_timeout_while(g, wait, |kicked| !*kicked).unwrap();
            *g = false;
        }
    }
}
