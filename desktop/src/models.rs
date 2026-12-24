//! Data types that mirror the Drishti backend serializers (backend/core/serializers.py).
//! Every field is optional or has a default so a backend change does not break the client.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct User {
    pub id: i64,
    #[serde(default)]
    pub username: String,
    #[serde(default)]
    pub first_name: String,
    #[serde(default)]
    pub last_name: String,
    #[serde(default)]
    pub role: String,
    #[serde(default)]
    pub total_annotations: i64,
}

impl User {
    /// Same roles as hasAdminAccess() in the webapp. These users review work.
    pub fn is_admin(&self) -> bool {
        matches!(self.role.as_str(), "super_admin" | "ml_engineer" | "data_admin")
    }

    pub fn display_name(&self) -> String {
        let full = format!("{} {}", self.first_name, self.last_name);
        let full = full.trim();
        if full.is_empty() {
            self.username.clone()
        } else {
            format!("{} ({})", full, self.username)
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct LoginResponse {
    pub token: String,
    pub user: User,
}

/// BatchListSerializer (as nested in /images/my_work/).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct BatchSummary {
    pub id: i64,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub batch_type: String,
    #[serde(default)]
    pub total_images: i64,
    #[serde(default)]
    pub annotated_images: i64,
    #[serde(default)]
    pub verified_images: i64,
    #[serde(default)]
    pub downloaded_at: Option<String>,
    /// Boxes with open quality issues. Only in the admin batch list.
    #[serde(default)]
    pub qa_issues: i64,
    /// The project this batch belongs to. Missing on an old server and in old saved copies.
    #[serde(default)]
    pub project: Option<i64>,
    #[serde(default)]
    pub project_name: Option<String>,
    /// "detection" (boxes) or "classification" (one class per image). Empty on an old
    /// server and in old saved copies, which means detection.
    #[serde(default)]
    pub task_type: String,
}

impl BatchSummary {
    /// Classification batch: each image gets one class, and there are no boxes.
    pub fn is_classification(&self) -> bool {
        self.task_type == "classification"
    }

    /// Batches without a project are shown under one "General" project with key 0.
    pub fn project_key(&self) -> i64 {
        self.project.unwrap_or(0)
    }
}

/// One row of the project list. The app builds it by grouping the loaded batches,
/// so it also works offline from the saved copy.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ProjectRow {
    pub key: i64,
    pub name: String,
    pub batches: usize,
    pub total: i64,
    pub done: i64,
    pub verified: i64,
    /// All batches of a project have the same task type.
    pub classification: bool,
}

/// Group batches into projects, sorted by name. Each item is (batch, total, done).
pub fn project_rows<'a>(items: impl Iterator<Item = (&'a BatchSummary, i64, i64)>) -> Vec<ProjectRow> {
    let mut rows: Vec<ProjectRow> = Vec::new();
    for (b, total, done) in items {
        let key = b.project_key();
        let i = match rows.iter().position(|r| r.key == key) {
            Some(i) => i,
            None => {
                let name = b.project_name.clone().filter(|n| !n.trim().is_empty()).unwrap_or_else(|| "General".into());
                rows.push(ProjectRow { key, name, ..Default::default() });
                rows.len() - 1
            }
        };
        let r = &mut rows[i];
        r.batches += 1;
        r.total += total;
        r.done += done;
        r.verified += b.verified_images;
        r.classification |= b.is_classification();
    }
    rows.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    rows
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct MyWorkBatch {
    pub batch: BatchSummary,
    #[serde(default)]
    pub total: i64,
    #[serde(default)]
    pub pending: i64,
    #[serde(default)]
    pub completed: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct MyWork {
    #[serde(default)]
    pub total_assigned: i64,
    #[serde(default)]
    pub pending: i64,
    #[serde(default)]
    pub completed: i64,
    #[serde(default)]
    pub batches: Vec<MyWorkBatch>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct ClassLabel {
    /// Database primary key. This is what save_annotations expects as class_label_id.
    pub id: i64,
    /// 0-based YOLO class index.
    #[serde(default)]
    pub class_id: i64,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub color: String,
}

/// BatchDetailSerializer. We only need the class labels and a few info fields.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct BatchDetail {
    pub id: i64,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub class_labels: Vec<ClassLabel>,
    #[serde(default)]
    pub batch_type: String,
}

/// ImageListSerializer.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ImageListItem {
    pub id: i64,
    #[serde(default)]
    pub filename: String,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub verification_status: String,
    #[serde(default)]
    pub assigned_to: Option<i64>,
    #[serde(default)]
    pub assigned_to_name: Option<String>,
    #[serde(default)]
    pub annotated_by_name: Option<String>,
    #[serde(default)]
    pub flagged_by_name: Option<String>,
    #[serde(default)]
    pub flagged_at: Option<String>,
    #[serde(default)]
    pub flag_reason: Option<String>,
    #[serde(default)]
    pub annotation_count: i64,
    #[serde(default)]
    pub width: i64,
    #[serde(default)]
    pub height: i64,
    #[serde(default)]
    pub class_ids: Vec<i64>,
    #[serde(default)]
    pub quality_issues: i64,
    /// Classification batches: the class of the image (its class_id). None = no class yet.
    #[serde(default)]
    pub class_id: Option<i64>,
    /// "flagged" or "verified" when the AI admin left the image that way. Empty on an old server.
    #[serde(default)]
    pub ai_tag: String,
    /// "fixed" or "disputed" while an AI fix or a ticket stands. Empty otherwise.
    #[serde(default)]
    pub ai_status: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ImagePage {
    #[serde(default)]
    pub results: Vec<ImageListItem>,
    #[serde(default)]
    pub total_count: i64,
    #[serde(default)]
    pub page: i64,
    #[serde(default)]
    pub page_size: i64,
    #[serde(default)]
    pub has_next: bool,
    #[serde(default)]
    pub has_previous: bool,
}

/// AnnotationSerializer.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Annotation {
    /// Server id. None for boxes drawn on this PC. A save gives every box a new id.
    #[serde(default)]
    pub id: Option<i64>,
    /// class_label primary key.
    pub class_label: i64,
    #[serde(default)]
    pub class_id: i64,
    #[serde(default)]
    pub class_name: String,
    #[serde(default)]
    pub class_color: String,
    pub x_center: f32,
    pub y_center: f32,
    pub width: f32,
    pub height: f32,
    #[serde(default)]
    pub quality_status: String,
    /// An admin looked at the QA issue and said it is fine.
    #[serde(default)]
    pub quality_issue_suppressed: bool,
}

impl Annotation {
    /// An open QA issue: blurry, pixelated or small, and not waved through by an admin.
    pub fn has_quality_issue(&self) -> bool {
        !self.quality_issue_suppressed && is_qa_issue(&self.quality_status)
    }
}

pub fn is_qa_issue(status: &str) -> bool {
    matches!(status, "blurry" | "pixelated" | "small_object")
}

/// Plain words for a QA status, for annotators.
pub fn qa_text(status: &str) -> &'static str {
    match status {
        "blurry" => "blurry",
        "pixelated" => "pixelated",
        "small_object" => "too small",
        "okay" => "okay",
        _ => "not checked",
    }
}

/// What the annotator should do about a QA status.
pub fn qa_hint(status: &str) -> &'static str {
    match status {
        "blurry" => "The object inside this box is blurry. Check the class is right, or remove the box if you can't tell what it is.",
        "pixelated" => "The object inside this box is too low-res to see clearly. Check the class, or remove the box if you can't tell what it is.",
        "small_object" => "This box is very small. Check it fits the object tightly, and that the object is really there.",
        _ => "",
    }
}

// ---------------------------------------------------------------------------
// Review (admin) endpoints
// ---------------------------------------------------------------------------

/// GET /batches/{id}/stats/ (only the parts we show).
#[derive(Debug, Clone, Default, Deserialize)]
pub struct BatchStats {
    #[serde(default)]
    pub status_distribution: std::collections::HashMap<String, i64>,
    #[serde(default)]
    pub class_distribution: Vec<ClassDist>,
    #[serde(default)]
    pub annotator_progress: Vec<AnnotatorProgress>,
    #[serde(default)]
    pub quality_stats: QualityStats,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct ClassDist {
    #[serde(default)]
    pub class_id: i64,
    #[serde(default)]
    pub class_name: String,
    #[serde(default)]
    pub color: String,
    #[serde(default)]
    pub instance_count: i64,
    #[serde(default)]
    pub image_count: i64,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct AnnotatorProgress {
    #[serde(default, rename = "assigned_to__id")]
    pub id: i64,
    #[serde(default, rename = "assigned_to__username")]
    pub username: String,
    #[serde(default)]
    pub total: i64,
    #[serde(default)]
    pub completed: i64,
    #[serde(default)]
    pub verified: i64,
    #[serde(default)]
    pub pending: i64,
    #[serde(default)]
    pub speed: Speed,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Speed {
    #[serde(default)]
    pub avg_seconds_per_frame: f64,
    #[serde(default)]
    pub avg_seconds_per_box: f64,
    #[serde(default)]
    pub total_boxes_created: i64,
    #[serde(default)]
    pub total_time_spent_seconds: f64,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct QualityStats {
    #[serde(default)]
    pub total_annotations: i64,
    #[serde(default)]
    pub issue_rate: f64,
    #[serde(default)]
    pub blurry: i64,
    #[serde(default)]
    pub pixelated: i64,
    #[serde(default)]
    pub small_object: i64,
    #[serde(default)]
    pub okay: i64,
    #[serde(default)]
    pub unknown: i64,
}

/// One row of GET /batches/{id}/annotator_qa_stats/. The "blame" table.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct AnnotatorQa {
    #[serde(default)]
    pub annotator_id: i64,
    #[serde(default)]
    pub annotator_name: String,
    #[serde(default)]
    pub images_count: i64,
    #[serde(default)]
    pub total_annotations: i64,
    #[serde(default)]
    pub okay: i64,
    #[serde(default)]
    pub blurry: i64,
    #[serde(default)]
    pub pixelated: i64,
    #[serde(default)]
    pub small_object: i64,
    #[serde(default)]
    pub issues: i64,
    #[serde(default)]
    pub error_rate: f64,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct AnnotatorQaList {
    #[serde(default)]
    pub annotator_stats: Vec<AnnotatorQa>,
}

/// One box with a QA issue, from GET /batches/{id}/quality_issues/.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct QualityIssue {
    pub id: i64,
    #[serde(default)]
    pub image: i64,
    #[serde(default)]
    pub image_filename: String,
    #[serde(default)]
    pub class_id: i64,
    #[serde(default)]
    pub class_name: String,
    #[serde(default)]
    pub class_color: String,
    #[serde(default)]
    pub quality_status: String,
    #[serde(default)]
    pub quality_score: Option<f64>,
    #[serde(default)]
    pub quality_issue_suppressed: bool,
    #[serde(default)]
    pub quality_suppressed_by_name: Option<String>,
    #[serde(default)]
    pub quality_suppression_note: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct QualityIssueList {
    #[serde(default)]
    pub annotations: Vec<QualityIssue>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct FlaggedList {
    #[serde(default)]
    pub images: Vec<ImageListItem>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct ImageIds {
    #[serde(default)]
    pub image_ids: Vec<i64>,
}

/// ImageDetailSerializer.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ImageDetail {
    pub id: i64,
    #[serde(default)]
    pub filename: String,
    #[serde(default)]
    pub width: i64,
    #[serde(default)]
    pub height: i64,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub verification_status: String,
    #[serde(default)]
    pub assigned_to_name: Option<String>,
    #[serde(default)]
    pub annotated_by_name: Option<String>,
    #[serde(default)]
    pub verified_by_name: Option<String>,
    #[serde(default)]
    pub flagged_by_name: Option<String>,
    #[serde(default)]
    pub rectified_by_name: Option<String>,
    #[serde(default)]
    pub flag_reason: Option<String>,
    #[serde(default)]
    pub batch: i64,
    #[serde(default)]
    pub batch_name: Option<String>,
    #[serde(default)]
    pub annotations: Vec<Annotation>,
    #[serde(default)]
    pub class_labels: Vec<ClassLabel>,
    #[serde(default)]
    pub annotated_at: Option<String>,
    #[serde(default)]
    pub flagged_at: Option<String>,
    /// "classification" when the image takes one class and no boxes.
    #[serde(default)]
    pub task_type: String,
    /// Classification: the class of the image (its class_id). None = no class yet.
    #[serde(default)]
    pub class_id: Option<i64>,
    /// Presigned R2 URL. Short lived. Never cache it.
    #[serde(default, skip_serializing)]
    pub image_url: Option<String>,
    /// A fingerprint of the boxes on the server. Sent back with a save as "base_boxes_hash",
    /// so the server can refuse a save when someone else changed the boxes since.
    /// None on an old server: then saves are not checked.
    #[serde(default)]
    pub boxes_hash: Option<String>,
    /// Goes up with every change on the server. Sent back with a change, so the server can
    /// refuse it when someone else changed the image after this PC loaded it. 0 on an old
    /// server.
    #[serde(default)]
    pub version: i64,
    /// Set when the AI admin verified or flagged this image.
    #[serde(default)]
    pub ai_review: Option<AiReview>,
    /// "fixed" or "disputed" while an AI fix or a ticket stands. Empty otherwise.
    #[serde(default)]
    pub ai_status: String,
    /// What the AI admin thinks of each box (GET /ai-admin/overlay/). Not part of the
    /// server's image. The app keeps it here so it is saved with the image and shows offline.
    #[serde(default)]
    pub ai: Option<AiOverlay>,
}

impl ImageDetail {
    /// The AI admin has a result for this image that the annotator may see. Only then the
    /// app asks for the overlay. An old server sends none of these fields.
    pub fn has_ai_result(&self) -> bool {
        self.ai_review.is_some() || !self.ai_status.is_empty()
    }

    /// Who flagged the image, in words. The AI admin flags like a person does.
    pub fn flagged_by_text(&self) -> String {
        let by_ai = self.ai_review.as_ref().map(|r| r.label.starts_with("Flagged")).unwrap_or(false) || self.ai.as_ref().map(|a| a.tag == "flagged").unwrap_or(false);
        if by_ai {
            "the AI admin".into()
        } else {
            self.flagged_by_name.clone().filter(|s| !s.is_empty()).unwrap_or_else(|| "a reviewer".into())
        }
    }
}

/// ImageDetailSerializer.ai_review: what the AI admin did to the image.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct AiReview {
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub verdict: String,
    #[serde(default)]
    pub reason: String,
}

/// GET /ai-admin/overlay/?image=<id>. See backend/core/ai_admin/review.py `overlay()`.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct AiOverlay {
    /// "flagged", "verified" or "".
    pub tag: String,
    /// "", "fixed" or "disputed".
    pub ai_status: String,
    pub decision: Option<i64>,
    pub verdict: String,
    pub reason: String,
    pub summary: String,
    /// False when the boxes changed after the AI admin checked the image. Then the colours
    /// would point at the wrong boxes, so they are not shown.
    pub current: bool,
    pub can_ticket: bool,
    pub boxes: Vec<AiBox>,
    pub fixes: Vec<AiFix>,
    pub tickets: Vec<AiTicket>,
    pub missed: Vec<AiMissed>,
}

impl AiOverlay {
    /// Nothing to show: no result and no tickets.
    pub fn is_empty(&self) -> bool {
        self.decision.is_none() && self.tickets.is_empty() && self.tag.is_empty() && self.ai_status.is_empty()
    }

    /// The words for the tag, or "".
    pub fn tag_text(&self) -> &'static str {
        let t = if self.tag.is_empty() { self.ai_status.as_str() } else { self.tag.as_str() };
        match t {
            "flagged" => "Flagged by the AI admin",
            "verified" => "Verified by the AI admin",
            "fixed" => "Fixed by the AI admin",
            "disputed" => "Disputed: a ticket is open",
            _ => "",
        }
    }

    pub fn box_by_id(&self, id: Option<i64>) -> Option<&AiBox> {
        let id = id?;
        self.boxes.iter().find(|b| b.id == id)
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct AiBox {
    /// The annotation id of the box on the server.
    pub id: i64,
    pub number: i64,
    pub class_name: String,
    pub verdict: String,
    pub verdict_text: String,
    pub note: String,
    pub suggested_class: String,
    /// "good", "wrong", "unsure" or "" (no result for this box).
    pub state: String,
    pub ignored: bool,
    /// Set when the AI admin already changed this box.
    pub fixed: Option<AiFixed>,
}

impl AiBox {
    /// The colour group. An ignored result counts as good, a "not sure" verdict as unsure.
    pub fn shown_state(&self) -> &str {
        if self.ignored {
            "good"
        } else if self.state.is_empty() && self.verdict == "unsure" {
            "unsure"
        } else {
            &self.state
        }
    }

    /// The few words written next to the class name on the image.
    pub fn tag(&self) -> String {
        if self.fixed.is_some() {
            return "fixed".into();
        }
        if self.ignored {
            return "ignored".into();
        }
        match self.verdict.as_str() {
            "wrong_class" if !self.suggested_class.is_empty() => format!("should be {}", self.suggested_class),
            "wrong_class" => "wrong class".into(),
            "not_an_object" => "not an object".into(),
            "bad_box" => "bad box".into(),
            "unsure" => "not sure".into(),
            _ => String::new(),
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct AiFixed {
    pub id: i64,
    pub from: String,
    pub to: String,
}

/// A change the AI admin made to the boxes.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct AiFix {
    pub id: i64,
    /// "class" or "delete".
    pub kind: String,
    pub from: String,
    pub to: String,
    pub note: String,
}

/// An annotator's complaint that the AI admin got something wrong.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct AiTicket {
    pub id: i64,
    pub raised_by: String,
    pub reason: String,
    pub status: String,
    pub note: String,
}

impl AiTicket {
    pub fn status_text(&self) -> &str {
        match self.status.as_str() {
            "open" => "open",
            "annotator_right" => "you were right",
            "ai_right" => "the AI admin was right",
            s => s,
        }
    }
}

/// An object the AI admin thinks has no box.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct AiMissed {
    pub class_name: String,
    #[serde(rename = "where")]
    pub place: String,
}

/// One message of GET /notifications/.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Notification {
    pub id: i64,
    /// ai_fix, ticket_raised, ticket_resolved, training_done, training_failed.
    pub kind: String,
    pub text: String,
    pub image: Option<i64>,
    pub batch: Option<i64>,
    pub read: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct NotificationList {
    pub unread: i64,
    pub results: Vec<Notification>,
}

/// One box in the body of POST /images/{id}/save_annotations/.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SaveBox {
    pub class_label_id: i64,
    pub x_center: f32,
    pub y_center: f32,
    pub width: f32,
    pub height: f32,
}

/// Columns of the image table that can be sorted. Same names as the backend `ordering` keys.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SortCol {
    Id,
    Filename,
    Status,
    Review,
    Boxes,
    Classes,
    Size,
    AnnotatedBy,
    Quality,
    FlagReason,
}

impl SortCol {
    pub fn key(self) -> &'static str {
        match self {
            SortCol::Id => "id",
            SortCol::Filename => "filename",
            SortCol::Status => "status",
            SortCol::Review => "review",
            SortCol::Boxes => "boxes",
            SortCol::Classes => "classes",
            SortCol::Size => "size",
            SortCol::AnnotatedBy => "annotated_by",
            SortCol::Quality => "quality",
            SortCol::FlagReason => "flag_reason",
        }
    }
}

/// Filters and sort order of the image list. Sent to the server as query params, and also
/// used to build a page from the offline copy when the server is not reachable.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ImageQuery {
    pub status: Option<String>,
    pub review: Option<String>,
    /// "0", "1-5", "6-10", "11-20" or "21+".
    pub boxes: Option<String>,
    /// YOLO class indexes (ClassLabel.class_id). An image matches if it has any of them.
    pub classes: Vec<i64>,
    /// "issues" or "okay".
    pub quality: Option<String>,
    pub filename: String,
    /// Admins only: images assigned to this user id.
    pub assigned_to: Option<i64>,
    pub sort: SortCol,
    pub desc: bool,
}

impl Default for ImageQuery {
    fn default() -> Self {
        Self {
            status: None,
            review: None,
            boxes: None,
            classes: vec![],
            quality: None,
            filename: String::new(),
            assigned_to: None,
            sort: SortCol::Id,
            desc: false,
        }
    }
}

impl ImageQuery {
    pub fn is_default(&self) -> bool {
        *self == Self::default()
    }

    /// True when any filter is set. Sorting does not count.
    pub fn has_filters(&self) -> bool {
        let d = Self::default();
        Self { sort: d.sort, desc: d.desc, ..self.clone() } != d
    }

    pub fn clear_filters(&mut self) {
        *self = Self { sort: self.sort, desc: self.desc, ..Self::default() };
    }

    pub fn params(&self) -> Vec<(&'static str, String)> {
        let mut q = vec![];
        if let Some(s) = &self.status {
            q.push(("status", s.clone()));
        }
        if let Some(s) = &self.review {
            q.push(("review", s.clone()));
        }
        if let Some(s) = &self.boxes {
            q.push(("annotation_count", s.clone()));
        }
        if !self.classes.is_empty() {
            q.push(("class_ids", self.classes.iter().map(|c| c.to_string()).collect::<Vec<_>>().join(",")));
        }
        if let Some(s) = &self.quality {
            q.push(("quality", s.clone()));
        }
        let f = self.filename.trim();
        if !f.is_empty() {
            q.push(("filename", f.to_string()));
        }
        if let Some(a) = self.assigned_to {
            q.push(("assigned_to", a.to_string()));
        }
        if self.sort != SortCol::Id || self.desc {
            q.push(("ordering", format!("{}{}", if self.desc { "-" } else { "" }, self.sort.key())));
        }
        q
    }

    /// Short text for the offline page file name. "all" for the default list, so pages saved
    /// by older versions are still found.
    pub fn cache_key(&self) -> String {
        if self.is_default() {
            return "all".into();
        }
        // FNV-1a of the params. Keeps file names short whatever the filename filter is.
        let text: String = self.params().iter().map(|(k, v)| format!("{k}={v}&")).collect();
        let mut h: u64 = 0xcbf29ce484222325;
        for b in text.bytes() {
            h ^= b as u64;
            h = h.wrapping_mul(0x100000001b3);
        }
        format!("q{h:016x}")
    }

    /// Same rules as the backend filters. Used offline and to see if an image left the list.
    pub fn matches(&self, it: &ImageListItem) -> bool {
        if self.status.as_ref().is_some_and(|s| *s != it.status) {
            return false;
        }
        // Skipped images show only with the "Skipped" status filter.
        if it.status == "skipped" && self.status.as_deref() != Some("skipped") {
            return false;
        }
        if let Some(r) = &self.review {
            let v = if it.verification_status.is_empty() { "pending" } else { it.verification_status.as_str() };
            if r != v {
                return false;
            }
        }
        if let Some(b) = &self.boxes {
            let n = it.annotation_count;
            let ok = match b.as_str() {
                "0" => n == 0,
                "1-5" => (1..=5).contains(&n),
                "6-10" => (6..=10).contains(&n),
                "11-20" => (11..=20).contains(&n),
                "21+" => n >= 21,
                _ => true,
            };
            if !ok {
                return false;
            }
        }
        if !self.classes.is_empty() && !it.class_ids.iter().any(|c| self.classes.contains(c)) {
            return false;
        }
        match self.quality.as_deref() {
            Some("issues") if it.quality_issues == 0 => return false,
            Some("okay") if it.quality_issues > 0 => return false,
            _ => {}
        }
        let f = self.filename.trim().to_lowercase();
        if !f.is_empty() && !it.filename.to_lowercase().contains(&f) {
            return false;
        }
        if self.assigned_to.is_some() && self.assigned_to != it.assigned_to {
            return false;
        }
        true
    }

    /// Sort like the backend does. `class_name` turns a class index into its name.
    pub fn sort_items(&self, items: &mut [ImageListItem], class_name: impl Fn(i64) -> String) {
        use std::cmp::Ordering;
        let first_class = |it: &ImageListItem| it.class_ids.iter().map(|c| class_name(*c)).min();
        items.sort_by(|a, b| {
            let o = match self.sort {
                SortCol::Id => Ordering::Equal,
                SortCol::Filename => a.filename.cmp(&b.filename),
                SortCol::Status => a.status.cmp(&b.status),
                SortCol::Review => a.verification_status.cmp(&b.verification_status),
                SortCol::Boxes => a.annotation_count.cmp(&b.annotation_count),
                SortCol::Classes => cmp_nulls_last(first_class(a), first_class(b), self.desc),
                SortCol::Size => (a.width * a.height).cmp(&(b.width * b.height)),
                SortCol::AnnotatedBy => cmp_nulls_last(a.annotated_by_name.clone(), b.annotated_by_name.clone(), self.desc),
                SortCol::Quality => a.quality_issues.cmp(&b.quality_issues),
                SortCol::FlagReason => a.flag_reason.clone().unwrap_or_default().cmp(&b.flag_reason.clone().unwrap_or_default()),
            };
            let o = o.then(a.id.cmp(&b.id));
            if self.desc {
                o.reverse()
            } else {
                o
            }
        });
    }
}

/// Compare two optional values so that missing ones end up last after the caller reverses
/// the result for a descending sort.
fn cmp_nulls_last<T: Ord>(a: Option<T>, b: Option<T>, desc: bool) -> std::cmp::Ordering {
    use std::cmp::Ordering;
    let last = if desc { Ordering::Less } else { Ordering::Greater };
    match (a, b) {
        (Some(a), Some(b)) => a.cmp(&b),
        (None, None) => Ordering::Equal,
        (None, _) => last,
        (_, None) => last.reverse(),
    }
}

/// Human friendly status text used in tables.
pub fn status_text(status: &str) -> &'static str {
    match status {
        "inferred" => "Not started",
        "being_annotated" => "In progress",
        "annotated" => "Annotated",
        "verified" => "Verified",
        "skipped" => "Skipped",
        _ => "Unknown",
    }
}

pub fn review_text(v: &str) -> &'static str {
    match v {
        "pending" | "" => "-",
        "verified" => "Verified",
        "flagged" => "FLAGGED",
        "rectified" => "Rectified",
        _ => "-",
    }
}

pub fn is_done(status: &str) -> bool {
    status == "annotated" || status == "verified" || status == "skipped"
}

/// A planned stop of the server (GET /api/downtime/). The times are seconds counted by the
/// server at the moment it answered, so a wrong clock on this PC does not matter.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct Downtime {
    pub id: i64,
    /// Seconds until the server stops. Negative once it has started.
    #[serde(default)]
    pub starts_in: f64,
    /// Seconds until the server should be back.
    #[serde(default)]
    pub ends_in: f64,
    #[serde(default)]
    pub expected_minutes: i64,
    /// What is new after the stop. One point per line.
    #[serde(default)]
    pub notes: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct DowntimeResponse {
    #[serde(default)]
    pub downtime: Option<Downtime>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn batches_group_into_projects() {
        // The second batch is from an old server or an old saved copy: no project fields.
        let list: Vec<BatchSummary> = serde_json::from_str(
            r#"[
                {"id": 1, "name": "A", "project": 7, "project_name": "Roads", "total_images": 10, "annotated_images": 4, "verified_images": 1},
                {"id": 2, "name": "B", "total_images": 5, "annotated_images": 5},
                {"id": 3, "name": "C", "project": 7, "project_name": "Roads", "total_images": 20, "annotated_images": 6, "verified_images": 2}
            ]"#,
        )
        .unwrap();
        let rows = project_rows(list.iter().map(|b| (b, b.total_images, b.annotated_images)));
        assert_eq!(
            rows,
            vec![
                ProjectRow { key: 0, name: "General".into(), batches: 1, total: 5, done: 5, verified: 0, classification: false },
                ProjectRow { key: 7, name: "Roads".into(), batches: 2, total: 30, done: 10, verified: 3, classification: false },
            ]
        );
    }

    #[test]
    fn ai_overlay_reads_the_server_answer() {
        // Shaped like backend/core/ai_admin/review.py overlay(), with fields the app ignores.
        let o: AiOverlay = serde_json::from_str(
            r#"{"tag": "flagged", "ai_status": "", "decision": 12, "verdict": "flagged", "reason": "Two boxes are wrong.",
                "mode": "live", "applied": true, "current": true, "can_ticket": true, "can_decide": false, "summary": "",
                "boxes": [
                  {"id": 101, "number": 1, "class_name": "bus", "corners": [0.1, 0.1, 0.2, 0.2], "verdict": "wrong_class",
                   "state": "wrong", "note": "It is a person.", "suggested_class": "person", "fix": "class", "fixed": null,
                   "ignored": false, "verdict_text": "Wrong class"},
                  {"id": 102, "number": 2, "class_name": "car", "verdict": "correct", "state": "good", "fixed": null, "ignored": false},
                  {"id": 103, "number": 3, "class_name": "car", "verdict": "", "state": "", "ignored": false},
                  {"id": 104, "number": 4, "class_name": "car", "verdict": "unsure", "state": "", "ignored": false},
                  {"id": 105, "number": 5, "class_name": "dog", "verdict": "correct", "state": "good",
                   "fixed": {"id": 9, "from": "cat", "to": "dog"}, "ignored": false}
                ],
                "fixes": [{"id": 9, "kind": "class", "annotation": 105, "from": "cat", "to": "dog", "corners": [0, 0, 1, 1], "note": ""}],
                "tickets": [{"id": 1, "raised_by": "ann", "reason": "no", "status": "open", "note": "", "box": {}}],
                "missed": [{"class_name": "person", "where": "on the left"}]}"#,
        )
        .unwrap();
        assert_eq!(o.tag_text(), "Flagged by the AI admin");
        assert_eq!(o.box_by_id(Some(101)).unwrap().tag(), "should be person");
        let states: Vec<&str> = o.boxes.iter().map(|b| b.shown_state()).collect();
        assert_eq!(states, ["wrong", "good", "", "unsure", "good"]);
        assert_eq!(o.boxes[4].tag(), "fixed");
        assert_eq!(o.missed[0].place, "on the left");
        assert!(!o.is_empty());
        assert!(o.box_by_id(None).is_none());
    }

    #[test]
    fn image_detail_from_an_old_server_has_no_ai_and_no_hash() {
        let d: ImageDetail = serde_json::from_str(r#"{"id": 3, "annotations": []}"#).unwrap();
        assert!(!d.has_ai_result());
        assert!(d.boxes_hash.is_none());
        let d: ImageDetail = serde_json::from_str(r#"{"id": 3, "ai_status": "fixed", "boxes_hash": "abc", "ai_review": null}"#).unwrap();
        assert!(d.has_ai_result());
        assert_eq!(d.boxes_hash.as_deref(), Some("abc"));
    }
}
