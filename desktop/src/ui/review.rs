//! Review tabs of a batch: Stats (with the per-annotator QA table), QA Issues, and Flagged.
//! Annotators only get the Flagged tab, shown as "Needs fixing".

use std::sync::atomic::Ordering;

use eframe::egui::{self, RichText};
use egui_extras::{Column, TableBuilder};

use super::*;
use crate::app::{parse_color, App, BatchTab};
use crate::models::*;
use crate::worker::ReviewCall;

/// Colours of the QA kinds. Same as the webapp.
pub const QA_BLURRY: Color32 = Color32::from_rgb(0xf5, 0x9e, 0x0b);
pub const QA_PIXELATED: Color32 = Color32::from_rgb(0xf9, 0x73, 0x16);
pub const QA_SMALL: Color32 = Color32::from_rgb(0xef, 0x44, 0x44);

pub fn qa_color(status: &str) -> Color32 {
    match status {
        "blurry" => QA_BLURRY,
        "pixelated" => QA_PIXELATED,
        "small_object" => QA_SMALL,
        _ => MUTED,
    }
}

/// Error rate colours from the webapp: 0 green, under 5 yellow, under 15 orange, else red.
fn rate_color(r: f64) -> Color32 {
    if r <= 0.0 {
        EMERALD
    } else if r < 5.0 {
        AMBER
    } else if r < 15.0 {
        ORANGE
    } else {
        RED
    }
}

fn secs_text(s: f64) -> String {
    if s <= 0.0 {
        "-".into()
    } else if s < 60.0 {
        format!("{s:.1}s")
    } else if s < 3600.0 {
        format!("{:.0}m", s / 60.0)
    } else {
        format!("{:.1}h", s / 3600.0)
    }
}

const ISSUE_KINDS: [(Option<&str>, &str); 4] = [(None, "All kinds"), (Some("blurry"), "Blurry"), (Some("pixelated"), "Pixelated"), (Some("small_object"), "Too small")];
const ISSUE_STATES: [(&str, &str); 3] = [("false", "Open"), ("true", "Marked okay"), ("all", "All")];

enum Act {
    None,
    OpenFlagged(usize),
    OpenIssue(i64),
    ShowIssuesOf(i64),
    Validate,
    StopValidate,
    Suppress(i64),
    Unsuppress(i64),
    IssueFilter(Option<String>, String),
}

impl App {
    pub fn ui_review_tab(&mut self, ctx: &egui::Context) {
        let Some(tab) = self.list.as_ref().map(|l| l.tab) else { return };
        let mut act = Act::None;
        egui::CentralPanel::default().show(ctx, |ui| {
            if !self.is_online() {
                ui.colored_label(AMBER, "You are offline. This tab needs the server.");
                ui.add_space(4.0);
            }
            match tab {
                BatchTab::Stats => self.ui_stats(ui, &mut act),
                BatchTab::Issues => self.ui_issues(ui, &mut act),
                BatchTab::Flagged => self.ui_flagged(ui, &mut act),
                BatchTab::Images => {}
            }
        });
        self.ui_review_dialogs(ctx);

        match act {
            Act::None => {}
            Act::OpenFlagged(i) => {
                let items = match self.list.as_ref().and_then(|l| l.review.flagged.as_ref()) {
                    Some(Ok(v)) => v.clone(),
                    _ => return,
                };
                let label = if self.is_admin() { "Flagged" } else { "Needs fixing" };
                self.open_review_list(ctx, items, i, label);
            }
            Act::OpenIssue(image_id) => {
                // One row per image, in the order of the issue list.
                let issues = match self.list.as_ref().and_then(|l| l.review.issues.as_ref()) {
                    Some(Ok(v)) => v.clone(),
                    _ => return,
                };
                let mut items: Vec<ImageListItem> = vec![];
                for q in &issues {
                    match items.iter_mut().find(|i| i.id == q.image) {
                        Some(it) => it.quality_issues += 1,
                        None => items.push(ImageListItem { id: q.image, filename: q.image_filename.clone(), quality_issues: 1, ..Default::default() }),
                    }
                }
                let i = items.iter().position(|it| it.id == image_id).unwrap_or(0);
                self.open_review_list(ctx, items, i, "QA Issues");
            }
            Act::ShowIssuesOf(user) => {
                if let Some(l) = self.list.as_mut() {
                    let mut q = ImageQuery { assigned_to: Some(user), quality: Some("issues".into()), ..Default::default() };
                    q.sort = l.query.sort;
                    q.desc = l.query.desc;
                    l.search_text.clear();
                    l.query = q;
                    l.page = 1;
                    l.selected_row = None;
                }
                self.set_tab(BatchTab::Images);
            }
            Act::Validate => {
                if let Some(l) = self.list.as_mut() {
                    l.review.confirm_validate = true;
                }
            }
            Act::StopValidate => {
                if let Some(b) = &self.backend {
                    b.cancel_validate.store(true, Ordering::Relaxed);
                }
            }
            Act::Suppress(id) => {
                if let Some(l) = self.list.as_mut() {
                    l.review.suppress_dialog = Some((id, String::new()));
                }
            }
            Act::Unsuppress(id) => self.request_review(ReviewCall::Suppress { annotation_id: id, suppress: false, note: String::new() }),
            Act::IssueFilter(status, suppressed) => {
                if let Some(l) = self.list.as_mut() {
                    l.review.issue_status = status;
                    l.review.issue_suppressed = suppressed;
                    l.review.issues = None;
                }
                let c = self.issues_call();
                self.request_review(c);
            }
        }
    }

    // -----------------------------------------------------------------------
    // Stats
    // -----------------------------------------------------------------------

    fn ui_stats(&mut self, ui: &mut egui::Ui, act: &mut Act) {
        let Some(l) = self.list.as_ref() else { return };
        let batch_id = l.batch.id;

        // ---------- quality check ----------
        let running = self.backend.as_ref().map(|b| b.validating.load(Ordering::Relaxed)).unwrap_or(false);
        let prog = self.work.validate.get(&batch_id).cloned();
        ui.horizontal(|ui| {
            match &prog {
                Some((done, total, issues, false, _)) if running => {
                    let pct = if *total > 0 { *done as f32 / *total as f32 } else { 0.0 };
                    ui.label(RichText::new("Checking quality").strong());
                    ui.add(egui::ProgressBar::new(pct).desired_width(260.0).text(format!("{done}/{total} images  ·  {issues} problem boxes")));
                    if ui.button("✖ Stop").clicked() {
                        *act = Act::StopValidate;
                    }
                }
                _ => {
                    let b = ui
                        .add_enabled(!running && self.is_online(), egui::Button::new("🔍 Check quality"))
                        .on_hover_text("Run the blur, pixelation and size checks on every box in this batch. Same as \"Validate\" in the webapp.");
                    if b.clicked() {
                        *act = Act::Validate;
                    }
                    if running {
                        ui.label(RichText::new("A check is running on another batch").color(MUTED));
                    }
                }
            }
        });
        ui.add_space(6.0);

        let r = &l.review;
        let (stats, qa) = match &r.stats {
            None => {
                ui.horizontal(|ui| {
                    ui.spinner();
                    ui.label(RichText::new("Loading stats. This can take a while on big batches.").color(MUTED));
                });
                return;
            }
            Some(Err(e)) => {
                ui.colored_label(RED, format!("Could not load stats: {e}"));
                return;
            }
            Some(Ok((s, qa))) => (s, qa),
        };

        egui::ScrollArea::vertical().auto_shrink([false, false]).show(ui, |ui| {
            // ---------- summary ----------
            let st = &stats.status_distribution;
            let g = |k: &str| st.get(k).copied().unwrap_or(0);
            ui.horizontal_wrapped(|ui| {
                ui.label(RichText::new("Images:").strong());
                ui.colored_label(MUTED, format!("Not started {}", g("inferred")));
                ui.separator();
                ui.colored_label(AMBER, format!("In progress {}", g("being_annotated")));
                ui.separator();
                ui.colored_label(EMERALD, format!("Annotated {}", g("annotated")));
                ui.separator();
                ui.colored_label(VIOLET, format!("Verified {}", g("verified")));
                ui.separator();
                ui.colored_label(BLUE_INFO, format!("Skipped {}", g("skipped")));
            });
            let q = &stats.quality_stats;
            ui.horizontal_wrapped(|ui| {
                ui.label(RichText::new("Boxes:").strong());
                ui.label(format!("{} total", q.total_annotations));
                ui.separator();
                ui.colored_label(EMERALD, format!("Okay {}", q.okay));
                ui.separator();
                ui.colored_label(QA_BLURRY, format!("Blurry {}", q.blurry));
                ui.separator();
                ui.colored_label(QA_PIXELATED, format!("Pixelated {}", q.pixelated));
                ui.separator();
                ui.colored_label(QA_SMALL, format!("Too small {}", q.small_object));
                ui.separator();
                ui.colored_label(MUTED, format!("Not checked {}", q.unknown));
                ui.separator();
                ui.colored_label(rate_color(q.issue_rate), RichText::new(format!("Issue rate {:.1}%", q.issue_rate)).strong());
            });
            ui.add_space(10.0);

            // ---------- QA blame table ----------
            ui.label(RichText::new("Annotator QA performance").size(16.0).strong());
            ui.label(RichText::new("Who made the boxes with quality problems. Worst first. Click \"Show\" to see their problem images.").color(MUTED));
            match qa {
                Err(e) => {
                    ui.colored_label(RED, format!("Could not load: {e}"));
                }
                Ok(rows) if rows.is_empty() => {
                    ui.label(RichText::new("No images are assigned in this batch yet.").color(MUTED));
                }
                Ok(rows) => {
                    ui.push_id("qa_table", |ui| {
                        TableBuilder::new(ui)
                            .striped(true)
                            .vscroll(false)
                            .cell_layout(egui::Layout::left_to_right(egui::Align::Center))
                            .column(Column::initial(200.0).clip(true))
                            .columns(Column::exact(70.0), 7)
                            .column(Column::exact(90.0))
                            .column(Column::exact(70.0))
                            .header(24.0, |mut h| {
                                for t in ["Annotator", "Images", "Boxes", "Okay", "Blurry", "Pixelated", "Small", "Issues", "Error rate", ""] {
                                    h.col(|ui| {
                                        ui.strong(t);
                                    });
                                }
                            })
                            .body(|body| {
                                body.rows(24.0, rows.len(), |mut row| {
                                    let a = &rows[row.index()];
                                    row.col(|ui| {
                                        ui.label(RichText::new(&a.annotator_name).strong());
                                    });
                                    row.col(|ui| {
                                        ui.label(a.images_count.to_string());
                                    });
                                    row.col(|ui| {
                                        ui.label(a.total_annotations.to_string());
                                    });
                                    row.col(|ui| {
                                        ui.colored_label(EMERALD, a.okay.to_string());
                                    });
                                    row.col(|ui| {
                                        ui.colored_label(if a.blurry > 0 { QA_BLURRY } else { MUTED }, a.blurry.to_string());
                                    });
                                    row.col(|ui| {
                                        ui.colored_label(if a.pixelated > 0 { QA_PIXELATED } else { MUTED }, a.pixelated.to_string());
                                    });
                                    row.col(|ui| {
                                        ui.colored_label(if a.small_object > 0 { QA_SMALL } else { MUTED }, a.small_object.to_string());
                                    });
                                    row.col(|ui| {
                                        ui.label(RichText::new(a.issues.to_string()).strong());
                                    });
                                    row.col(|ui| {
                                        ui.label(RichText::new(format!("{:.1}%", a.error_rate)).color(rate_color(a.error_rate)).strong());
                                    });
                                    row.col(|ui| {
                                        if ui.add_enabled(a.issues > 0, egui::Button::new("Show").small()).on_hover_text("Open the Images tab with this person's images that have issues").clicked() {
                                            *act = Act::ShowIssuesOf(a.annotator_id);
                                        }
                                    });
                                });
                            });
                    });
                }
            }
            ui.add_space(12.0);

            // ---------- progress and speed ----------
            ui.label(RichText::new("Annotator progress").size(16.0).strong());
            if stats.annotator_progress.is_empty() {
                ui.label(RichText::new("No images are assigned in this batch yet.").color(MUTED));
            } else {
                let rows = &stats.annotator_progress;
                ui.push_id("progress_table", |ui| {
                    TableBuilder::new(ui)
                        .striped(true)
                        .vscroll(false)
                        .cell_layout(egui::Layout::left_to_right(egui::Align::Center))
                        .column(Column::initial(200.0).clip(true))
                        .columns(Column::exact(75.0), 4)
                        .column(Column::exact(150.0))
                        .columns(Column::exact(90.0), 4)
                        .header(24.0, |mut h| {
                            for t in ["Annotator", "Assigned", "Done", "Verified", "Pending", "Progress", "Per image", "Per box", "Boxes made", "Time spent"] {
                                h.col(|ui| {
                                    ui.strong(t);
                                });
                            }
                        })
                        .body(|body| {
                            body.rows(24.0, rows.len(), |mut row| {
                                let a = &rows[row.index()];
                                row.col(|ui| {
                                    ui.label(RichText::new(&a.username).strong());
                                });
                                row.col(|ui| {
                                    ui.label(a.total.to_string());
                                });
                                row.col(|ui| {
                                    ui.colored_label(EMERALD, a.completed.to_string());
                                });
                                row.col(|ui| {
                                    ui.colored_label(VIOLET, a.verified.to_string());
                                });
                                row.col(|ui| {
                                    ui.colored_label(AMBER, a.pending.to_string());
                                });
                                row.col(|ui| {
                                    let pct = if a.total > 0 { a.completed as f32 / a.total as f32 } else { 0.0 };
                                    ui.add(egui::ProgressBar::new(pct).desired_width(140.0).text(format!("{:.0}%", pct * 100.0)).fill(Color32::from_rgb(0, 0xaa, 0)));
                                });
                                row.col(|ui| {
                                    ui.label(secs_text(a.speed.avg_seconds_per_frame));
                                });
                                row.col(|ui| {
                                    ui.label(secs_text(a.speed.avg_seconds_per_box));
                                });
                                row.col(|ui| {
                                    ui.label(a.speed.total_boxes_created.to_string());
                                });
                                row.col(|ui| {
                                    ui.label(secs_text(a.speed.total_time_spent_seconds));
                                });
                            });
                        });
                });
            }
            ui.add_space(12.0);

            // ---------- classes ----------
            ui.label(RichText::new("Classes").size(16.0).strong());
            if stats.class_distribution.is_empty() {
                ui.label(RichText::new("This batch has no classes.").color(MUTED));
            } else {
                let max = stats.class_distribution.iter().map(|c| c.instance_count).max().unwrap_or(1).max(1);
                egui::Grid::new("class_grid").striped(true).num_columns(4).spacing([16.0, 4.0]).show(ui, |ui| {
                    ui.strong("Class");
                    ui.strong("Boxes");
                    ui.strong("Images");
                    ui.strong("");
                    ui.end_row();
                    for c in &stats.class_distribution {
                        let col = parse_color(&c.color, c.class_id);
                        ui.horizontal(|ui| {
                            ui.label(RichText::new("■").color(col));
                            ui.label(&c.class_name);
                        });
                        ui.label(c.instance_count.to_string());
                        ui.label(c.image_count.to_string());
                        ui.add(egui::ProgressBar::new(c.instance_count as f32 / max as f32).desired_width(200.0).fill(col));
                        ui.end_row();
                    }
                });
            }
        });
    }

    // -----------------------------------------------------------------------
    // QA Issues
    // -----------------------------------------------------------------------

    fn ui_issues(&mut self, ui: &mut egui::Ui, act: &mut Act) {
        let Some(l) = self.list.as_ref() else { return };
        let r = &l.review;
        ui.horizontal(|ui| {
            ui.label("Kind");
            let cur = ISSUE_KINDS.iter().find(|(v, _)| v.map(String::from) == r.issue_status).map(|(_, n)| *n).unwrap_or("All kinds");
            egui::ComboBox::from_id_salt("issue_kind").selected_text(cur).width(120.0).show_ui(ui, |ui| {
                for (v, name) in ISSUE_KINDS {
                    if ui.selectable_label(v.map(String::from) == r.issue_status, name).clicked() {
                        *act = Act::IssueFilter(v.map(String::from), r.issue_suppressed.clone());
                    }
                }
            });
            ui.add_space(8.0);
            ui.label("Show");
            let cur = ISSUE_STATES.iter().find(|(v, _)| *v == r.issue_suppressed).map(|(_, n)| *n).unwrap_or("Open");
            egui::ComboBox::from_id_salt("issue_state").selected_text(cur).width(120.0).show_ui(ui, |ui| {
                for (v, name) in ISSUE_STATES {
                    if ui.selectable_label(v == r.issue_suppressed, name).clicked() {
                        *act = Act::IssueFilter(r.issue_status.clone(), v.into());
                    }
                }
            });
            if r.issues_loading {
                ui.spinner();
            }
            if let Some(Ok(v)) = &r.issues {
                ui.separator();
                ui.label(format!("{} boxes", v.len()));
            }
        });
        ui.label(RichText::new("\"Mark okay\" means you checked the box and it is fine. It then stops counting against the annotator.").color(MUTED));
        ui.add_space(4.0);

        let list = match &r.issues {
            None => {
                ui.spinner();
                return;
            }
            Some(Err(e)) => {
                ui.colored_label(RED, format!("Could not load issues: {e}"));
                return;
            }
            Some(Ok(v)) => v,
        };
        if list.is_empty() {
            ui.add_space(30.0);
            ui.vertical_centered(|ui| {
                ui.label(RichText::new("No quality issues here").size(16.0));
                ui.label(RichText::new("Run \"Check quality\" on the Stats tab to look for them.").color(MUTED));
            });
            return;
        }
        TableBuilder::new(ui)
            .striped(true)
            .resizable(true)
            .cell_layout(egui::Layout::left_to_right(egui::Align::Center))
            .column(Column::initial(260.0).at_least(120.0).clip(true))
            .column(Column::initial(140.0).clip(true))
            .column(Column::exact(100.0))
            .column(Column::exact(70.0))
            .column(Column::initial(260.0).clip(true))
            .column(Column::remainder().at_least(170.0))
            .header(24.0, |mut h| {
                for t in ["Image", "Class", "Problem", "Score", "State", ""] {
                    h.col(|ui| {
                        ui.strong(t);
                    });
                }
            })
            .body(|body| {
                body.rows(26.0, list.len(), |mut row| {
                    let q = &list[row.index()];
                    row.col(|ui| {
                        ui.label(&q.image_filename).on_hover_text(format!("Image id {}", q.image));
                    });
                    row.col(|ui| {
                        ui.label(RichText::new("■").color(parse_color(&q.class_color, q.class_id)));
                        ui.label(&q.class_name);
                    });
                    row.col(|ui| {
                        ui.label(RichText::new(qa_text(&q.quality_status)).color(qa_color(&q.quality_status)).strong());
                    });
                    row.col(|ui| {
                        ui.label(q.quality_score.map(|s| format!("{s:.1}")).unwrap_or_else(|| "-".into()));
                    });
                    row.col(|ui| {
                        if q.quality_issue_suppressed {
                            let by = q.quality_suppressed_by_name.clone().unwrap_or_else(|| "admin".into());
                            let note = q.quality_suppression_note.clone().filter(|n| !n.is_empty());
                            let t = match &note {
                                Some(n) => format!("✔ Okay ({by}): {n}"),
                                None => format!("✔ Marked okay by {by}"),
                            };
                            ui.colored_label(EMERALD, t);
                        } else {
                            ui.colored_label(AMBER, "Open");
                        }
                    });
                    row.col(|ui| {
                        if ui.small_button("▶ Open").clicked() {
                            *act = Act::OpenIssue(q.image);
                        }
                        let busy = r.suppress_busy.contains(&q.id);
                        if q.quality_issue_suppressed {
                            if ui.add_enabled(!busy, egui::Button::new("Reopen").small()).clicked() {
                                *act = Act::Unsuppress(q.id);
                            }
                        } else if ui.add_enabled(!busy, egui::Button::new("✔ Mark okay").small()).clicked() {
                            *act = Act::Suppress(q.id);
                        }
                    });
                });
            });
    }

    // -----------------------------------------------------------------------
    // Flagged / Needs fixing
    // -----------------------------------------------------------------------

    fn ui_flagged(&mut self, ui: &mut egui::Ui, act: &mut Act) {
        let admin = self.is_admin();
        let Some(l) = self.list.as_ref() else { return };
        let r = &l.review;
        if admin {
            ui.label(RichText::new("Images flagged as wrong, and images the annotator fixed (\"rectified\"). Open a rectified image to verify it or flag it again.").color(MUTED));
        } else {
            ui.label(RichText::new("A reviewer marked these images as wrong. Open each one, read the reason, fix the boxes, then click \"Mark as Rectified\".").color(MUTED));
        }
        ui.add_space(4.0);
        let list = match &r.flagged {
            None => {
                ui.spinner();
                return;
            }
            Some(Err(e)) => {
                ui.colored_label(RED, format!("Could not load: {e}"));
                return;
            }
            Some(Ok(v)) => v,
        };
        if list.is_empty() {
            ui.add_space(30.0);
            ui.vertical_centered(|ui| {
                ui.label(RichText::new(if admin { "No flagged images" } else { "Nothing to fix 🎉" }).size(16.0));
            });
            return;
        }
        TableBuilder::new(ui)
            .striped(true)
            .resizable(true)
            .sense(egui::Sense::click())
            .cell_layout(egui::Layout::left_to_right(egui::Align::Center))
            .column(Column::initial(240.0).at_least(120.0).clip(true))
            .column(Column::exact(110.0))
            .column(Column::initial(320.0).clip(true))
            .column(Column::initial(120.0).clip(true))
            .column(Column::initial(120.0).clip(true))
            .column(Column::exact(55.0))
            .column(Column::exact(55.0))
            .column(Column::remainder().at_least(80.0))
            .header(24.0, |mut h| {
                for t in ["Image", "State", "Reason", "Flagged by", "Annotated by", "Boxes", "QA", ""] {
                    h.col(|ui| {
                        ui.strong(t);
                    });
                }
            })
            .body(|body| {
                body.rows(26.0, list.len(), |mut row| {
                    let i = row.index();
                    let it = &list[i];
                    row.col(|ui| {
                        ui.label(&it.filename).on_hover_text(format!("Image id {}", it.id));
                    });
                    row.col(|ui| {
                        if it.verification_status == "flagged" {
                            ui.colored_label(RED, RichText::new("🚩 Flagged").strong());
                        } else {
                            ui.colored_label(ORANGE, "✔ Rectified");
                        }
                    });
                    row.col(|ui| {
                        let reason = it.flag_reason.clone().filter(|s| !s.is_empty()).unwrap_or_else(|| "(no reason given)".into());
                        ui.label(&reason).on_hover_text(reason.clone());
                    });
                    row.col(|ui| {
                        ui.label(it.flagged_by_name.as_deref().unwrap_or("-"));
                    });
                    row.col(|ui| {
                        let by = it.annotated_by_name.clone().or_else(|| it.assigned_to_name.clone()).unwrap_or_else(|| "-".into());
                        ui.label(by);
                    });
                    row.col(|ui| {
                        ui.label(it.annotation_count.to_string());
                    });
                    row.col(|ui| {
                        if it.quality_issues > 0 {
                            ui.colored_label(AMBER, format!("⚠ {}", it.quality_issues));
                        } else {
                            ui.colored_label(MUTED, "-");
                        }
                    });
                    row.col(|ui| {
                        if ui.small_button("▶ Open").clicked() {
                            *act = Act::OpenFlagged(i);
                        }
                    });
                    if row.response().double_clicked() {
                        *act = Act::OpenFlagged(i);
                    }
                });
            });
    }

    // -----------------------------------------------------------------------
    // Dialogs
    // -----------------------------------------------------------------------

    fn ui_review_dialogs(&mut self, ctx: &egui::Context) {
        let Some(l) = self.list.as_mut() else { return };
        let batch_id = l.batch.id;
        let batch_name = l.batch.name.clone();

        // ---------- mark an issue okay ----------
        if let Some((id, note)) = l.review.suppress_dialog.as_mut() {
            let (mut go, mut close) = (false, false);
            egui::Modal::new(egui::Id::new("suppress")).show(ctx, |ui| {
                ui.set_width(420.0);
                ui.heading("Mark this issue okay?");
                ui.label("Use this when you checked the box and it is correct.");
                ui.add_space(4.0);
                let r = ui.add(egui::TextEdit::singleline(note).hint_text("Note (optional), for example: object is far away").desired_width(f32::INFINITY));
                // Focus once when the dialog opens, so the user can type right away.
                let first = ui.ctx().memory_mut(|m| {
                    let k = egui::Id::new("suppress_open");
                    let seen = m.data.get_temp::<i64>(k) == Some(*id);
                    m.data.insert_temp(k, *id);
                    !seen
                });
                if first {
                    r.request_focus();
                }
                if r.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter)) {
                    go = true;
                }
                ui.horizontal(|ui| {
                    go |= ui.button("✔ Mark okay").clicked();
                    close = ui.button("Cancel").clicked() || ui.input(|i| i.key_pressed(egui::Key::Escape));
                });
            });
            let (id, note) = (*id, note.clone());
            if go || close {
                ctx.memory_mut(|m| m.data.remove::<i64>(egui::Id::new("suppress_open")));
            }
            if go {
                l.review.suppress_dialog = None;
                self.request_review(ReviewCall::Suppress { annotation_id: id, suppress: true, note });
            } else if close {
                l.review.suppress_dialog = None;
            }
            return;
        }

        // ---------- run quality check ----------
        if l.review.confirm_validate {
            let (mut go, mut close) = (false, false);
            let total = l.total;
            egui::Modal::new(egui::Id::new("confirm_validate")).show(ctx, |ui| {
                ui.set_width(460.0);
                ui.heading("Check quality?");
                ui.label(format!("The server checks every box of \"{batch_name}\" ({total} images) for blur, pixelation and size."));
                ui.label(RichText::new("It goes one image at a time and can take a while. You can keep working, or stop it any time.").color(MUTED));
                ui.label(RichText::new("Old results on these boxes are replaced.").color(MUTED));
                ui.horizontal(|ui| {
                    go = ui.button("🔍 Start").clicked();
                    close = ui.button("Cancel").clicked() || ui.input(|i| i.key_pressed(egui::Key::Escape));
                });
            });
            if go {
                l.review.confirm_validate = false;
                if let Some(b) = &self.backend {
                    self.work.validate.insert(batch_id, (0, 0, 0, false, None));
                    crate::worker::start_validate(b, batch_id);
                }
            } else if close {
                l.review.confirm_validate = false;
            }
        }
    }
}
