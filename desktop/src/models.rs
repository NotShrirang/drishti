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
}

impl Annotation {
    pub fn has_quality_issue(&self) -> bool {
        !self.quality_status.is_empty()
            && self.quality_status != "okay"
            && self.quality_status != "unknown"
    }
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
    /// Presigned R2 URL. Short lived. Never cache it.
    #[serde(default, skip_serializing)]
    pub image_url: Option<String>,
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

/// Human friendly status text used in tables.
pub fn status_text(status: &str) -> &'static str {
    match status {
        "inferred" => "Not started",
        "being_annotated" => "In progress",
        "annotated" => "Annotated",
        "verified" => "Verified",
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
    status == "annotated" || status == "verified"
}
