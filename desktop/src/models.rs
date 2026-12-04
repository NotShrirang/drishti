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
    pub sort: SortCol,
    pub desc: bool,
}

impl Default for ImageQuery {
    fn default() -> Self {
        Self { status: None, review: None, boxes: None, classes: vec![], quality: None, filename: String::new(), sort: SortCol::Id, desc: false }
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
