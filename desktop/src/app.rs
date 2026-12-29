//! App state and all non-drawing logic. The screens live in ui/*.rs as `impl App` blocks.

use std::collections::{HashMap, HashSet};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::Arc;
use std::time::Instant;

use eframe::egui::{self, Color32};

use crate::keys::{Action, KeyMap};
use crate::models::*;
use crate::store::*;
use crate::ui::canvas::Canvas;
use crate::ui::class_popup::ClassPopup;
use crate::update::{self, Updater};
use crate::worker::{self, DowntimeInfo, Job, Msg, ReviewCall, ReviewData, Shared};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Screen {
    Login,
    Work,
    Images,
    Annotate,
}

#[derive(Default)]
pub struct LoginState {
    pub username: String,
    pub password: String,
    pub server: String,
    pub busy: bool,
    pub error: Option<String>,
}

/// (done, total, issues found, finished, error) of a "Check quality" run.
pub type ValidateProgress = (usize, usize, usize, bool, Option<String>);

#[derive(Default)]
pub struct WorkState {
    pub data: Option<MyWork>,
    /// Admins: every batch, instead of My Work.
    pub batches: Option<Vec<BatchSummary>>,
    /// The project whose batches are shown. None shows the project list.
    pub project: Option<i64>,
    pub validate: HashMap<i64, ValidateProgress>,
    pub from_cache: bool,
    pub loading: bool,
    pub error: Option<String>,
    pub offline_counts: HashMap<i64, usize>,
    /// batch_id -> (done, total, failed, finished, error)
    pub downloads: HashMap<i64, (usize, usize, usize, bool, Option<String>)>,
    pub cache_size: u64,
    pub confirm_clear_cache: bool,
    pub show_failed: bool,
}

pub struct ListState {
    pub batch: BatchSummary,
    pub classes: Vec<ClassLabel>,
    pub query: ImageQuery,
    /// Filename box text. Copied into `query` a moment after the user stops typing.
    pub search_text: String,
    pub search_edited_at: Option<f64>,
    pub page: i64,
    pub data: Option<ImagePage>,
    pub cached: Vec<bool>,
    pub loading: bool,
    pub from_cache: bool,
    pub error: Option<String>,
    pub selected_row: Option<usize>,
    /// The image the user had open last in this batch. "Continue" opens it again.
    pub last_image: Option<i64>,
    /// Set for one page request: ask the server for the page that holds this image.
    pub around: Option<i64>,
    /// Open the image as soon as that page arrives ("Continue" from another page).
    pub open_after_page: bool,
    /// Batch level counts for the progress bar (from my_work).
    pub total: i64,
    pub completed: i64,
    pub tab: BatchTab,
    pub review: ReviewState,
    /// Set while annotating a list that came from the Flagged or QA Issues tab instead of
    /// the image table. Holds the tab name, for the "Back" button.
    pub custom: Option<String>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum BatchTab {
    Images,
    Stats,
    Issues,
    Flagged,
}

pub type StatsData = (BatchStats, Result<Vec<AnnotatorQa>, String>);

/// Data of the review tabs. Loaded from the server when a tab opens.
pub struct ReviewState {
    pub stats: Option<Result<StatsData, String>>,
    pub stats_loading: bool,
    pub flagged: Option<Result<Vec<ImageListItem>, String>>,
    pub flagged_loading: bool,
    pub issues: Option<Result<Vec<QualityIssue>, String>>,
    pub issues_loading: bool,
    /// QA Issues filters: kind (None = all), and "false" / "true" / "all" for suppressed.
    pub issue_status: Option<String>,
    pub issue_suppressed: String,
    /// Suppress dialog: annotation id and the note being typed.
    pub suppress_dialog: Option<(i64, String)>,
    pub suppress_busy: HashSet<i64>,
    pub confirm_validate: bool,
}

impl Default for ReviewState {
    fn default() -> Self {
        Self {
            stats: None,
            stats_loading: false,
            flagged: None,
            flagged_loading: false,
            issues: None,
            issues_loading: false,
            issue_status: None,
            issue_suppressed: "false".into(),
            suppress_dialog: None,
            suppress_busy: HashSet::new(),
            confirm_validate: false,
        }
    }
}

#[derive(Clone, PartialEq, Eq)]
pub enum AfterPage {
    Nothing,
    OpenFirst,
    OpenLast,
    /// Same page was reloaded under a status filter. Open the first image not in this list.
    OpenFirstNew(Vec<i64>),
}

pub struct Prefetched {
    pub detail: ImageDetail,
    pub pixels: Arc<egui::ColorImage>,
}

pub struct AnnotateState {
    pub index: usize,
    pub image_id: Option<i64>,
    pub detail: Option<ImageDetail>,
    pub boxes: Vec<Annotation>,
    pub dirty: bool,
    pub modified_since_open: bool,
    pub undo: Vec<Vec<Annotation>>,
    pub redo: Vec<Vec<Annotation>>,
    pub clipboard: Vec<Annotation>,
    pub texture: Option<egui::TextureHandle>,
    pub image_size: [usize; 2],
    pub loading: bool,
    pub error: Option<String>,
    pub mem: HashMap<i64, Prefetched>,
    pub inflight: HashSet<i64>,
    pub canvas: Canvas,
    pub popup: Option<ClassPopup>,
    pub pending_box: Option<egui::Rect>,
    pub boxes_visible: bool,
    pub labels_visible: bool,
    pub filter_class: Option<i64>,
    pub current_class: Option<usize>,
    pub confirm_clear: bool,
    pub after_page: AfterPage,
    pub status_msg: Option<(String, f64)>,
    pub active_secs: f64,
    pub last_activity: Option<Instant>,
    pub autosave_at: Option<f64>,
    /// Flag dialog (admins): the reason being typed.
    pub flag_dialog: Option<String>,
    /// The user wants to see the AI admin's colours on the boxes.
    pub ai_visible: bool,
    /// The boxes changed since the image was opened. The AI admin's colours no longer fit.
    pub ai_edited: bool,
    /// The open image has a merge conflict: both versions, until the user picks one.
    pub conflict: Option<ConflictView>,
    /// "I think the AI is wrong" dialog.
    pub ticket_dialog: Option<TicketDialog>,
}

/// Merge conflict on the open image. The boxes on the canvas are one of the two versions.
pub struct ConflictView {
    pub mine: Vec<Annotation>,
    pub theirs: Vec<Annotation>,
    pub show_mine: bool,
    /// Who changed the boxes on the server, when the server says.
    pub who: Option<String>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum ConflictChoice {
    Mine,
    Theirs,
    Both,
}

/// A ticket against the AI admin, being written.
pub struct TicketDialog {
    pub box_id: Option<i64>,
    pub fix_id: Option<i64>,
    /// What the ticket is about, like "Box 3: bus (should be person)".
    pub what: String,
    pub reason: String,
}

/// Disk use per batch: (batch, bytes, images saved), and the size of the whole cache.
pub type DiskUse = (Vec<(i64, u64, usize)>, u64);

/// The Settings window.
#[derive(Default)]
pub struct SettingsState {
    /// None while measuring.
    pub disk: Option<DiskUse>,
    /// The batch whose "Remove" the user clicked, waiting for "Yes".
    pub confirm_remove: Option<i64>,
}

pub const AI_GOOD: Color32 = Color32::from_rgb(0x22, 0xc5, 0x5e);
pub const AI_WRONG: Color32 = Color32::from_rgb(0xef, 0x44, 0x44);
pub const AI_UNSURE: Color32 = Color32::from_rgb(0xfa, 0xcc, 0x15);
pub const AI_NONE: Color32 = Color32::from_rgb(0x94, 0xa3, 0xb8);

/// Colour of a box for the AI admin's result: green good, red wrong, yellow not sure,
/// grey for a box without a result.
pub fn ai_color(state: Option<&str>) -> Color32 {
    match state {
        Some("good") => AI_GOOD,
        Some("wrong") => AI_WRONG,
        Some("unsure") => AI_UNSURE,
        _ => AI_NONE,
    }
}

impl Default for AnnotateState {
    fn default() -> Self {
        Self {
            index: 0,
            image_id: None,
            detail: None,
            boxes: vec![],
            dirty: false,
            modified_since_open: false,
            undo: vec![],
            redo: vec![],
            clipboard: vec![],
            texture: None,
            image_size: [0, 0],
            loading: false,
            error: None,
            mem: HashMap::new(),
            inflight: HashSet::new(),
            canvas: Canvas::default(),
            popup: None,
            pending_box: None,
            boxes_visible: true,
            labels_visible: true,
            filter_class: None,
            current_class: None,
            confirm_clear: false,
            after_page: AfterPage::Nothing,
            status_msg: None,
            active_secs: 0.0,
            last_activity: None,
            autosave_at: None,
            flag_dialog: None,
            ai_visible: true,
            ai_edited: false,
            conflict: None,
            ticket_dialog: None,
        }
    }
}

pub struct App {
    pub cfg: Config,
    pub tx: Sender<Msg>,
    rx: Receiver<Msg>,
    pub screen: Screen,
    pub login: LoginState,
    pub session: Option<Session>,
    pub backend: Option<Arc<Shared>>,
    pub work: WorkState,
    pub list: Option<ListState>,
    /// Filters and sort order the user set, per batch id. Kept while the app is open, so
    /// they are not lost when the user leaves the image list and comes back.
    pub queries: HashMap<i64, ImageQuery>,
    pub ann: AnnotateState,
    pub relogin: Option<LoginState>,
    pub confirm_logout: bool,
    pub logo: Option<egui::TextureHandle>,
    pub toast: Option<(String, f64, bool)>,
    pub updater: Updater,
    pub update_prompt: UpdatePrompt,
    pub downtime: DowntimeState,
    /// Keyboard shortcuts of the logged in user.
    pub keys: KeyMap,
    /// The "Keyboard shortcuts" window, when it is open.
    pub keys_dialog: Option<KeysDialog>,
    /// The last notifications from the server. None on an old server, or before the first answer.
    pub notifications: Option<NotificationList>,
    /// The notification list is open.
    pub notif_open: bool,
    /// The Settings window, when it is open.
    pub settings: Option<SettingsState>,
}

/// State of the "Keyboard shortcuts" window.
#[derive(Default)]
pub struct KeysDialog {
    /// The action that gets the next key the user presses.
    pub capture: Option<Action>,
    /// One line about the last change, like "D was taken from Next image".
    pub note: Option<String>,
    pub confirm_reset: bool,
    /// Frames drawn since the window opened. It has its final place after a few.
    pub frames: u8,
}

/// What we know about a planned stop of the server. Shown as a bar at the top of every screen.
#[derive(Default)]
pub struct DowntimeState {
    pub info: Option<DowntimeInfo>,
    /// Images saved for offline work before the stop: (done, total, finished).
    pub prepare: Option<(usize, usize, bool)>,
    /// The "What's new" text is open.
    pub show_notes: bool,
}

/// State of the "Update available" popup.
#[derive(Default)]
pub struct UpdatePrompt {
    /// The user picked "Later" for this version. Ask again on the next start.
    pub later: Option<String>,
    /// Opened from the top bar button. Shows even for a skipped version.
    pub open: bool,
    /// The user picked "Update now". Restart once the download is ready.
    pub installing: bool,
}

const UNDO_LIMIT: usize = 100;
const AUTOSAVE_DELAY: f64 = 1.5;
const IDLE_CUTOFF_SECS: f64 = 60.0;

/// Fallback colours from the PyQt tool, used when a class has no colour in the backend.
const FALLBACK: [Color32; 10] = [
    Color32::from_rgb(255, 0, 0),
    Color32::from_rgb(0, 255, 0),
    Color32::from_rgb(0, 0, 255),
    Color32::from_rgb(255, 255, 0),
    Color32::from_rgb(255, 0, 255),
    Color32::from_rgb(0, 255, 255),
    Color32::from_rgb(255, 128, 0),
    Color32::from_rgb(128, 0, 255),
    Color32::from_rgb(0, 255, 128),
    Color32::from_rgb(255, 0, 128),
];

pub fn parse_color(hex: &str, class_id: i64) -> Color32 {
    let h = hex.trim().trim_start_matches('#');
    if h.len() == 6 {
        if let Ok(v) = u32::from_str_radix(h, 16) {
            return Color32::from_rgb((v >> 16) as u8, (v >> 8) as u8, v as u8);
        }
    }
    FALLBACK[(class_id.rem_euclid(10)) as usize]
}

impl App {
    pub fn new(cc: &eframe::CreationContext<'_>) -> Self {
        let (tx, rx) = channel();
        let cfg = Config::load();
        let login = LoginState { username: cfg.last_username.clone(), server: cfg.server_url.clone(), ..Default::default() };
        let ann = AnnotateState::default();
        let updater = Updater::start(cc.egui_ctx.clone(), cfg.server_url.clone());
        let mut app = Self {
            cfg,
            tx,
            rx,
            screen: Screen::Login,
            login,
            session: None,
            backend: None,
            work: WorkState::default(),
            list: None,
            queries: HashMap::new(),
            ann,
            relogin: None,
            confirm_logout: false,
            logo: None,
            toast: None,
            updater,
            update_prompt: UpdatePrompt::default(),
            downtime: DowntimeState::default(),
            keys: KeyMap::default(),
            keys_dialog: None,
            notifications: None,
            notif_open: false,
            settings: None,
        };
        app.logo = load_logo(&cc.egui_ctx);
        // Saved session: go straight in, like the webapp does with localStorage.
        if let Some(s) = app.cfg.session.clone() {
            app.start_session(s, &cc.egui_ctx);
        }
        app
    }

    pub fn start_session(&mut self, s: Session, ctx: &egui::Context) {
        let backend = worker::start(&s, self.tx.clone(), ctx.clone());
        self.work = WorkState { cache_size: backend.store.cache_size(), ..Default::default() };
        self.keys = backend.store.load_keys();
        self.backend = Some(backend);
        self.session = Some(s);
        self.screen = Screen::Work;
        self.refresh_work();
    }

    pub fn logout(&mut self) {
        self.save_current(true);
        if let Some(b) = self.backend.take() {
            b.shutdown();
        }
        self.session = None;
        self.cfg.session = None;
        self.cfg.save();
        self.list = None;
        self.queries.clear();
        self.ann = AnnotateState::default();
        self.work = WorkState::default();
        self.downtime = DowntimeState::default();
        // The next user gets their own keys at login.
        self.keys = KeyMap::default();
        self.keys_dialog = None;
        self.notifications = None;
        self.notif_open = false;
        self.settings = None;
        self.login.password.clear();
        self.login.error = None;
        self.screen = Screen::Login;
    }

    pub fn now(ctx: &egui::Context) -> f64 {
        ctx.input(|i| i.time)
    }

    pub fn toast(&mut self, ctx: &egui::Context, msg: impl Into<String>, error: bool) {
        self.toast = Some((msg.into(), Self::now(ctx) + if error { 8.0 } else { 3.0 }, error));
    }

    pub fn status(&mut self, ctx: &egui::Context, msg: impl Into<String>) {
        self.ann.status_msg = Some((msg.into(), Self::now(ctx) + 2.5));
    }

    pub fn is_online(&self) -> bool {
        self.backend.as_ref().map(|b| b.is_online()).unwrap_or(false)
    }

    pub fn outbox_counts(&self) -> (usize, usize) {
        match &self.backend {
            Some(b) => {
                let ob = b.outbox.lock().unwrap();
                (ob.items.len(), ob.failed.len())
            }
            None => (0, 0),
        }
    }

    // -----------------------------------------------------------------------
    // Requests
    // -----------------------------------------------------------------------

    /// Admins review work: all batches, review tabs, verify and flag.
    pub fn is_admin(&self) -> bool {
        self.session.as_ref().map(|s| s.user.is_admin()).unwrap_or(false)
    }

    pub fn refresh_work(&mut self) {
        let admin = self.is_admin();
        if let Some(b) = &self.backend {
            self.work.loading = true;
            // Offline: "Refresh" also checks for the server now, without waiting for the next try.
            if !b.is_online() {
                b.retry_now();
            }
            b.submit(if admin { Job::Batches } else { Job::MyWork }, true);
        }
    }

    pub fn open_admin_batch(&mut self, b: &BatchSummary) {
        let mb = MyWorkBatch {
            batch: b.clone(),
            total: b.total_images,
            completed: b.annotated_images,
            pending: (b.total_images - b.annotated_images).max(0),
        };
        self.open_batch(&mb);
        // The Annotator filter needs the names of the people in this batch.
        if self.is_online() {
            self.request_review(ReviewCall::Stats);
        }
    }

    /// Load the data of a review tab from the server.
    pub fn request_review(&mut self, call: ReviewCall) {
        let (Some(b), Some(l)) = (&self.backend, self.list.as_mut()) else { return };
        let r = &mut l.review;
        // Stats can take seconds on big batches. Don't ask twice at once.
        if (matches!(call, ReviewCall::Stats) && r.stats_loading) || (matches!(call, ReviewCall::Flagged) && r.flagged_loading) {
            return;
        }
        match &call {
            ReviewCall::Stats => r.stats_loading = true,
            ReviewCall::Flagged => r.flagged_loading = true,
            ReviewCall::Issues { .. } => r.issues_loading = true,
            ReviewCall::Suppress { annotation_id, .. } => {
                r.suppress_busy.insert(*annotation_id);
            }
        }
        b.submit(Job::Review { batch_id: l.batch.id, call }, true);
    }

    pub fn issues_call(&self) -> ReviewCall {
        let r = self.list.as_ref().map(|l| &l.review);
        ReviewCall::Issues {
            status: r.and_then(|r| r.issue_status.clone()),
            suppressed: r.map(|r| r.issue_suppressed.clone()).unwrap_or_else(|| "false".into()),
        }
    }

    /// Reload whatever the open tab shows.
    pub fn refresh_tab(&mut self) {
        let Some(tab) = self.list.as_ref().map(|l| l.tab) else { return };
        match tab {
            BatchTab::Images => self.request_page(),
            BatchTab::Stats => self.request_review(ReviewCall::Stats),
            BatchTab::Issues => self.request_review(self.issues_call()),
            BatchTab::Flagged => self.request_review(ReviewCall::Flagged),
        }
    }

    pub fn set_tab(&mut self, tab: BatchTab) {
        let Some(l) = self.list.as_mut() else { return };
        if l.tab == tab {
            return;
        }
        l.tab = tab;
        self.refresh_tab();
    }

    /// Annotate a list from a review tab (flagged images, or images with QA issues).
    /// It replaces the page in memory. Leaving the annotate screen loads the real page again.
    pub fn open_review_list(&mut self, ctx: &egui::Context, items: Vec<ImageListItem>, index: usize, label: &str) {
        let Some(l) = self.list.as_mut() else { return };
        let n = items.len() as i64;
        l.data = Some(ImagePage { results: items, total_count: n, page: 1, page_size: n, has_next: false, has_previous: false });
        l.cached = vec![];
        l.page = 1;
        l.loading = false;
        l.custom = Some(label.to_string());
        self.enter_annotate(ctx, index);
    }

    pub fn open_batch(&mut self, mb: &MyWorkBatch) {
        let Some(b) = &self.backend else { return };
        let cached_classes = b.store.load_batch(mb.batch.id).map(|d| d.class_labels).unwrap_or_default();
        let mut classes = cached_classes;
        classes.sort_by_key(|c| c.class_id);
        // Open the list on the page where the user stopped last time.
        let last = b.store.last_image(mb.batch.id);
        // The filters the user had on this batch before leaving the list.
        let query = self.queries.get(&mb.batch.id).cloned().unwrap_or_default();
        // The saved page number is for the list without filters. With filters the server
        // finds the page (see `around`), and page 1 is the fallback.
        let page = if query.is_default() { last.map(|(_, page)| page.max(1)).unwrap_or(1) } else { 1 };
        self.list = Some(ListState {
            batch: mb.batch.clone(),
            classes,
            search_text: query.filename.clone(),
            query,
            search_edited_at: None,
            page,
            data: None,
            cached: vec![],
            loading: false,
            from_cache: false,
            error: None,
            selected_row: None,
            last_image: last.map(|(id, _)| id),
            around: last.map(|(id, _)| id),
            open_after_page: false,
            total: mb.total,
            completed: mb.completed,
            tab: BatchTab::Images,
            review: ReviewState::default(),
            custom: None,
        });
        b.submit(Job::Batch { batch_id: mb.batch.id }, true);
        // Before a planned downtime, the images of this batch are saved first.
        b.focus_batch.store(mb.batch.id, std::sync::atomic::Ordering::Relaxed);
        self.request_page();
        // Annotators see "Needs fixing (n)" on the tab, so load it now.
        if self.is_online() {
            self.request_review(ReviewCall::Flagged);
        }
        self.ann = AnnotateState { clipboard: std::mem::take(&mut self.ann.clipboard), ..Default::default() };
        self.screen = Screen::Images;
    }

    pub fn request_page(&mut self) {
        let (Some(b), Some(l)) = (&self.backend, self.list.as_mut()) else { return };
        if l.custom.is_some() {
            return;
        }
        l.loading = true;
        l.error = None;
        // Remember the filters and the sort order of this batch. Going to My Work or to
        // another batch and back opens the list the same way again.
        self.queries.insert(l.batch.id, l.query.clone());
        // The server can only find the page of an image in the default order (by id).
        if l.query.sort != SortCol::Id || l.query.desc {
            l.around = None;
        }
        b.submit(Job::Page { batch_id: l.batch.id, query: l.query.clone(), page: l.page, around: l.around }, true);
    }

    /// The row "Continue" should open on the page in memory: the image the user had open
    /// last. If it has left the list (for example it got verified), the next one after it.
    fn continue_row(&self) -> Option<usize> {
        let l = self.list.as_ref()?;
        let last = l.last_image?;
        let items = self.page_items();
        items.iter().position(|i| i.id == last).or_else(|| {
            let by_id = l.query.sort == SortCol::Id && !l.query.desc;
            let first = items.first()?.id;
            let end = items.last()?.id;
            // Only when this page is the one around that image.
            if by_id && first < last && last < end { items.iter().position(|i| i.id > last) } else { None }
        })
    }

    /// "Continue": open the image the user had open last. With no such image, the first
    /// one on this page that is not done (for admins: not verified).
    pub fn continue_work(&mut self, ctx: &egui::Context) {
        if let Some(i) = self.continue_row() {
            self.enter_annotate(ctx, i);
            return;
        }
        let Some(l) = self.list.as_mut() else { return };
        // The image is on another page: go there, then open it (see on_page).
        if let (Some(last), true) = (l.last_image, l.query.sort == SortCol::Id && !l.query.desc) {
            if !l.loading {
                l.around = Some(last);
                l.open_after_page = true;
                self.request_page();
            }
            return;
        }
        self.open_first_open(ctx);
    }

    /// Open the first image on this page that still needs work.
    fn open_first_open(&mut self, ctx: &egui::Context) {
        let admin = self.is_admin();
        let open = |i: &ImageListItem| if admin { i.status != "verified" && i.status != "skipped" } else { !is_done(&i.status) };
        match self.page_items().iter().position(open) {
            Some(i) => self.enter_annotate(ctx, i),
            None => self.toast(ctx, "All images on this page are done. Go to the next page.", false),
        }
    }

    // -----------------------------------------------------------------------
    // Messages from workers
    // -----------------------------------------------------------------------

    pub fn handle_messages(&mut self, ctx: &egui::Context) {
        while let Ok(m) = self.rx.try_recv() {
            match m {
                Msg::LoginOk(s) => self.on_login_ok(s, ctx),
                Msg::LoginErr(e) => {
                    if let Some(r) = self.relogin.as_mut() {
                        r.busy = false;
                        r.error = Some(e);
                    } else {
                        self.login.busy = false;
                        self.login.error = Some(e);
                    }
                }
                Msg::MyWork { work, from_cache, offline_counts } => {
                    self.work.loading = false;
                    match work {
                        Ok(w) => {
                            self.work.data = Some(w);
                            self.work.error = None;
                        }
                        Err(e) => self.work.error = Some(e),
                    }
                    self.work.from_cache = from_cache;
                    self.work.offline_counts = offline_counts;
                }
                Msg::Batches { result, from_cache, offline_counts } => {
                    self.work.loading = false;
                    match result {
                        Ok(b) => {
                            self.work.batches = Some(b);
                            self.work.error = None;
                        }
                        Err(e) => self.work.error = Some(e),
                    }
                    self.work.from_cache = from_cache;
                    self.work.offline_counts = offline_counts;
                }
                Msg::Review { batch_id, call, result } => self.on_review(ctx, batch_id, call, result),
                Msg::Validate { batch_id, done, total, issues, finished, error } => {
                    if finished {
                        match &error {
                            Some(e) => self.toast(ctx, format!("Quality check ended: {e}. Checked {done} of {total} images, {issues} problem boxes found."), true),
                            None => self.toast(ctx, format!("Quality check done: {total} images, {issues} problem boxes found."), false),
                        }
                        if self.list.as_ref().map(|l| l.batch.id == batch_id).unwrap_or(false) {
                            self.refresh_tab();
                        }
                        self.refresh_work();
                    }
                    self.work.validate.insert(batch_id, (done, total, issues, finished, error));
                }
                Msg::Batch(d) => {
                    if let Some(l) = self.list.as_mut() {
                        if l.batch.id == d.id {
                            let mut c = d.class_labels;
                            c.sort_by_key(|c| c.class_id);
                            l.classes = c;
                        }
                    }
                }
                Msg::Page { batch_id, query, page, around, result, from_cache, cached } => self.on_page(ctx, batch_id, query, page, around, result, from_cache, cached),
                Msg::Image { image_id, detail, pixels, error, prefetch } => self.on_image(ctx, image_id, detail, pixels, error, prefetch),
                Msg::Download { batch_id, done, total, failed, finished, error, auto } => {
                    // A download the app started by itself ends quietly.
                    if !auto {
                        if let Some(e) = &error {
                            self.toast(ctx, format!("Download stopped: {e}"), true);
                        } else if finished {
                            self.toast(ctx, format!("Download finished: {} images ready offline", done - failed), false);
                        }
                    }
                    self.work.downloads.insert(batch_id, (done, total, failed, finished, error));
                    if finished && self.screen == Screen::Work {
                        if let Some(b) = &self.backend {
                            self.work.cache_size = b.store.cache_size();
                        }
                        self.refresh_work();
                    } else if finished {
                        // The "Offline copy" numbers are counted again when My Work opens.
                        self.work.offline_counts.insert(batch_id, done.saturating_sub(failed));
                    }
                }
                Msg::Conflict { image_id } => self.on_conflict(ctx, image_id),
                Msg::TicketSent { image_id, ticket } => {
                    if self.ann.image_id == Some(image_id) {
                        if let Some(ai) = self.ann.detail.as_mut().and_then(|d| d.ai.as_mut()) {
                            ai.tickets.push(ticket.clone());
                        }
                    }
                    if let Some(ai) = self.ann.mem.get_mut(&image_id).and_then(|p| p.detail.ai.as_mut()) {
                        ai.tickets.push(ticket);
                    }
                }
                Msg::Notifications(list) => self.notifications = Some(list),
                Msg::DiskUse(list, total) => {
                    self.work.cache_size = total;
                    if let Some(s) = self.settings.as_mut() {
                        s.disk = Some((list, total));
                    }
                }
                Msg::Dropped(image_id) => {
                    self.ann.inflight.remove(&image_id);
                }
                Msg::Synced { image_id, detail } => {
                    // The next save of this image builds on what the server has now.
                    if let Some(h) = detail.as_ref().and_then(|d| d.boxes_hash.clone()) {
                        if self.ann.image_id == Some(image_id) {
                            if let Some(cur) = self.ann.detail.as_mut() {
                                cur.boxes_hash = Some(h.clone());
                            }
                        }
                        if let Some(p) = self.ann.mem.get_mut(&image_id) {
                            p.detail.boxes_hash = Some(h);
                        }
                    }
                    // Update the list row with the server's view, unless the user has newer local edits.
                    let pending = self.backend.as_ref().map(|b| b.outbox.lock().unwrap().has_pending(image_id)).unwrap_or(false);
                    if let (Some(d), false) = (detail, pending) {
                        self.update_row(image_id, |row| {
                            row.status = d.status.clone();
                            row.verification_status = d.verification_status.clone();
                            row.annotation_count = d.annotations.len() as i64;
                            row.annotated_by_name = d.annotated_by_name.clone();
                            row.flag_reason = d.flag_reason.clone();
                            row.flagged_by_name = d.flagged_by_name.clone();
                            if d.task_type == "classification" {
                                row.class_id = d.class_id;
                                row.class_ids = d.class_id.into_iter().collect();
                            }
                        });
                        // The open image: show who verified or flagged it, as the server says.
                        if self.ann.image_id == Some(image_id) && !self.ann.dirty {
                            if let Some(cur) = self.ann.detail.as_mut() {
                                cur.status = d.status.clone();
                                cur.verification_status = d.verification_status.clone();
                                cur.verified_by_name = d.verified_by_name.clone();
                                cur.flagged_by_name = d.flagged_by_name.clone();
                                cur.flag_reason = d.flag_reason.clone();
                                cur.rectified_by_name = d.rectified_by_name.clone();
                                // What the user sees now is this version of the image.
                                cur.version = d.version;
                                if d.task_type == "classification" {
                                    cur.class_id = d.class_id;
                                }
                            }
                        }
                    }
                }
                Msg::Overtaken { image_id, message } => {
                    let name = self.row_name(image_id);
                    self.toast(ctx, format!("{name}: {message}"), true);
                }
                Msg::SyncRejected { image_id, error } => {
                    self.toast(ctx, format!("Server rejected a change for image {image_id}: {error}. It is kept in the failed list on My Work."), true);
                }
                Msg::Unauthorized => {
                    if let (None, Some(s)) = (&self.relogin, &self.session) {
                        self.relogin = Some(LoginState { username: s.user.username.clone(), server: s.server.clone(), ..Default::default() });
                    }
                }
                Msg::Downtime(info) => self.on_downtime(ctx, info),
                Msg::Prepare { done, total, finished } => {
                    self.downtime.prepare = Some((done, total, finished));
                    if finished {
                        if let Some(b) = &self.backend {
                            self.work.cache_size = b.store.cache_size();
                        }
                        // Shows the new numbers in the "Offline copy" column.
                        self.refresh_work();
                    }
                }
            }
        }
    }

    /// The server's newest answer about planned downtime.
    fn on_downtime(&mut self, ctx: &egui::Context, info: Option<DowntimeInfo>) {
        let old = self.downtime.info.take();
        match (old, info) {
            (Some(old), Some(new)) if old.id == new.id => self.downtime.info = Some(new),
            (_, Some(new)) => {
                // A new one: start clean.
                self.downtime = DowntimeState { info: Some(new), ..Default::default() };
            }
            (Some(old), None) => {
                // The server answered and has nothing planned any more.
                if old.until_start() > 0.0 {
                    self.toast(ctx, "The planned server maintenance was cancelled.", false);
                } else if old.notes.trim().is_empty() {
                    self.toast(ctx, "Server maintenance is finished. Your changes are syncing.", false);
                } else {
                    // Longer than a normal toast: there are a few lines to read. A click closes it.
                    let text = format!("Server maintenance is finished. What's new:\n{}", old.notes.trim());
                    self.toast = Some((text, Self::now(ctx) + 20.0, false));
                }
                self.downtime = DowntimeState::default();
                self.refresh_work();
            }
            (None, None) => {}
        }
    }

    fn on_login_ok(&mut self, s: Session, ctx: &egui::Context) {
        if let Some(r) = self.relogin.take() {
            // Re-login after token expiry. Must be the same user, so the outbox stays valid.
            let same = self.session.as_ref().map(|cur| cur.user.id == s.user.id).unwrap_or(false);
            if same {
                if let Some(b) = &self.backend {
                    b.set_token(s.token.clone());
                }
                self.cfg.session = Some(s.clone());
                self.cfg.save();
                self.session = Some(s);
                self.refresh_work();
                self.toast(ctx, "Logged in again. Sync resumed.", false);
            } else {
                self.relogin = Some(LoginState { error: Some("That is a different user. Use Logout to switch users.".into()), ..r });
            }
            return;
        }
        self.login.busy = false;
        self.login.password.clear();
        self.cfg.last_username = self.login.username.clone();
        self.cfg.server_url = s.server.clone();
        self.cfg.session = Some(s.clone());
        self.cfg.save();
        self.updater.check(&s.server);
        self.start_session(s, ctx);
    }

    fn on_review(&mut self, ctx: &egui::Context, batch_id: i64, call: ReviewCall, result: Result<ReviewData, String>) {
        let cur_issues = self.issues_call();
        let Some(l) = self.list.as_mut() else { return };
        if l.batch.id != batch_id {
            return;
        }
        let r = &mut l.review;
        match call {
            ReviewCall::Stats => {
                r.stats_loading = false;
                r.stats = Some(result.and_then(|d| match d {
                    ReviewData::Stats(s, qa) => Ok((*s, qa)),
                    _ => Err("unexpected reply".into()),
                }));
            }
            ReviewCall::Flagged => {
                r.flagged_loading = false;
                r.flagged = Some(result.and_then(|d| match d {
                    ReviewData::Flagged(v) => Ok(v),
                    _ => Err("unexpected reply".into()),
                }));
            }
            ref c @ ReviewCall::Issues { .. } => {
                let same = matches!((c, &cur_issues), (ReviewCall::Issues { status: a, suppressed: b }, ReviewCall::Issues { status: x, suppressed: y }) if a == x && b == y);
                if !same {
                    return; // the filters changed meanwhile
                }
                r.issues_loading = false;
                r.issues = Some(result.and_then(|d| match d {
                    ReviewData::Issues(v) => Ok(v),
                    _ => Err("unexpected reply".into()),
                }));
            }
            ReviewCall::Suppress { annotation_id, suppress, .. } => {
                r.suppress_busy.remove(&annotation_id);
                match result {
                    Ok(_) => {
                        let hide = (suppress && r.issue_suppressed == "false") || (!suppress && r.issue_suppressed == "true");
                        if let Some(Ok(list)) = r.issues.as_mut() {
                            if hide {
                                list.retain(|i| i.id != annotation_id);
                            } else if let Some(i) = list.iter_mut().find(|i| i.id == annotation_id) {
                                i.quality_issue_suppressed = suppress;
                            }
                        }
                        self.toast(ctx, if suppress { "Issue marked as okay" } else { "Issue is open again" }, false);
                    }
                    Err(e) => self.toast(ctx, format!("Could not change the issue: {e}"), true),
                }
            }
        }
    }

    // -----------------------------------------------------------------------
    // Review (admins)
    // -----------------------------------------------------------------------

    fn push_review(&mut self, kind: OutboxKind) -> Option<i64> {
        let id = self.ann.image_id?;
        if self.ann.loading || self.ann.detail.is_none() {
            return None;
        }
        // Boxes first, so the verdict is about what is on screen.
        self.save_current(true);
        if let Some(b) = &self.backend {
            let mut ob = b.outbox.lock().unwrap();
            ob.push_review(id, self.batch_id(), kind.clone());
            if let Some(v) = self.ann.detail.as_ref().map(|d| d.version) {
                ob.note_base(id, v);
            }
            drop(ob);
            b.kick_sync();
        }
        if let Some(d) = self.ann.detail.as_mut() {
            worker::apply_review(d, Some(&kind));
            match kind {
                OutboxKind::Flag { .. } => d.flagged_by_name = self.session.as_ref().map(|s| s.user.username.clone()),
                OutboxKind::Verify => d.verified_by_name = self.session.as_ref().map(|s| s.user.username.clone()),
                _ => {}
            }
        }
        let was_done = self.page_items().iter().find(|r| r.id == id).map(|r| is_done(&r.status)).unwrap_or(true);
        let now_done = matches!(kind, OutboxKind::Verify | OutboxKind::Skip);
        let me = self.session.as_ref().map(|s| s.user.username.clone());
        self.update_row(id, |r| match kind {
            OutboxKind::Verify => {
                r.status = "verified".into();
                r.verification_status = "verified".into();
                r.flag_reason = None;
                r.flagged_by_name = None;
            }
            OutboxKind::Flag { reason } => {
                r.verification_status = "flagged".into();
                r.flag_reason = Some(reason);
                r.flagged_by_name = me;
            }
            OutboxKind::Skip => {
                r.status = "skipped".into();
                r.verification_status = "pending".into();
                r.flag_reason = None;
                r.flagged_by_name = None;
            }
            OutboxKind::Unskip => {
                if r.status == "skipped" {
                    r.status = if r.annotation_count > 0 { "annotated" } else { "inferred" }.into();
                }
            }
            _ => {}
        });
        if now_done && !was_done {
            if let Some(l) = self.list.as_mut() {
                l.completed = (l.completed + 1).min(l.total);
            }
        }
        Some(id)
    }

    pub fn verify(&mut self, ctx: &egui::Context) {
        if self.push_review(OutboxKind::Verify).is_some() {
            self.status(ctx, "✔ Verified");
        }
    }

    /// Verify, then open the next image on this page that still needs review.
    pub fn verify_and_next(&mut self, ctx: &egui::Context) {
        if self.push_review(OutboxKind::Verify).is_none() {
            return;
        }
        self.status(ctx, "✔ Verified");
        let start = self.ann.index + 1;
        let next = self.page_items().iter().enumerate().skip(start).find(|(_, i)| i.status == "annotated" && i.verification_status != "verified").map(|(n, _)| n);
        match next {
            Some(n) => self.open_index(ctx, n),
            None => self.next_image(ctx),
        }
    }

    /// Skip: there is nothing to annotate in this image. It leaves the work lists of the
    /// annotators and the reviewers. Then open the next image.
    pub fn skip_and_next(&mut self, ctx: &egui::Context) {
        if self.push_review(OutboxKind::Skip).is_none() {
            return;
        }
        self.status(ctx, "Skipped. Find it again with the Status filter \"Skipped\".");
        self.next_image(ctx);
    }

    pub fn unskip(&mut self, ctx: &egui::Context) {
        if self.push_review(OutboxKind::Unskip).is_some() {
            self.status(ctx, "Back in the work lists");
        }
    }

    pub fn flag(&mut self, ctx: &egui::Context, reason: String) {
        if self.push_review(OutboxKind::Flag { reason }).is_some() {
            self.status(ctx, "🚩 Flagged. The annotator will see your reason.");
        }
    }

    /// "Restart to update": save, start the new version, close this window. The new copy
    /// waits until this one has fully exited, so the outbox file is never shared.
    pub fn restart_for_update(&mut self, ctx: &egui::Context) {
        self.save_current(true);
        match update::spawn_new_version() {
            Ok(()) => ctx.send_viewport_cmd(egui::ViewportCommand::Close),
            Err(e) => self.toast(ctx, format!("Could not start the new version: {e}"), true),
        }
    }

    #[allow(clippy::too_many_arguments)]
    #[allow(clippy::too_many_arguments)]
    fn on_page(&mut self, ctx: &egui::Context, batch_id: i64, query: ImageQuery, page: i64, around: Option<i64>, result: Result<ImagePage, String>, from_cache: bool, cached: Vec<bool>) {
        let Some(l) = self.list.as_mut() else { return };
        if l.batch.id != batch_id || l.query != query || l.custom.is_some() || l.around != around {
            return; // stale
        }
        if around.is_some() {
            // The server picked the page that holds the image.
            l.page = page;
            l.around = None;
        } else if l.page != page {
            return; // stale
        }
        l.loading = false;
        l.from_cache = from_cache;
        match result {
            Ok(p) => {
                l.data = Some(p);
                l.cached = cached;
                l.error = None;
            }
            Err(e) => {
                l.error = Some(e);
                l.data = None;
            }
        }
        if around.is_some() && self.screen == Screen::Images {
            // Show where the user stopped: select that row. "Continue" from another page
            // also opens it.
            let row = self.continue_row();
            let open = self.list.as_mut().map(|l| {
                if row.is_some() {
                    l.selected_row = row;
                }
                std::mem::take(&mut l.open_after_page)
            });
            if open == Some(true) {
                match row {
                    Some(i) => self.enter_annotate(ctx, i),
                    None => self.open_first_open(ctx),
                }
            }
            return;
        }
        let after = std::mem::replace(&mut self.ann.after_page, AfterPage::Nothing);
        if self.screen == Screen::Annotate {
            let n = self.list.as_ref().and_then(|l| l.data.as_ref()).map(|d| d.results.len()).unwrap_or(0);
            if n == 0 {
                self.screen = Screen::Images;
                return;
            }
            match after {
                AfterPage::OpenFirst => self.open_index(ctx, 0),
                AfterPage::OpenLast => self.open_index(ctx, n - 1),
                AfterPage::OpenFirstNew(seen) => {
                    let i = self.page_items().iter().position(|it| !seen.contains(&it.id)).unwrap_or(0);
                    self.open_index(ctx, i);
                }
                AfterPage::Nothing => {}
            }
        }
    }

    // -----------------------------------------------------------------------
    // Annotate: loading images
    // -----------------------------------------------------------------------

    pub fn page_items(&self) -> &[ImageListItem] {
        self.list.as_ref().and_then(|l| l.data.as_ref()).map(|d| d.results.as_slice()).unwrap_or(&[])
    }

    pub fn batch_id(&self) -> i64 {
        self.list.as_ref().map(|l| l.batch.id).unwrap_or(0)
    }

    pub fn enter_annotate(&mut self, ctx: &egui::Context, index: usize) {
        self.screen = Screen::Annotate;
        self.ann.image_id = None;
        self.open_index(ctx, index);
    }

    /// Switch to the image at `index` on the current page. Saves the current one first.
    pub fn open_index(&mut self, ctx: &egui::Context, index: usize) {
        let items = self.page_items();
        if index >= items.len() {
            return;
        }
        let id = items[index].id;
        if self.ann.image_id == Some(id) && !self.ann.loading {
            self.ann.index = index;
            return;
        }
        self.save_current(true);
        self.ann.index = index;
        self.ann.image_id = Some(id);
        self.ann.conflict = None;
        self.ann.ticket_dialog = None;
        self.ann.error = None;
        self.ann.popup = None;
        self.ann.pending_box = None;
        self.ann.canvas.pending = None;
        self.ann.autosave_at = None;
        if let Some(l) = self.list.as_mut() {
            l.selected_row = Some(index);
            // Remember where the user is, for "Continue". Not for the short lists that
            // come from the Flagged or QA Issues tab.
            if l.custom.is_none() {
                l.last_image = Some(id);
                if let Some(b) = &self.backend {
                    b.store.save_last_image(l.batch.id, id, l.page);
                }
            }
        }

        if let Some(p) = self.ann.mem.remove(&id) {
            self.apply_image(ctx, p.detail, p.pixels);
        } else {
            self.ann.loading = true;
            self.ann.texture = None;
            self.ann.detail = None;
            self.ann.boxes.clear();
            // Always ask. The worker skips it if this image is already loading or queued.
            self.ann.inflight.insert(id);
            let batch_id = self.batch_id();
            if let Some(b) = &self.backend {
                b.submit(Job::Image { image_id: id, batch_id, prefetch: false }, true);
            }
        }
        self.prefetch_around(index);
        // Keep only nearby images in memory. Each one can be 8 MB or more.
        let keep: HashSet<i64> = {
            let items = self.page_items();
            let lo = index.saturating_sub(2);
            let hi = (index + 3).min(items.len());
            items[lo..hi].iter().map(|i| i.id).collect()
        };
        self.ann.mem.retain(|k, _| keep.contains(k));
    }

    fn prefetch_around(&mut self, index: usize) {
        let items = self.page_items();
        let mut ids = vec![];
        if index + 1 < items.len() {
            ids.push(items[index + 1].id);
        }
        if index > 0 {
            ids.push(items[index - 1].id);
        }
        let batch_id = self.batch_id();
        for id in ids {
            if !self.ann.mem.contains_key(&id) && self.ann.inflight.insert(id) {
                if let Some(b) = &self.backend {
                    b.submit(Job::Image { image_id: id, batch_id, prefetch: true }, false);
                }
            }
        }
    }

    fn on_image(&mut self, ctx: &egui::Context, image_id: i64, detail: Option<ImageDetail>, pixels: Option<Arc<egui::ColorImage>>, error: Option<String>, _prefetch: bool) {
        self.ann.inflight.remove(&image_id);
        if self.ann.image_id == Some(image_id) && self.screen == Screen::Annotate {
            match (detail, pixels) {
                (Some(d), Some(p)) => self.apply_image(ctx, d, p),
                (d, _) => {
                    self.ann.loading = false;
                    self.ann.error = Some(error.unwrap_or_else(|| "Could not load image".into()));
                    if let Some(d) = d {
                        self.ann.boxes = d.annotations.clone();
                        self.ann.detail = Some(d);
                    }
                    // The picture did not load, but a merge conflict can still be resolved.
                    self.load_conflict();
                }
            }
        } else if let (Some(d), Some(p)) = (detail, pixels) {
            self.ann.mem.insert(image_id, Prefetched { detail: d, pixels: p });
        }
    }

    fn apply_image(&mut self, ctx: &egui::Context, d: ImageDetail, pixels: Arc<egui::ColorImage>) {
        let size = pixels.size;
        // Upload to the GPU. The old texture is freed when its handle is dropped.
        let tex = ctx.load_texture(format!("img-{}", d.id), egui::ImageData::Color(pixels), egui::TextureOptions::LINEAR);
        self.ann.texture = Some(tex);
        self.ann.image_size = size;
        self.ann.boxes = d.annotations.clone();
        self.ann.undo.clear();
        self.ann.redo.clear();
        self.ann.dirty = false;
        self.ann.modified_since_open = false;
        self.ann.loading = false;
        self.ann.canvas.reset_view();
        self.ann.active_secs = 0.0;
        self.ann.last_activity = Some(Instant::now());
        self.ann.ai_edited = false;
        self.ann.ticket_dialog = None;
        self.ann.conflict = None;

        if !d.class_labels.is_empty() {
            if let Some(l) = self.list.as_mut() {
                let mut c = d.class_labels.clone();
                c.sort_by_key(|c| c.class_id);
                if c != l.classes {
                    l.classes = c;
                }
            }
        }
        // Same as the webapp: opening an untouched image marks it "being annotated".
        let mut d = d;
        // Only for annotators. An admin looking at an image is not working on it.
        if d.status == "inferred" && !self.is_admin() {
            if let Some(b) = &self.backend {
                b.outbox.lock().unwrap().push_status(d.id, self.batch_id(), "being_annotated");
                b.kick_sync();
            }
            d.status = "being_annotated".into();
            self.update_row(d.id, |r| r.status = "being_annotated".into());
        }
        self.ann.detail = Some(d);
        // A save of this image waits for the user's choice in a merge conflict.
        self.load_conflict();
        // An annotator works through the batch: save all of it on this PC in the
        // background, so work goes on when the server goes away.
        if !self.is_admin() && self.is_online() && self.list.as_ref().map(|l| l.custom.is_none()).unwrap_or(false) {
            if let Some(b) = &self.backend {
                worker::start_download(b, self.batch_id(), true);
            }
        }
    }

    fn update_row(&mut self, id: i64, f: impl FnOnce(&mut ImageListItem)) {
        if let Some(r) = self.list.as_mut().and_then(|l| l.data.as_mut()).and_then(|p| p.results.iter_mut().find(|r| r.id == id)) {
            f(r);
        }
    }

    /// The file name of an image for messages, or "Image <id>" when it is not in the list.
    fn row_name(&self, id: i64) -> String {
        self.list
            .as_ref()
            .and_then(|l| l.data.as_ref())
            .and_then(|p| p.results.iter().find(|r| r.id == id))
            .map(|r| r.filename.clone())
            .unwrap_or_else(|| format!("Image {id}"))
    }

    // -----------------------------------------------------------------------
    // Annotate: editing
    // -----------------------------------------------------------------------

    pub fn track_activity(&mut self) {
        let now = Instant::now();
        if let Some(last) = self.ann.last_activity {
            let e = now.duration_since(last).as_secs_f64();
            if e < IDLE_CUTOFF_SECS {
                self.ann.active_secs += e;
            }
        }
        self.ann.last_activity = Some(now);
    }

    /// Call before every change to the boxes.
    pub fn push_undo(&mut self) {
        self.ann.undo.push(self.ann.boxes.clone());
        if self.ann.undo.len() > UNDO_LIMIT {
            self.ann.undo.remove(0);
        }
        self.ann.redo.clear();
    }

    /// Call after every change to the boxes.
    pub fn mark_changed(&mut self, ctx: &egui::Context) {
        self.ann.dirty = true;
        self.ann.modified_since_open = true;
        self.ann.ai_edited = true;
        self.track_activity();
        if self.cfg.auto_save {
            self.ann.autosave_at = Some(Self::now(ctx) + AUTOSAVE_DELAY);
        }
    }

    pub fn undo(&mut self, ctx: &egui::Context) {
        if let Some(prev) = self.ann.undo.pop() {
            self.ann.redo.push(std::mem::replace(&mut self.ann.boxes, prev));
            self.ann.canvas.selected = None;
            self.mark_changed(ctx);
            self.status(ctx, "Undo");
        } else {
            self.status(ctx, "Nothing to undo");
        }
    }

    pub fn redo(&mut self, ctx: &egui::Context) {
        if let Some(next) = self.ann.redo.pop() {
            self.ann.undo.push(std::mem::replace(&mut self.ann.boxes, next));
            self.ann.canvas.selected = None;
            self.mark_changed(ctx);
            self.status(ctx, "Redo");
        } else {
            self.status(ctx, "Nothing to redo");
        }
    }

    pub fn classes(&self) -> &[ClassLabel] {
        self.list.as_ref().map(|l| l.classes.as_slice()).unwrap_or(&[])
    }

    pub fn make_annotation(c: &ClassLabel, r: egui::Rect) -> Annotation {
        Annotation {
            id: None,
            class_label: c.id,
            class_id: c.class_id,
            class_name: c.name.clone(),
            class_color: c.color.clone(),
            x_center: (r.min.x + r.max.x) / 2.0,
            y_center: (r.min.y + r.max.y) / 2.0,
            width: r.width(),
            height: r.height(),
            quality_status: String::new(),
            quality_issue_suppressed: false,
        }
    }

    pub fn set_box_class(&mut self, ctx: &egui::Context, idx: usize, ci: usize) {
        let Some(c) = self.classes().get(ci).cloned() else { return };
        if idx >= self.ann.boxes.len() || self.ann.boxes[idx].class_label == c.id {
            return;
        }
        self.push_undo();
        let b = &mut self.ann.boxes[idx];
        b.class_label = c.id;
        b.class_id = c.class_id;
        b.class_name = c.name;
        b.class_color = c.color;
        // A relabelled box is a new judgement. Old QA flags no longer apply.
        b.quality_status.clear();
        self.mark_changed(ctx);
    }

    pub fn delete_selected(&mut self, ctx: &egui::Context) {
        if let Some(i) = self.ann.canvas.selected {
            if i < self.ann.boxes.len() {
                self.push_undo();
                self.ann.boxes.remove(i);
                self.ann.canvas.selected = None;
                self.mark_changed(ctx);
            }
        }
    }

    pub fn clear_all(&mut self, ctx: &egui::Context) {
        if !self.ann.boxes.is_empty() {
            self.push_undo();
            self.ann.boxes.clear();
            self.ann.canvas.selected = None;
            self.mark_changed(ctx);
        }
    }

    pub fn copy_boxes(&mut self, ctx: &egui::Context) {
        match self.ann.canvas.selected.filter(|&i| i < self.ann.boxes.len()) {
            Some(i) => {
                self.ann.clipboard = vec![self.ann.boxes[i].clone()];
                let n = self.ann.boxes[i].class_name.clone();
                self.status(ctx, format!("Copied 1 box ({n})"));
            }
            None if !self.ann.boxes.is_empty() => {
                self.ann.clipboard = self.ann.boxes.clone();
                let n = self.ann.clipboard.len();
                self.status(ctx, format!("Copied all {n} box{}", if n == 1 { "" } else { "es" }));
            }
            None => {
                self.status(ctx, "No boxes to copy");
                return;
            }
        }
        // egui only sends a Paste event when the system clipboard has text, so we always put
        // the boxes there too, as YOLO lines ("class_id xc yc w h").
        let yolo: Vec<String> = self
            .ann
            .clipboard
            .iter()
            .map(|b| format!("{} {:.6} {:.6} {:.6} {:.6}", b.class_id, b.x_center, b.y_center, b.width, b.height))
            .collect();
        ctx.copy_text(yolo.join("\n"));
    }

    /// Paste REPLACES the current boxes, like the PyQt tool.
    pub fn paste_boxes(&mut self, ctx: &egui::Context) {
        if self.ann.clipboard.is_empty() {
            self.status(ctx, "Clipboard is empty (use Ctrl+C to copy boxes)");
            return;
        }
        // Only paste classes that exist in this batch.
        let valid: HashSet<i64> = self.classes().iter().map(|c| c.id).collect();
        let boxes: Vec<Annotation> = self.ann.clipboard.iter().filter(|b| valid.is_empty() || valid.contains(&b.class_label)).cloned().collect();
        if boxes.is_empty() {
            self.status(ctx, "Copied boxes use classes that are not in this batch");
            return;
        }
        self.push_undo();
        let n = boxes.len();
        self.ann.boxes = boxes;
        self.ann.canvas.selected = None;
        self.mark_changed(ctx);
        self.status(ctx, format!("Pasted {n} box{} (replaced existing)", if n == 1 { "" } else { "es" }));
    }

    /// Save the current image to the local outbox. The sync thread sends it.
    /// `with_time` is true for manual save and navigation, false for auto-save.
    /// The open batch is a classification batch: one class per image, and no boxes.
    pub fn is_classification(&self) -> bool {
        self.list.as_ref().map(|l| l.batch.is_classification()).unwrap_or(false)
            || self.ann.detail.as_ref().map(|d| d.task_type == "classification").unwrap_or(false)
    }

    /// Classification: give the open image the class at `class_idx` (its place in the class
    /// list), then open the next image. `None` clears the class and stays on the image.
    /// The choice goes to the outbox, so it also works offline.
    pub fn classify(&mut self, ctx: &egui::Context, class_idx: Option<usize>) {
        let Some(id) = self.ann.image_id else { return };
        if self.ann.loading {
            return;
        }
        let Some((was_done, old_class)) = self.ann.detail.as_ref().map(|d| (is_done(&d.status), d.class_id)) else { return };
        let class = match class_idx {
            Some(i) => match self.classes().get(i).cloned() {
                Some(c) => Some(c),
                None => return,
            },
            None => None,
        };
        let class_id = class.as_ref().map(|c| c.class_id);
        if class_id.is_none() && old_class.is_none() {
            return;
        }
        let Some(b) = self.backend.clone() else { return };
        self.track_activity();
        let time = if class_id.is_some() && self.ann.active_secs > 0.5 { self.ann.active_secs } else { 0.0 };
        self.ann.active_secs = 0.0;
        {
            let mut ob = b.outbox.lock().unwrap();
            ob.push_classify(id, self.batch_id(), class_id, time);
            if let Some(v) = self.ann.detail.as_ref().map(|d| d.version) {
                ob.note_base(id, v);
            }
        }
        b.kick_sync();

        let mut status = String::new();
        if let Some(d) = self.ann.detail.as_mut() {
            worker::apply_class(d, class_id);
            status = d.status.clone();
        }
        let row_status = status.clone();
        self.update_row(id, |r| {
            r.class_id = class_id;
            r.class_ids = class_id.into_iter().collect();
            r.status = row_status;
        });
        let now_done = is_done(&status);
        if now_done != was_done {
            if let Some(l) = self.list.as_mut() {
                l.completed = (l.completed + if now_done { 1 } else { -1 }).clamp(0, l.total);
            }
        }
        match class {
            Some(c) => {
                self.status(ctx, format!("✔ {}", c.name));
                self.next_image(ctx);
            }
            None => self.status(ctx, "Class cleared"),
        }
    }

    pub fn save_current(&mut self, with_time: bool) -> bool {
        // A classification image has no boxes to save. Its class is saved when it is picked.
        if self.is_classification() {
            return false;
        }
        let Some(id) = self.ann.image_id else { return false };
        let Some(was_done) = self.ann.detail.as_ref().map(|d| is_done(&d.status)) else { return false };
        if self.ann.loading {
            return false;
        }
        self.track_activity();
        let send_time = with_time && self.ann.active_secs > 0.5;
        // Save when there are edits, or to report time spent on an image that was edited earlier.
        if !(self.ann.dirty || (send_time && self.ann.modified_since_open)) {
            return false;
        }
        let Some(b) = self.backend.clone() else { return false };
        // A merge conflict waits for the user's choice. Nothing is saved over it.
        if self.ann.conflict.is_some() {
            return false;
        }
        let boxes = self.save_boxes();
        let time = if send_time { self.ann.active_secs } else { 0.0 };
        // The fingerprint of the server's boxes these edits started from (the save check).
        let base = self.ann.detail.as_ref().and_then(|d| d.boxes_hash.clone());
        // The backend only accepts "annotated" or "being_annotated" here, and keeps "verified" as is.
        b.outbox.lock().unwrap().push_save(id, self.batch_id(), boxes, "annotated".into(), time, base);
        b.kick_sync();
        if send_time {
            self.ann.active_secs = 0.0;
            self.ann.modified_since_open = false;
        }
        self.ann.dirty = false;
        self.ann.autosave_at = None;

        let n =self.ann.boxes.len() as i64;
        if let Some(d) = self.ann.detail.as_mut() {
            if d.status != "verified" && d.status != "skipped" {
                d.status = "annotated".into();
            }
            d.annotations = self.ann.boxes.clone();
        }
        self.update_row(id, |r| {
            if r.status != "verified" && r.status != "skipped" {
                r.status = "annotated".into();
            }
            r.annotation_count = n;
        });
        if !was_done {
            if let Some(l) = self.list.as_mut() {
                l.completed = (l.completed + 1).min(l.total);
            }
        }
        true
    }

    /// Manual save (button / Ctrl+S). Always records the image as annotated, even with no edits,
    /// so an annotator can confirm that the model's boxes are correct.
    pub fn manual_save(&mut self, ctx: &egui::Context) {
        if self.ann.detail.is_none() || self.ann.loading {
            return;
        }
        if self.ann.conflict.is_some() {
            self.status(ctx, "Pick which boxes to keep first (Merge conflict above the image)");
            return;
        }
        self.ann.dirty = true;
        if self.save_current(true) {
            let online = self.is_online();
            self.status(ctx, if online { "Saved" } else { "Saved on this PC (offline). Will sync when the server is back." });
        }
    }

    pub fn rectify(&mut self, ctx: &egui::Context) {
        let Some(id) = self.ann.image_id else { return };
        self.save_current(true);
        if let Some(b) = &self.backend {
            let mut ob = b.outbox.lock().unwrap();
            ob.push_rectify(id, self.batch_id());
            if let Some(v) = self.ann.detail.as_ref().map(|d| d.version) {
                ob.note_base(id, v);
            }
            drop(ob);
            b.kick_sync();
        }
        if let Some(d) = self.ann.detail.as_mut() {
            d.verification_status = "rectified".into();
        }
        self.update_row(id, |r| r.verification_status = "rectified".into());
        self.status(ctx, "Marked as rectified");
    }

    pub fn next_image(&mut self, ctx: &egui::Context) {
        let n = self.page_items().len();
        if self.ann.index + 1 < n {
            self.open_index(ctx, self.ann.index + 1);
        } else if self.list.as_ref().and_then(|l| l.data.as_ref()).map(|d| d.has_next).unwrap_or(false) {
            self.save_current(true);
            // With filters, finished images can drop out of the server's list, so the next
            // images are now on this same page number. Reload it instead of skipping ahead.
            let shifted = self.list.as_ref().map(|l| self.page_items().iter().any(|i| !l.query.matches(i))).unwrap_or(false);
            if shifted {
                let seen: Vec<i64> = self.page_items().iter().map(|i| i.id).collect();
                self.ann.after_page = AfterPage::OpenFirstNew(seen);
            } else {
                if let Some(l) = self.list.as_mut() {
                    l.page += 1;
                }
                self.ann.after_page = AfterPage::OpenFirst;
            }
            self.request_page();
        } else {
            self.status(ctx, "This is the last image");
        }
    }

    pub fn prev_image(&mut self, ctx: &egui::Context) {
        if self.ann.index > 0 {
            self.open_index(ctx, self.ann.index - 1);
        } else if self.list.as_ref().map(|l| l.page > 1).unwrap_or(false) {
            self.save_current(true);
            if let Some(l) = self.list.as_mut() {
                l.page -= 1;
            }
            self.ann.after_page = AfterPage::OpenLast;
            self.request_page();
        } else {
            self.status(ctx, "This is the first image");
        }
    }

    pub fn leave_annotate(&mut self) {
        self.save_current(true);
        self.ann.texture = None;
        self.ann.mem.clear();
        self.ann.image_id = None;
        self.ann.detail = None;
        self.ann.flag_dialog = None;
        self.ann.conflict = None;
        self.ann.ticket_dialog = None;
        self.screen = Screen::Images;
        if let Some(l) = self.list.as_mut() {
            if l.custom.take().is_some() {
                // The page in memory was the review list. Drop it so the table reloads.
                l.data = None;
                l.selected_row = None;
            }
        }
        // Statuses changed while annotating. Reload so the list (and any filter) is correct.
        self.request_page();
        if self.list.as_ref().map(|l| l.tab != BatchTab::Images).unwrap_or(false) {
            self.refresh_tab();
        } else if self.is_online() {
            // Keeps the "Needs fixing" count right.
            self.request_review(ReviewCall::Flagged);
        }
    }

    /// Runs every frame: auto-save timer, offline image retry, toast expiry.
    pub fn tick(&mut self, ctx: &egui::Context) {
        let now = Self::now(ctx);
        // An image that failed only because we were offline: load it again once we are back.
        let offline_miss = self.ann.error.as_deref().map(|e| e.starts_with(worker::OFFLINE_MISS)).unwrap_or(false);
        if self.screen == Screen::Annotate && offline_miss && self.is_online() {
            if let Some(id) = self.ann.image_id {
                if self.ann.inflight.insert(id) {
                    self.ann.error = None;
                    self.ann.loading = true;
                    let batch_id = self.batch_id();
                    if let Some(b) = &self.backend {
                        b.submit(Job::Image { image_id: id, batch_id, prefetch: false }, true);
                    }
                }
            }
        }
        if let Some(t) = self.ann.autosave_at {
            if now >= t && !self.ann.canvas.is_busy() && self.ann.popup.is_none() {
                self.save_current(false);
            } else {
                ctx.request_repaint_after(std::time::Duration::from_secs_f64((t - now).max(0.05)));
            }
        }
        if let Some((_, until, _)) = &self.toast {
            if now > *until {
                self.toast = None;
            } else {
                ctx.request_repaint_after(std::time::Duration::from_secs_f64(until - now));
            }
        }
        if let Some((_, until)) = &self.ann.status_msg {
            if now > *until {
                self.ann.status_msg = None;
            } else {
                ctx.request_repaint_after(std::time::Duration::from_secs_f64(until - now));
            }
        }
    }

    // -----------------------------------------------------------------------
    // Merge conflict: a save was refused because someone else changed the boxes
    // -----------------------------------------------------------------------

    pub fn conflict_count(&self) -> usize {
        self.backend.as_ref().map(|b| b.outbox.lock().unwrap().conflicts.len()).unwrap_or(0)
    }

    fn on_conflict(&mut self, ctx: &egui::Context, image_id: i64) {
        if self.ann.image_id != Some(image_id) || self.screen != Screen::Annotate {
            self.toast(ctx, "Someone else changed the boxes of an image you edited. It is marked in the image list. Open it to pick which boxes to keep.", true);
            return;
        }
        let Some(b) = self.backend.clone() else { return };
        // The user went on drawing while the save was on its way. Those boxes are "mine".
        if self.ann.dirty {
            b.outbox.lock().unwrap().update_conflict_mine(image_id, self.save_boxes());
            self.ann.dirty = false;
            self.ann.autosave_at = None;
        }
        // The open image now shows what the server has. The user's boxes are in the conflict.
        let server = b.outbox.lock().unwrap().conflict_for(image_id).map(|c| c.server.clone());
        if let (Some(s), Some(d)) = (server, self.ann.detail.as_mut()) {
            d.annotations = s.annotations;
            d.boxes_hash = s.boxes_hash;
            d.annotated_by_name = s.annotated_by_name;
        }
        self.load_conflict();
        self.toast(ctx, "Someone else changed the boxes of this image after you opened it. Pick which boxes to keep.", true);
    }

    /// The boxes on the canvas, as a save sends them.
    fn save_boxes(&self) -> Vec<SaveBox> {
        self.ann
            .boxes
            .iter()
            .map(|a| SaveBox { class_label_id: a.class_label, x_center: a.x_center, y_center: a.y_center, width: a.width, height: a.height })
            .collect()
    }

    /// Show the merge conflict of the open image, if it has one.
    fn load_conflict(&mut self) {
        let (Some(id), Some(b)) = (self.ann.image_id, self.backend.clone()) else { return };
        let ob = b.outbox.lock().unwrap();
        let Some(c) = ob.conflict_for(id) else {
            self.ann.conflict = None;
            return;
        };
        let labels = if c.server.class_labels.is_empty() { self.classes().to_vec() } else { c.server.class_labels.clone() };
        let mine = worker::annotations_from_save(c.mine_boxes(), &labels);
        // The open image came from the server after the conflict, or is the server's copy
        // saved with it. Either way it is the newest "theirs" this PC knows.
        let theirs = match self.ann.detail.as_ref().filter(|d| d.id == id) {
            Some(d) => d.annotations.clone(),
            None => c.server.annotations.clone(),
        };
        let who = c.server.annotated_by_name.clone();
        drop(ob);
        self.ann.boxes = mine.clone();
        self.ann.canvas.selected = None;
        self.ann.conflict = Some(ConflictView { mine, theirs, show_mine: true, who });
    }

    /// Switch the canvas between my boxes and the server's boxes.
    pub fn conflict_show(&mut self, mine: bool) {
        let Some(c) = self.ann.conflict.as_mut() else { return };
        c.show_mine = mine;
        self.ann.boxes = if mine { c.mine.clone() } else { c.theirs.clone() };
        self.ann.canvas.selected = None;
    }

    /// The user's answer to a merge conflict.
    /// Mine: send my boxes again, over the server's. Theirs: take the server's boxes and
    /// forget mine. Both: put both sets on the image, to delete the doubles and save.
    pub fn resolve_conflict(&mut self, ctx: &egui::Context, choice: ConflictChoice) {
        let (Some(id), Some(b)) = (self.ann.image_id, self.backend.clone()) else { return };
        let Some(c) = b.outbox.lock().unwrap().take_conflict(id) else {
            self.ann.conflict = None;
            return;
        };
        let view = self.ann.conflict.take();
        let labels = if c.server.class_labels.is_empty() { self.classes().to_vec() } else { c.server.class_labels.clone() };
        let mine = view.as_ref().map(|v| v.mine.clone()).unwrap_or_else(|| worker::annotations_from_save(c.mine_boxes(), &labels));
        let theirs = view.map(|v| v.theirs).unwrap_or_else(|| c.server.annotations.clone());
        // The fingerprint of the newest server boxes this PC knows. A new save builds on them.
        let hash = self.ann.detail.as_ref().and_then(|d| d.boxes_hash.clone()).or(c.server.boxes_hash.clone());
        self.ann.canvas.selected = None;
        match choice {
            ConflictChoice::Theirs => {
                b.outbox.lock().unwrap().drop_save(id);
                self.ann.boxes = theirs.clone();
                self.ann.undo.clear();
                self.ann.redo.clear();
                self.ann.dirty = false;
                self.ann.modified_since_open = false;
                let n = theirs.len() as i64;
                if let Some(d) = self.ann.detail.as_mut() {
                    d.annotations = theirs;
                }
                self.update_row(id, |r| r.annotation_count = n);
                self.status(ctx, "Took the server's boxes");
            }
            ConflictChoice::Both => {
                let mut both = theirs;
                both.extend(mine);
                self.push_undo();
                self.ann.boxes = both;
                self.mark_changed(ctx);
                self.status(ctx, "Both versions are on the image. Delete the doubles, then save.");
            }
            ConflictChoice::Mine => {
                {
                    let mut ob = b.outbox.lock().unwrap();
                    if ob.pending_save(id).is_some() {
                        // A newer save made after the conflict already holds the latest edits.
                        ob.rebase(id, hash.as_deref());
                    } else if let OutboxKind::Save { boxes, status, time_spent, .. } = c.mine.kind {
                        ob.push_save(id, c.mine.batch_id, boxes, status, time_spent, hash);
                    }
                }
                b.kick_sync();
                self.ann.boxes = mine.clone();
                self.ann.ai_edited = true;
                if let Some(d) = self.ann.detail.as_mut() {
                    d.annotations = mine;
                }
                let online = self.is_online();
                self.status(ctx, if online { "Your boxes are sent again" } else { "Your boxes are kept. They are sent when the server is back." });
            }
        }
    }

    // -----------------------------------------------------------------------
    // AI admin
    // -----------------------------------------------------------------------

    /// The AI admin's colours are on the boxes: the user wants them, the AI checked exactly
    /// these boxes, nothing was edited since, and there is no merge conflict.
    pub fn ai_colours(&self) -> bool {
        self.ann.ai_visible
            && !self.ann.ai_edited
            && self.ann.conflict.is_none()
            && self.ann.detail.as_ref().and_then(|d| d.ai.as_ref()).map(|a| a.current && !a.boxes.is_empty()).unwrap_or(false)
    }

    /// Save "I think the AI is wrong" in the outbox. The sync thread sends it.
    pub fn send_ticket(&mut self, ctx: &egui::Context, t: TicketDialog) {
        let (Some(id), Some(b)) = (self.ann.image_id, self.backend.clone()) else { return };
        let reason = t.reason.trim().to_string();
        if reason.is_empty() {
            return;
        }
        b.outbox.lock().unwrap().push_ticket(id, self.batch_id(), t.box_id, t.fix_id, reason);
        b.kick_sync();
        let online = self.is_online();
        self.status(ctx, if online { "Ticket sent. A data admin will look at it." } else { "Ticket saved on this PC. It is sent when the server is back." });
    }

    // -----------------------------------------------------------------------
    // Notifications
    // -----------------------------------------------------------------------

    pub fn unread(&self) -> i64 {
        self.notifications.as_ref().map(|n| n.unread).unwrap_or(0)
    }

    pub fn mark_notifications_read(&mut self, id: Option<i64>) {
        let Some(list) = self.notifications.as_mut() else { return };
        let mut ids = vec![];
        for n in list.results.iter_mut().filter(|n| !n.read && id.map(|i| i == n.id).unwrap_or(true)) {
            n.read = true;
            ids.push(n.id);
        }
        if ids.is_empty() {
            return;
        }
        list.unread = (list.unread - ids.len() as i64).max(0);
        if let Some(b) = &self.backend {
            // An empty list marks all of them on the server.
            b.mark_read(if id.is_some() { ids } else { vec![] });
        }
    }

    /// A click on a notification: mark it read and open its image, if it is in this user's work.
    pub fn open_notification(&mut self, ctx: &egui::Context, n: &Notification) {
        self.mark_notifications_read(Some(n.id));
        let (Some(image), Some(batch)) = (n.image, n.batch) else { return };
        self.open_image_in_batch(ctx, batch, image);
    }

    /// The banner's "Open" button: go to the next image with a merge conflict. The image
    /// on screen is skipped, so a second click moves on to the next one.
    /// The conflicts open as their own short list, like the Flagged tab. The image table may
    /// not hold the image (filters, or the server sorts it onto another page), and then the
    /// app used to open a nearby image without the conflict bar.
    pub fn open_next_conflict(&mut self, ctx: &egui::Context) {
        let Some(b) = self.backend.clone() else { return };
        let current = if self.screen == Screen::Annotate { self.ann.image_id } else { None };
        let next = {
            let ob = b.outbox.lock().unwrap();
            ob.conflicts.iter().find(|c| Some(c.mine.image_id) != current).map(|c| {
                let batch = c.mine.batch_id;
                let items: Vec<ImageListItem> = ob.conflicts.iter().filter(|o| o.mine.batch_id == batch).map(conflict_row).collect();
                (batch, c.mine.image_id, items)
            })
        };
        let Some((batch, image, items)) = next else { return };
        if !self.open_work_batch(ctx, batch) {
            return;
        }
        let index = items.iter().position(|i| i.id == image).unwrap_or(0);
        self.open_review_list(ctx, items, index, "Merge conflicts");
    }

    /// Open one image of a batch on the annotate screen, if the batch is in this user's work.
    fn open_image_in_batch(&mut self, ctx: &egui::Context, batch: i64, image: i64) {
        if !self.open_work_batch(ctx, batch) {
            return;
        }
        if let Some(b) = &self.backend {
            b.store.save_last_image(batch, image, 1);
        }
        if let Some(l) = self.list.as_mut() {
            l.last_image = Some(image);
            l.around = Some(image);
            l.open_after_page = true;
        }
        self.request_page();
    }

    /// Open the image list of a batch from this user's work. False if it is not there.
    fn open_work_batch(&mut self, ctx: &egui::Context, batch: i64) -> bool {
        let mb = if self.is_admin() {
            self.work.batches.as_ref().and_then(|l| l.iter().find(|b| b.id == batch)).map(|b| MyWorkBatch {
                batch: b.clone(),
                total: b.total_images,
                completed: b.annotated_images,
                pending: (b.total_images - b.annotated_images).max(0),
            })
        } else {
            self.work.data.as_ref().and_then(|w| w.batches.iter().find(|b| b.batch.id == batch)).cloned()
        };
        let Some(mb) = mb else {
            self.toast(ctx, "That image is not in your work list.", true);
            return false;
        };
        self.notif_open = false;
        if self.screen == Screen::Annotate {
            self.leave_annotate();
        }
        // The plain list, so the image is surely in it.
        self.queries.remove(&batch);
        if self.is_admin() {
            self.open_admin_batch(&mb.batch);
        } else {
            self.open_batch(&mb);
        }
        true
    }

    // -----------------------------------------------------------------------
    // Settings
    // -----------------------------------------------------------------------

    /// The batches of this user, for Settings: (id, name).
    pub fn my_batches(&self) -> Vec<(i64, String)> {
        if self.is_admin() {
            self.work.batches.as_ref().map(|l| l.iter().map(|b| (b.id, b.name.clone())).collect()).unwrap_or_default()
        } else {
            self.work.data.as_ref().map(|w| w.batches.iter().map(|b| (b.batch.id, b.batch.name.clone())).collect()).unwrap_or_default()
        }
    }

    pub fn open_settings(&mut self) {
        self.settings = Some(SettingsState::default());
        let batches = self.my_batches().into_iter().map(|(id, _)| id).collect();
        if let Some(b) = &self.backend {
            b.submit(Job::DiskUse { batches }, true);
        }
    }

    /// Delete the PC copy of one batch. Changes that are not on the server yet stay.
    pub fn remove_batch_copy(&mut self, batch_id: i64) {
        let batches = self.my_batches().into_iter().map(|(id, _)| id).collect();
        if let Some(s) = self.settings.as_mut() {
            s.disk = None;
            s.confirm_remove = None;
        }
        self.work.offline_counts.insert(batch_id, 0);
        self.work.downloads.remove(&batch_id);
        if let Some(b) = &self.backend {
            b.submit(Job::RemoveBatch { batch_id, batches }, true);
        }
    }
}

/// Set DRISHTI_DEBUG_FPS=1 to print frames per second to stderr. Useful on slow PCs.
fn debug_fps() {
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::sync::OnceLock;
    static ON: OnceLock<bool> = OnceLock::new();
    static FRAMES: AtomicU32 = AtomicU32::new(0);
    static START: OnceLock<std::sync::Mutex<Instant>> = OnceLock::new();
    if !*ON.get_or_init(|| std::env::var_os("DRISHTI_DEBUG_FPS").is_some()) {
        return;
    }
    let n = FRAMES.fetch_add(1, Ordering::Relaxed) + 1;
    let mut s = START.get_or_init(|| std::sync::Mutex::new(Instant::now())).lock().unwrap();
    let el = s.elapsed().as_secs_f64();
    if el >= 1.0 {
        eprintln!("drishti fps: {:.1}", n as f64 / el);
        FRAMES.store(0, Ordering::Relaxed);
        *s = Instant::now();
    }
}

fn load_logo(ctx: &egui::Context) -> Option<egui::TextureHandle> {
    let bytes = include_bytes!("../assets/icon.png");
    let img = image::load_from_memory(bytes).ok()?.to_rgba8();
    let size = [img.width() as usize, img.height() as usize];
    let ci = egui::ColorImage::from_rgba_unmultiplied(size, img.as_raw());
    Some(ctx.load_texture("logo", ci, egui::TextureOptions::LINEAR))
}

impl eframe::App for App {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        debug_fps();
        self.handle_messages(ctx);
        self.tick(ctx);

        // While the app is offline or has unsynced work, poll lightly so the status updates.
        let (pending, _) = self.outbox_counts();
        if self.backend.is_some() && (pending > 0 || !self.is_online()) {
            ctx.request_repaint_after(std::time::Duration::from_secs(2));
        }

        // Before the screens, so the key the user gives to an action does nothing else.
        self.capture_key(ctx);
        self.ui_downtime(ctx);
        self.ui_ribbon(ctx);
        match self.screen {
            Screen::Login => self.ui_login(ctx),
            Screen::Work => self.ui_work(ctx),
            Screen::Images => self.ui_images(ctx),
            Screen::Annotate => self.ui_annotate(ctx),
        }
        self.ui_notifications(ctx);
        self.ui_settings(ctx);
        self.ui_keys_dialog(ctx);
        self.ui_relogin(ctx);
        self.ui_update_popup(ctx);
        self.ui_toast(ctx);
    }

    fn on_exit(&mut self, _gl: Option<&eframe::glow::Context>) {
        // Never lose work on close: save to the outbox on disk. It syncs on next start.
        self.save_current(true);
        if let Some(b) = &self.backend {
            b.shutdown();
        }
    }
}

/// A row for the "Merge conflicts" list, from the server's copy saved with the conflict.
fn conflict_row(c: &ConflictItem) -> ImageListItem {
    let s = &c.server;
    ImageListItem {
        id: c.mine.image_id,
        filename: s.filename.clone(),
        status: s.status.clone(),
        verification_status: s.verification_status.clone(),
        annotated_by_name: s.annotated_by_name.clone(),
        annotation_count: s.annotations.len() as i64,
        width: s.width,
        height: s.height,
        ..Default::default()
    }
}
