//! Thin blocking client for the Drishti backend. Annotator endpoints, plus the review
//! endpoints that admins use.
//! All calls run on worker threads, never on the UI thread.

use std::io::Read;
use std::time::Duration;

use serde::de::DeserializeOwned;
use serde_json::{json, Value};

use crate::models::*;

#[derive(Debug, Clone)]
pub enum ApiError {
    /// Server could not be reached (DNS, refused, timeout, TLS). We treat this as "offline".
    Network(String),
    /// Token missing, expired or invalid. User must log in again.
    Unauthorized(String),
    /// Any other HTTP error. The body text is included.
    Http(u16, String),
    /// Response could not be parsed.
    Parse(String),
    /// 409 on a save: someone else changed the boxes after this PC loaded them. Holds the
    /// server's image as it is now.
    Conflict(Box<ImageDetail>),
}

impl ApiError {
    /// The server is not there right now: no connection, or a proxy in front of it (nginx,
    /// Cloudflare) answered for it with a gateway error. That happens during a deploy.
    /// We treat both as "offline" and use what is saved on this PC.
    pub fn is_down(&self) -> bool {
        match self {
            ApiError::Network(_) => true,
            ApiError::Http(code, _) => matches!(code, 502 | 503 | 504 | 520..=527),
            _ => false,
        }
    }
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ApiError::Network(m) => write!(f, "Server not reachable: {m}"),
            ApiError::Unauthorized(m) => write!(f, "Session expired, please log in again ({m})"),
            ApiError::Http(c, m) => write!(f, "Server error {c}: {m}"),
            ApiError::Parse(m) => write!(f, "Bad response from server: {m}"),
            ApiError::Conflict(_) => write!(f, "Someone else changed the boxes of this image"),
        }
    }
}

pub type ApiResult<T> = Result<T, ApiError>;

#[derive(Clone)]
pub struct Api {
    agent: ureq::Agent,
    /// Base URL ending in "/api", without trailing slash.
    base: String,
    token: Option<String>,
}

/// Normalise what the user typed in the server field.
/// "10.0.0.5:8000" -> "http://10.0.0.5:8000/api"
pub fn normalize_base_url(input: &str) -> String {
    let mut s = input.trim().trim_end_matches('/').to_string();
    if s.is_empty() {
        return s;
    }
    if !s.starts_with("http://") && !s.starts_with("https://") {
        s = format!("http://{s}");
    }
    if !s.ends_with("/api") {
        s.push_str("/api");
    }
    s
}

impl Api {
    pub fn new(base: &str, token: Option<String>) -> Self {
        let agent = ureq::AgentBuilder::new()
            .timeout_connect(Duration::from_secs(6))
            .timeout_read(Duration::from_secs(60))
            .timeout_write(Duration::from_secs(30))
            // Presigned R2 redirects must not carry our Bearer token. ureq strips auth headers
            // on redirect by default, which is what we want.
            .redirects(5)
            // The full version, so the server log shows which PCs still run an old build.
            .user_agent(concat!("drishti-desktop/", env!("CARGO_PKG_VERSION")))
            .build();
        Self { agent, base: normalize_base_url(base), token }
    }

    pub fn base(&self) -> &str {
        &self.base
    }

    fn url(&self, path: &str) -> String {
        format!("{}{}", self.base, path)
    }

    fn with_auth(&self, req: ureq::Request) -> ureq::Request {
        // Tells the server that this build can show classification batches. Without it the
        // server hides them, because an older app would open them with the box tools.
        let req = req.set("X-Drishti-Features", "classification");
        match &self.token {
            Some(t) => req.set("Authorization", &format!("Bearer {t}")),
            None => req,
        }
    }

    fn map_err(e: ureq::Error) -> ApiError {
        match e {
            ureq::Error::Status(code, resp) => {
                let body = resp.into_string().unwrap_or_default();
                if code == 409 {
                    // The save check: {"error": "conflict", "server": <image detail>}.
                    if let Ok(v) = serde_json::from_str::<Value>(&body) {
                        if let Some(Ok(d)) = v.get("server").map(|s| serde_json::from_value::<ImageDetail>(s.clone())) {
                            return ApiError::Conflict(Box::new(d));
                        }
                    }
                }
                let msg = extract_error_message(&body);
                if code == 401 {
                    ApiError::Unauthorized(msg)
                } else {
                    ApiError::Http(code, msg)
                }
            }
            ureq::Error::Transport(t) => ApiError::Network(t.to_string()),
        }
    }

    fn get_json<T: DeserializeOwned>(&self, path: &str, query: &[(&str, String)]) -> ApiResult<T> {
        let mut req = self.with_auth(self.agent.get(&self.url(path)));
        for (k, v) in query {
            req = req.query(k, v);
        }
        let resp = req.call().map_err(Self::map_err)?;
        resp.into_json::<T>().map_err(|e| ApiError::Parse(e.to_string()))
    }

    fn post_json<T: DeserializeOwned>(&self, path: &str, body: Value) -> ApiResult<T> {
        let req = self.with_auth(self.agent.post(&self.url(path)));
        let resp = req.send_json(body).map_err(Self::map_err)?;
        resp.into_json::<T>().map_err(|e| ApiError::Parse(e.to_string()))
    }

    // ---------- auth ----------

    pub fn login(&self, username: &str, password: &str) -> ApiResult<LoginResponse> {
        let resp = self
            .agent
            .post(&self.url("/auth/login/"))
            .send_json(json!({ "username": username, "password": password }));
        match resp {
            Ok(r) => r.into_json().map_err(|e| ApiError::Parse(e.to_string())),
            // Login returns 400 with {"non_field_errors": ["Invalid credentials"]}.
            Err(ureq::Error::Status(400, r)) => {
                let body = r.into_string().unwrap_or_default();
                Err(ApiError::Http(400, extract_error_message(&body)))
            }
            Err(e) => Err(Self::map_err(e)),
        }
    }

    pub fn me(&self) -> ApiResult<User> {
        self.get_json("/auth/me/", &[])
    }

    /// The planned server downtime that is coming up or running, if any.
    pub fn downtime(&self) -> ApiResult<Option<Downtime>> {
        self.get_json::<DowntimeResponse>("/downtime/", &[]).map(|r| r.downtime)
    }

    // ---------- work ----------

    pub fn my_work(&self) -> ApiResult<MyWork> {
        self.get_json("/images/my_work/", &[])
    }

    pub fn batch_detail(&self, batch_id: i64) -> ApiResult<BatchDetail> {
        self.get_json(&format!("/batches/{batch_id}/"), &[])
    }

    pub fn batch_images(
        &self,
        batch_id: i64,
        page: i64,
        page_size: i64,
        query: &ImageQuery,
        around: Option<i64>,
    ) -> ApiResult<ImagePage> {
        let mut q = vec![("page", page.to_string()), ("page_size", page_size.to_string())];
        // Skipped images are not part of the work list. They show only when the user
        // picks the "Skipped" status filter. (Annotators never get them from the server.)
        if query.status.as_deref() != Some("skipped") {
            q.push(("exclude_status", "skipped".to_string()));
        }
        // "Give me the page that holds this image." The answer says which page it is.
        // An older server does not know this and answers with the page we asked for.
        if let Some(id) = around {
            q.push(("around", id.to_string()));
        }
        q.extend(query.params());
        self.get_json(&format!("/batches/{batch_id}/images/"), &q)
    }

    pub fn image_detail(&self, image_id: i64) -> ApiResult<ImageDetail> {
        self.get_json(&format!("/images/{image_id}/"), &[])
    }

    /// Download raw image bytes. Uses the presigned R2 URL when we have one (no auth header),
    /// otherwise the authenticated /serve/ endpoint (which may itself redirect to R2).
    pub fn image_bytes(&self, image_id: i64, presigned: Option<&str>) -> ApiResult<Vec<u8>> {
        let resp = match presigned {
            Some(u) if !u.is_empty() => self.agent.get(u).call(),
            _ => self.with_auth(self.agent.get(&self.url(&format!("/images/{image_id}/serve/")))).call(),
        }
        .map_err(Self::map_err)?;
        let mut buf = Vec::with_capacity(512 * 1024);
        resp.into_reader()
            .take(200 * 1024 * 1024)
            .read_to_end(&mut buf)
            .map_err(|e| ApiError::Network(e.to_string()))?;
        Ok(buf)
    }

    pub fn save_annotations(
        &self,
        image_id: i64,
        boxes: &[SaveBox],
        status: &str,
        time_spent_seconds: f64,
        base_hash: Option<&str>,
    ) -> ApiResult<ImageDetail> {
        let mut body = json!({
            "image_id": image_id,
            "annotations": boxes,
            "status": status,
        });
        if time_spent_seconds > 0.0 {
            body["time_spent_seconds"] = json!(time_spent_seconds);
        }
        // The save check. The server answers 409 when its boxes are no longer the ones this
        // save started from. An old server ignores the field.
        if let Some(h) = base_hash.filter(|h| !h.is_empty()) {
            body["base_boxes_hash"] = json!(h);
        }
        self.post_json(&format!("/images/{image_id}/save_annotations/"), body)
    }

    // ---------- AI admin and notifications ----------

    /// What the AI admin thinks of the boxes of one image.
    pub fn ai_overlay(&self, image_id: i64) -> ApiResult<AiOverlay> {
        self.get_json("/ai-admin/overlay/", &[("image", image_id.to_string())])
    }

    /// "I think the AI is wrong": a ticket about one box, or one fix, of an image.
    pub fn ai_ticket(&self, image_id: i64, box_id: Option<i64>, fix_id: Option<i64>, reason: &str) -> ApiResult<Value> {
        let mut body = json!({ "image": image_id, "reason": reason });
        if let Some(b) = box_id {
            body["box"] = json!(b);
        }
        if let Some(f) = fix_id {
            body["fix"] = json!(f);
        }
        self.post_json("/ai-admin/tickets/", body)
    }

    pub fn notifications(&self) -> ApiResult<NotificationList> {
        self.get_json("/notifications/", &[])
    }

    /// Mark notifications as read. Empty `ids` marks all of them.
    pub fn mark_read(&self, ids: &[i64]) -> ApiResult<NotificationList> {
        let body = if ids.is_empty() { json!({ "all": true }) } else { json!({ "ids": ids }) };
        self.post_json("/notifications/", body)
    }

    /// Classification batches: set the one class of an image. `None` clears it.
    pub fn classify(&self, image_id: i64, class_id: Option<i64>, time_spent_seconds: f64) -> ApiResult<ImageDetail> {
        let mut body = json!({});
        if let Some(c) = class_id {
            body["class_id"] = json!(c);
        }
        if time_spent_seconds > 0.0 {
            body["time_spent_seconds"] = json!(time_spent_seconds);
        }
        self.post_json(&format!("/images/{image_id}/classify/"), body)
    }

    pub fn update_status(&self, image_id: i64, status: &str) -> ApiResult<ImageDetail> {
        self.post_json(&format!("/images/{image_id}/update_status/"), json!({ "status": status }))
    }

    /// Admin: mark an image as having nothing to annotate.
    pub fn skip(&self, image_id: i64) -> ApiResult<ImageDetail> {
        self.post_json(&format!("/images/{image_id}/skip/"), json!({}))
    }

    pub fn unskip(&self, image_id: i64) -> ApiResult<ImageDetail> {
        self.post_json(&format!("/images/{image_id}/unskip/"), json!({}))
    }

    pub fn rectify(&self, image_id: i64) -> ApiResult<ImageDetail> {
        self.post_json(&format!("/images/{image_id}/rectify/"), json!({}))
    }

    // ---------- review (admins) ----------

    /// All batches. The backend returns a plain list, or a page if pagination is turned on.
    pub fn batches(&self) -> ApiResult<Vec<BatchSummary>> {
        let v: Value = self.get_json("/batches/", &[])?;
        let list = if v.is_array() { v } else { v.get("results").cloned().unwrap_or(Value::Array(vec![])) };
        serde_json::from_value(list).map_err(|e| ApiError::Parse(e.to_string()))
    }

    pub fn verify(&self, image_id: i64) -> ApiResult<ImageDetail> {
        self.post_json(&format!("/images/{image_id}/verify/"), json!({}))
    }

    pub fn flag(&self, image_id: i64, reason: &str) -> ApiResult<ImageDetail> {
        self.post_json(&format!("/images/{image_id}/flag/"), json!({ "reason": reason }))
    }

    pub fn batch_stats(&self, batch_id: i64) -> ApiResult<BatchStats> {
        self.get_json(&format!("/batches/{batch_id}/stats/"), &[])
    }

    pub fn annotator_qa_stats(&self, batch_id: i64) -> ApiResult<Vec<AnnotatorQa>> {
        let r: AnnotatorQaList = self.get_json(&format!("/batches/{batch_id}/annotator_qa_stats/"), &[])?;
        Ok(r.annotator_stats)
    }

    /// `status`: blurry, pixelated, small_object or None for all. `suppressed`: "true", "false" or "all".
    pub fn quality_issues(&self, batch_id: i64, status: Option<&str>, suppressed: &str) -> ApiResult<Vec<QualityIssue>> {
        let mut q = vec![("suppressed", suppressed.to_string())];
        if let Some(s) = status {
            q.push(("status", s.to_string()));
        }
        let r: QualityIssueList = self.get_json(&format!("/batches/{batch_id}/quality_issues/"), &q)?;
        Ok(r.annotations)
    }

    pub fn suppress_issue(&self, annotation_id: i64, suppress: bool, note: &str) -> ApiResult<Value> {
        self.post_json(&format!("/annotations/{annotation_id}/suppress_issue/"), json!({ "suppress": suppress, "note": note }))
    }

    /// Flagged and rectified images. Annotators only get their own.
    pub fn flagged_images(&self, batch_id: i64) -> ApiResult<Vec<ImageListItem>> {
        let r: FlaggedList = self.get_json(&format!("/batches/{batch_id}/flagged_images/"), &[])?;
        Ok(r.images)
    }

    pub fn all_image_ids(&self, batch_id: i64) -> ApiResult<Vec<i64>> {
        let r: ImageIds = self.get_json(&format!("/batches/{batch_id}/all_image_ids/"), &[])?;
        Ok(r.image_ids)
    }

    /// Run the blur / pixelation / size checks on one image. Same settings as the webapp.
    pub fn validate_image(&self, batch_id: i64, image_id: i64) -> ApiResult<Value> {
        self.post_json(
            &format!("/batches/{batch_id}/validate_image_annotations/"),
            json!({
                "image_id": image_id,
                "blur_threshold": 50.0,
                "pixelation_threshold": 8.0,
                "min_area_ratio": 0.002,
                "class_thresholds": {},
            }),
        )
    }
}

/// Pull a readable message out of a DRF error body.
fn extract_error_message(body: &str) -> String {
    let Ok(v) = serde_json::from_str::<Value>(body) else {
        let t = body.trim();
        return if t.chars().count() > 200 {
            format!("{}...", t.chars().take(200).collect::<String>())
        } else {
            t.to_string()
        };
    };
    for key in ["error", "detail", "message"] {
        if let Some(s) = v.get(key).and_then(|x| x.as_str()) {
            return s.to_string();
        }
    }
    if let Some(arr) = v.get("non_field_errors").and_then(|x| x.as_array()) {
        if let Some(s) = arr.first().and_then(|x| x.as_str()) {
            return s.to_string();
        }
    }
    v.to_string()
}
