//! Image list for one batch. A plain "details view" table with Previous / Next page buttons.

use std::collections::{HashMap, HashSet};

use eframe::egui::{self, RichText};
use egui_extras::{Column, TableBuilder};

use super::*;
use crate::app::{App, BatchTab, Screen};
use crate::models::*;
use crate::store::PAGE_SIZE;

type Choices = [(Option<&'static str>, &'static str)];

const STATUS: &Choices = &[
    (None, "Any"),
    (Some("inferred"), "Not started"),
    (Some("being_annotated"), "In progress"),
    (Some("annotated"), "Annotated"),
    (Some("verified"), "Verified"),
    // Skipped images are hidden with "Any". This choice is the way to see them.
    (Some("skipped"), "Skipped"),
];
/// Annotators do not get verified images in their list, so the filters do not offer them.
const STATUS_ANNOTATOR: &Choices = &[
    (None, "Any"),
    (Some("inferred"), "Not started"),
    (Some("being_annotated"), "In progress"),
    (Some("annotated"), "Annotated"),
];
const REVIEW_ANNOTATOR: &Choices = &[
    (None, "Any"),
    (Some("pending"), "Not reviewed"),
    (Some("flagged"), "Flagged"),
    (Some("rectified"), "Rectified"),
];
const REVIEW: &Choices = &[
    (None, "Any"),
    (Some("pending"), "Not reviewed"),
    (Some("verified"), "Verified"),
    (Some("flagged"), "Flagged"),
    (Some("rectified"), "Rectified"),
];
const BOXES: &Choices = &[(None, "Any"), (Some("0"), "0"), (Some("1-5"), "1-5"), (Some("6-10"), "6-10"), (Some("11-20"), "11-20"), (Some("21+"), "21+")];
const QUALITY: &Choices = &[(None, "Any"), (Some("issues"), "Has issues"), (Some("okay"), "No issues")];

/// Wait this long after the last key press in the filename box before asking the server.
const SEARCH_DELAY: f64 = 0.5;

/// A "Label: [choice ▼]" drop down. Returns the new value when the user picks one.
fn choice(ui: &mut egui::Ui, id: &str, label: &str, cur: &Option<String>, list: &Choices) -> Option<Option<String>> {
    let mut out = None;
    let on = cur.is_some();
    ui.label(if on { RichText::new(label).color(BLUE_INFO).strong() } else { RichText::new(label) });
    let text = list.iter().find(|(v, _)| v.map(String::from) == *cur).map(|(_, n)| *n).unwrap_or("Any");
    egui::ComboBox::from_id_salt(id).selected_text(text).width(110.0).show_ui(ui, |ui| {
        for (v, name) in list {
            if ui.selectable_label(v.map(String::from) == *cur, *name).clicked() {
                out = Some(v.map(String::from));
            }
        }
    });
    out
}

/// Column header that sorts the list when clicked. Shows ▲ or ▼ on the sorted column.
fn sort_header(ui: &mut egui::Ui, title: &str, col: Option<SortCol>, q: &ImageQuery, clicked: &mut Option<SortCol>) {
    let Some(col) = col else {
        ui.strong(title).on_hover_text("This column is only known on this PC, so it can't be sorted");
        return;
    };
    // Highlight the column unless it is the normal order (# ascending).
    let active = q.sort == col && (col != SortCol::Id || q.desc);
    let text = if q.sort == col && (active || col == SortCol::Id) {
        // ▲ and ▼ are not in the bundled fonts. These arrows are.
        format!("{title} {}", if q.desc { "⬇" } else { "⬆" })
    } else {
        title.to_string()
    };
    let rt = if active { RichText::new(text).strong().color(BLUE_INFO) } else { RichText::new(text).strong() };
    let tip = if q.sort == col && q.desc && col != SortCol::Id {
        "Click to go back to the normal order"
    } else if q.sort == col {
        "Click to sort the other way"
    } else {
        "Click to sort by this column"
    };
    if ui.add(egui::Button::new(rt).frame(false)).on_hover_text(tip).clicked() {
        *clicked = Some(col);
    }
}

impl App {
    pub fn ui_images(&mut self, ctx: &egui::Context) {
        let Some(l) = self.list.as_ref() else {
            self.screen = Screen::Work;
            return;
        };
        let mut back = false;
        let mut new_query: Option<ImageQuery> = None;
        let mut sort_clicked: Option<SortCol> = None;
        let mut new_page: Option<i64> = None;
        let mut open: Option<usize> = None;
        let mut refresh = false;
        let mut continue_clicked = false;
        let mut new_tab: Option<BatchTab> = None;
        let mut bell = false;
        let admin = self.is_admin();

        let total_pages = l.data.as_ref().map(|d| ((d.total_count + PAGE_SIZE - 1) / PAGE_SIZE).max(1)).unwrap_or(1);
        let has_next = l.data.as_ref().map(|d| d.has_next).unwrap_or(false);

        egui::TopBottomPanel::top("images_top").frame(egui::Frame::new().fill(BG_DARK).inner_margin(8.0)).show(ctx, |ui| {
            ui.horizontal(|ui| {
                if ui.button(if admin { "◀ Batches" } else { "◀ My Work" }).clicked() {
                    back = true;
                }
                ui.separator();
                ui.label(RichText::new(&l.batch.name).size(16.0).strong());
                ui.label(RichText::new(format!("{}/{} done", l.completed, l.total)).color(MUTED));
                ui.separator();
                let busy = match l.tab {
                    BatchTab::Images => l.loading,
                    BatchTab::Stats => l.review.stats_loading,
                    BatchTab::Issues => l.review.issues_loading,
                    BatchTab::Flagged => l.review.flagged_loading,
                };
                if ui.add_enabled(!busy, egui::Button::new("⟳ Refresh")).clicked() {
                    refresh = true;
                }
                if l.tab == BatchTab::Images && ui.button("▶ Continue").on_hover_text("Open the image you had open last. If there is none, the first image on this page that still needs work.").clicked() {
                    continue_clicked = true;
                }
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    bell = self.notif_button(ui);
                    self.connection_badge(ui);
                });
            });
            ui.add_space(4.0);
            // ---------- tabs ----------
            ui.horizontal(|ui| {
                let flagged_n = match &l.review.flagged {
                    Some(Ok(v)) => Some(v.iter().filter(|i| i.verification_status == "flagged").count()),
                    _ => None,
                };
                // Red text when there is something to fix.
                let alert = flagged_n.unwrap_or(0) > 0;
                let mut tab = |ui: &mut egui::Ui, t: BatchTab, text: String, tip: &str| {
                    let on = l.tab == t;
                    let rt = if on {
                        RichText::new(text).strong().color(Color32::WHITE)
                    } else if t == BatchTab::Flagged && alert {
                        RichText::new(text).strong().color(RED)
                    } else {
                        RichText::new(text)
                    };
                    let b = egui::Button::new(rt).fill(if on { SELECTION } else { BUTTON });
                    if ui.add(b).on_hover_text(tip).clicked() {
                        new_tab = Some(t);
                    }
                };
                tab(ui, BatchTab::Images, "🖼 Images".into(), "All images of this batch");
                if admin {
                    tab(ui, BatchTab::Stats, "📊 Stats".into(), "Progress, speed and QA error rate of each annotator");
                    let qa = if l.batch.qa_issues > 0 { format!("⚠ QA Issues ({})", l.batch.qa_issues) } else { "⚠ QA Issues".into() };
                    tab(ui, BatchTab::Issues, qa, "Boxes the quality check marked as blurry, pixelated or too small");
                    let f = flagged_n.map(|n| format!("🚩 Flagged ({n})")).unwrap_or_else(|| "🚩 Flagged".into());
                    tab(ui, BatchTab::Flagged, f, "Images you or other admins flagged, and images the annotator fixed");
                } else {
                    let f = flagged_n.map(|n| format!("🚩 Needs fixing ({n})")).unwrap_or_else(|| "🚩 Needs fixing".into());
                    tab(ui, BatchTab::Flagged, f, "Images a reviewer marked as wrong. Fix them, then click \"Mark as Rectified\".");
                }
            });
        });

        if bell {
            self.toggle_notifications();
        }
        if let Some(t) = new_tab {
            self.set_tab(t);
        }
        if self.list.as_ref().map(|l| l.tab != BatchTab::Images).unwrap_or(false) {
            if back {
                self.list = None;
                self.screen = Screen::Work;
                self.refresh_work();
                return;
            }
            if refresh {
                self.refresh_tab();
            }
            self.ui_review_tab(ctx);
            return;
        }

        // ---------- filter bar ----------
        let now = App::now(ctx);
        let mut search_changed = false;
        let mut search_now = false;
        egui::TopBottomPanel::top("images_filters").frame(egui::Frame::new().fill(BG_DARK).inner_margin(egui::Margin::symmetric(8, 6))).show(ctx, |ui| {
            let l = self.list.as_mut().unwrap();
            let q = &l.query;
            ui.horizontal_wrapped(|ui| {
                ui.spacing_mut().item_spacing.x = 6.0;
                let mut set = |f: &dyn Fn(&mut ImageQuery)| {
                    let mut n = new_query.take().unwrap_or_else(|| q.clone());
                    f(&mut n);
                    new_query = Some(n);
                };
                if let Some(v) = choice(ui, "f_status", "Status", &q.status, if admin { STATUS } else { STATUS_ANNOTATOR }) {
                    set(&|n| n.status = v.clone());
                }
                ui.add_space(6.0);
                if let Some(v) = choice(ui, "f_review", "Review", &q.review, if admin { REVIEW } else { REVIEW_ANNOTATOR }) {
                    set(&|n| n.review = v.clone());
                }
                ui.add_space(6.0);
                if let Some(v) = choice(ui, "f_boxes", "Boxes", &q.boxes, BOXES) {
                    set(&|n| n.boxes = v.clone());
                }
                ui.add_space(6.0);
                if let Some(v) = choice(ui, "f_quality", "Quality", &q.quality, QUALITY) {
                    set(&|n| n.quality = v.clone());
                }
                ui.add_space(6.0);

                // Admins: whose work. The names come from the batch stats.
                if admin {
                    let people: Vec<(i64, String)> = match &l.review.stats {
                        Some(Ok((s, _))) => s.annotator_progress.iter().map(|a| (a.id, a.username.clone())).collect(),
                        _ => vec![],
                    };
                    let on = q.assigned_to.is_some();
                    ui.label(if on { RichText::new("Annotator").color(BLUE_INFO).strong() } else { RichText::new("Annotator") });
                    let text = match q.assigned_to {
                        None => "Anyone".to_string(),
                        Some(id) => people.iter().find(|(p, _)| *p == id).map(|(_, n)| n.clone()).unwrap_or_else(|| format!("user {id}")),
                    };
                    egui::ComboBox::from_id_salt("f_annotator").selected_text(text).width(130.0).show_ui(ui, |ui| {
                        if ui.selectable_label(q.assigned_to.is_none(), "Anyone").clicked() {
                            set(&|n| n.assigned_to = None);
                        }
                        if people.is_empty() {
                            ui.label(RichText::new(if l.review.stats_loading { "Loading names..." } else { "No one is assigned yet" }).color(MUTED));
                        }
                        egui::ScrollArea::vertical().max_height(360.0).show(ui, |ui| {
                            for (id, name) in &people {
                                if ui.selectable_label(q.assigned_to == Some(*id), name).clicked() {
                                    let id = *id;
                                    set(&|n| n.assigned_to = Some(id));
                                }
                            }
                        });
                    });
                    ui.add_space(6.0);
                }

                // Classes: pick any number. An image matches if it has a box of any picked class.
                let on = !q.classes.is_empty();
                ui.label(if on { RichText::new("Classes").color(BLUE_INFO).strong() } else { RichText::new("Classes") });
                let text = match q.classes.len() {
                    0 => "Any".to_string(),
                    1 => l.classes.iter().find(|c| c.class_id == q.classes[0]).map(|c| c.name.clone()).unwrap_or_else(|| "1 class".into()),
                    n => format!("{n} classes"),
                };
                egui::ComboBox::from_id_salt("f_classes")
                    .selected_text(text)
                    .width(140.0)
                    .close_behavior(egui::PopupCloseBehavior::CloseOnClickOutside)
                    .show_ui(ui, |ui| {
                        if l.classes.is_empty() {
                            ui.label(RichText::new("Classes are still loading").color(MUTED));
                            return;
                        }
                        if ui.add_enabled(on, egui::Button::new("Clear").small()).clicked() {
                            set(&|n| n.classes.clear());
                        }
                        egui::ScrollArea::vertical().max_height(360.0).show(ui, |ui| {
                            for c in &l.classes {
                                let mut picked = q.classes.contains(&c.class_id);
                                let swatch = crate::app::parse_color(&c.color, c.class_id);
                                ui.horizontal(|ui| {
                                    if ui.checkbox(&mut picked, "").changed() {
                                        let id = c.class_id;
                                        set(&|n| {
                                            if picked {
                                                n.classes.push(id);
                                                n.classes.sort_unstable();
                                                n.classes.dedup();
                                            } else {
                                                n.classes.retain(|x| *x != id);
                                            }
                                        });
                                    }
                                    ui.label(RichText::new("■").color(swatch));
                                    ui.label(&c.name);
                                });
                            }
                        });
                    });
                ui.add_space(6.0);

                let on = !q.filename.trim().is_empty();
                ui.label(if on { RichText::new("Filename").color(BLUE_INFO).strong() } else { RichText::new("Filename") });
                let r = ui.add(egui::TextEdit::singleline(&mut l.search_text).hint_text("contains...").desired_width(160.0));
                if r.changed() {
                    search_changed = true;
                }
                if r.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter)) {
                    search_now = true;
                }
                ui.add_space(6.0);

                let any = q.has_filters() || !l.search_text.trim().is_empty();
                if ui.add_enabled(any, egui::Button::new("✖ Clear filters")).clicked() {
                    l.search_text.clear();
                    l.search_edited_at = None;
                    set(&|n| n.clear_filters());
                }
            });
        });

        // Filename box: ask the server once the user stops typing, or right away on Enter.
        if let Some(l) = self.list.as_mut() {
            if search_changed {
                l.search_edited_at = Some(now);
            }
            let due = l.search_edited_at.map(|t| now - t >= SEARCH_DELAY).unwrap_or(false);
            if search_now || due {
                l.search_edited_at = None;
                let text = l.search_text.trim().to_string();
                let cur = new_query.as_ref().unwrap_or(&l.query);
                if cur.filename != text {
                    let mut n = cur.clone();
                    n.filename = text;
                    new_query = Some(n);
                }
            } else if l.search_edited_at.is_some() {
                ctx.request_repaint_after(std::time::Duration::from_secs_f64(SEARCH_DELAY));
            }
        }

        let l = self.list.as_ref().unwrap();
        egui::TopBottomPanel::bottom("images_bottom").frame(egui::Frame::new().fill(BG_DARK).inner_margin(8.0)).show(ctx, |ui| {
            ui.horizontal(|ui| {
                if ui.add_enabled(l.page > 1 && !l.loading, egui::Button::new("◀ Previous page")).clicked() {
                    new_page = Some(l.page - 1);
                }
                ui.label(RichText::new(format!("Page {} of {}", l.page, total_pages)).strong());
                if ui.add_enabled(has_next && !l.loading, egui::Button::new("Next page ▶")).clicked() {
                    new_page = Some(l.page + 1);
                }
                if let Some(d) = &l.data {
                    let start = (l.page - 1) * PAGE_SIZE + 1;
                    let end = start + d.results.len() as i64 - 1;
                    ui.separator();
                    let what = if l.query.has_filters() { "matching images" } else { "images" };
                    ui.label(format!("Showing {}-{} of {} {what}", start.min(d.total_count), end.max(0), d.total_count));
                }
                // Here and not in the filter bar, so the table does not jump when it appears.
                if l.query.sort != SortCol::Id || l.query.desc {
                    ui.separator();
                    if ui.button("↺ Normal order").on_hover_text("Sort by image number again").clicked() {
                        let mut n = l.query.clone();
                        n.sort = SortCol::Id;
                        n.desc = false;
                        new_query = Some(n);
                    }
                }
                if l.loading {
                    ui.spinner();
                }
                if l.from_cache {
                    ui.colored_label(AMBER, "Offline copy");
                }
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    ui.label(RichText::new("Double-click a row or press Enter to open").color(MUTED));
                });
            });
        });

        egui::CentralPanel::default().show(ctx, |ui| {
            let l = self.list.as_ref().unwrap();
            if let Some(e) = &l.error {
                ui.colored_label(RED, format!("Could not load images: {e}"));
                if !self.is_online() {
                    ui.label("You are offline and this page was never opened or downloaded on this PC.");
                }
                return;
            }
            let Some(d) = &l.data else {
                ui.centered_and_justified(|ui| ui.spinner());
                return;
            };
            if d.results.is_empty() {
                if l.query.has_filters() {
                    ui.add_space(40.0);
                    ui.vertical_centered(|ui| {
                        ui.label(RichText::new("No images match these filters").size(16.0));
                        ui.add_space(6.0);
                        if ui.button("✖ Clear filters").clicked() {
                            let mut n = l.query.clone();
                            n.clear_filters();
                            new_query = Some(n);
                        }
                    });
                } else {
                    ui.centered_and_justified(|ui| ui.label("No images here."));
                }
                return;
            }

            let class_names: HashMap<i64, &str> = l.classes.iter().map(|c| (c.class_id, c.name.as_str())).collect();
            let classification = l.batch.is_classification();
            let (pending, conflicts): (HashSet<i64>, HashSet<i64>) = self
                .backend
                .as_ref()
                .map(|b| {
                    let ob = b.outbox.lock().unwrap();
                    (ob.items.iter().map(|i| i.image_id).collect(), ob.conflict_ids())
                })
                .unwrap_or_default();
            let selected = l.selected_row;
            let offset = (l.page - 1) * PAGE_SIZE;
            let mut clicked_row: Option<usize> = None;

            // Keyboard: Up/Down to move, Enter to open.
            if !ctx.wants_keyboard_input() {
                let (up, down, enter) = ctx.input(|i| (i.key_pressed(egui::Key::ArrowUp), i.key_pressed(egui::Key::ArrowDown), i.key_pressed(egui::Key::Enter)));
                let n = d.results.len();
                if down {
                    clicked_row = Some(selected.map(|s| (s + 1).min(n - 1)).unwrap_or(0));
                }
                if up {
                    clicked_row = Some(selected.map(|s| s.saturating_sub(1)).unwrap_or(0));
                }
                if enter {
                    open = Some(selected.unwrap_or(0));
                }
            }

            TableBuilder::new(ui)
                .striped(true)
                .resizable(true)
                .sense(egui::Sense::click())
                .cell_layout(egui::Layout::left_to_right(egui::Align::Center))
                .column(Column::exact(56.0))
                .column(Column::initial(260.0).at_least(120.0).clip(true))
                .column(Column::exact(100.0))
                .column(Column::exact(90.0))
                .column(Column::exact(55.0))
                .column(Column::initial(200.0).clip(true))
                .column(Column::exact(95.0))
                .column(Column::initial(110.0).clip(true))
                .column(Column::exact(50.0))
                .column(Column::initial(200.0).clip(true))
                .column(Column::remainder().at_least(90.0))
                .header(24.0, |mut h| {
                    let cols = [
                        ("#", Some(SortCol::Id)),
                        ("Filename", Some(SortCol::Filename)),
                        ("Status", Some(SortCol::Status)),
                        ("Review", Some(SortCol::Review)),
                        ("Boxes", Some(SortCol::Boxes)),
                        (if classification { "Class" } else { "Classes" }, Some(SortCol::Classes)),
                        ("Size", Some(SortCol::Size)),
                        ("Annotated by", Some(SortCol::AnnotatedBy)),
                        ("QA", Some(SortCol::Quality)),
                        ("Flag reason", Some(SortCol::FlagReason)),
                        ("On this PC", None),
                    ];
                    for (t, col) in cols {
                        h.col(|ui| sort_header(ui, t, col, &l.query, &mut sort_clicked));
                    }
                })
                .body(|body| {
                    body.rows(24.0, d.results.len(), |mut row| {
                        let i = row.index();
                        let it = &d.results[i];
                        row.set_selected(selected == Some(i));
                        let sc = status_color(&it.status, &it.verification_status);
                        row.col(|ui| {
                            ui.label(RichText::new((offset + i as i64 + 1).to_string()).color(MUTED));
                        });
                        row.col(|ui| {
                            ui.label(RichText::new("■").color(sc));
                            ui.label(&it.filename).on_hover_text(format!("Image id {}", it.id));
                        });
                        row.col(|ui| {
                            ui.colored_label(status_color(&it.status, ""), status_text(&it.status));
                        });
                        row.col(|ui| {
                            let t = review_text(&it.verification_status);
                            match it.verification_status.as_str() {
                                "flagged" => ui.colored_label(RED, RichText::new(t).strong()),
                                "rectified" => ui.colored_label(ORANGE, t),
                                "verified" => ui.colored_label(VIOLET, t),
                                _ => ui.colored_label(MUTED, t),
                            };
                            // The AI admin did this, or changed boxes of this image.
                            let ai = match (it.ai_tag.as_str(), it.ai_status.as_str()) {
                                ("flagged", _) => Some("Flagged by the AI admin"),
                                ("verified", _) => Some("Verified by the AI admin"),
                                (_, "fixed") => Some("The AI admin fixed boxes of this image"),
                                (_, "disputed") => Some("You raised a ticket against the AI admin"),
                                _ => None,
                            };
                            if let Some(tip) = ai {
                                ui.label(RichText::new("AI").small().strong().color(BLUE_INFO)).on_hover_text(tip);
                            }
                        });
                        row.col(|ui| {
                            // A classification image has a class (next column), not boxes.
                            if classification {
                                ui.colored_label(MUTED, "-");
                            } else {
                                ui.label(it.annotation_count.to_string());
                            }
                        });
                        row.col(|ui| {
                            // A to Z, so the first name is the one the Classes sort uses.
                            let mut names: Vec<&str> = it.class_ids.iter().map(|c| class_names.get(c).copied().unwrap_or("?")).collect();
                            names.sort_unstable();
                            ui.label(names.join(", "));
                        });
                        row.col(|ui| {
                            if it.width > 0 {
                                ui.label(format!("{}×{}", it.width, it.height));
                            } else {
                                ui.colored_label(MUTED, "-");
                            }
                        });
                        row.col(|ui| {
                            ui.label(it.annotated_by_name.as_deref().unwrap_or("-"));
                        });
                        row.col(|ui| {
                            if it.quality_issues > 0 {
                                ui.colored_label(AMBER, format!("⚠ {}", it.quality_issues)).on_hover_text("Boxes with quality issues (blurry, pixelated, small)");
                            } else {
                                ui.colored_label(MUTED, "-");
                            }
                        });
                        row.col(|ui| {
                            match it.flag_reason.as_deref().filter(|s| !s.is_empty()) {
                                Some(r) => ui.colored_label(RED, r).on_hover_text(format!("Flagged by {}", it.flagged_by_name.as_deref().unwrap_or("?"))),
                                None => ui.colored_label(MUTED, "-"),
                            };
                        });
                        row.col(|ui| {
                            if conflicts.contains(&it.id) {
                                ui.colored_label(AMBER, RichText::new("⚠ Merge conflict").strong())
                                    .on_hover_text("Someone else changed the boxes. Open the image to pick which boxes to keep.");
                            } else if pending.contains(&it.id) {
                                ui.colored_label(AMBER, "⟳ Not synced");
                            } else if l.cached.get(i).copied().unwrap_or(false) {
                                ui.colored_label(EMERALD, "✔ Saved");
                            } else {
                                ui.colored_label(MUTED, "-");
                            }
                        });
                        let r = row.response();
                        if r.clicked() {
                            clicked_row = Some(i);
                        }
                        if r.double_clicked() {
                            open = Some(i);
                        }
                    });
                });

            if let Some(r) = clicked_row {
                if let Some(l) = self.list.as_mut() {
                    l.selected_row = Some(r);
                }
            }
        });

        if back {
            self.list = None;
            self.screen = Screen::Work;
            self.refresh_work();
            return;
        }
        if let Some(col) = sort_clicked {
            let cur = self.list.as_ref().map(|l| l.query.clone()).unwrap_or_default();
            let mut n = new_query.take().unwrap_or(cur);
            // New column: A to Z. Same column: Z to A. Third click: back to the normal order.
            // "#" just flips between the two directions.
            if n.sort != col {
                n.sort = col;
                n.desc = false;
            } else if !n.desc {
                n.desc = true;
            } else if col == SortCol::Id {
                n.desc = false;
            } else {
                n.sort = SortCol::Id;
                n.desc = false;
            }
            new_query = Some(n);
        }
        if let Some(q) = new_query {
            let changed = self.list.as_ref().map(|l| l.query != q).unwrap_or(false);
            if changed {
                if let Some(l) = self.list.as_mut() {
                    l.query = q;
                    l.page = 1;
                    l.around = None;
                    l.selected_row = None;
                }
                self.request_page();
            }
        }
        if let Some(p) = new_page {
            if let Some(l) = self.list.as_mut() {
                l.page = p;
                l.around = None;
                l.selected_row = None;
            }
            self.request_page();
        }
        if refresh {
            self.request_page();
        }
        if continue_clicked {
            self.continue_work(ctx);
        }
        if let Some(i) = open {
            self.enter_annotate(ctx, i);
        }
    }
}
