//! Image list for one batch. A plain "details view" table with Previous / Next page buttons.

use std::collections::{HashMap, HashSet};

use eframe::egui::{self, RichText};
use egui_extras::{Column, TableBuilder};

use super::*;
use crate::app::{App, Screen};
use crate::models::*;
use crate::store::PAGE_SIZE;

const FILTERS: [(Option<&str>, &str); 5] = [
    (None, "All images"),
    (Some("inferred"), "Not started"),
    (Some("being_annotated"), "In progress"),
    (Some("annotated"), "Annotated"),
    (Some("verified"), "Verified"),
];

impl App {
    pub fn ui_images(&mut self, ctx: &egui::Context) {
        let Some(l) = self.list.as_ref() else {
            self.screen = Screen::Work;
            return;
        };
        let mut back = false;
        let mut new_filter: Option<Option<String>> = None;
        let mut new_page: Option<i64> = None;
        let mut open: Option<usize> = None;
        let mut refresh = false;
        let mut continue_clicked = false;

        let total_pages = l.data.as_ref().map(|d| ((d.total_count + PAGE_SIZE - 1) / PAGE_SIZE).max(1)).unwrap_or(1);
        let has_next = l.data.as_ref().map(|d| d.has_next).unwrap_or(false);

        egui::TopBottomPanel::top("images_top").frame(egui::Frame::new().fill(BG_DARK).inner_margin(8.0)).show(ctx, |ui| {
            ui.horizontal(|ui| {
                if ui.button("◀ My Work").clicked() {
                    back = true;
                }
                ui.separator();
                ui.label(RichText::new(&l.batch.name).size(16.0).strong());
                ui.label(RichText::new(format!("{}/{} done", l.completed, l.total)).color(MUTED));
                ui.separator();
                ui.label("Show:");
                let cur = FILTERS.iter().find(|(f, _)| f.map(String::from) == l.filter).map(|(_, n)| *n).unwrap_or("All images");
                egui::ComboBox::from_id_salt("status_filter").selected_text(cur).show_ui(ui, |ui| {
                    for (f, name) in FILTERS {
                        if ui.selectable_label(f.map(String::from) == l.filter, name).clicked() {
                            new_filter = Some(f.map(String::from));
                        }
                    }
                });
                if ui.add_enabled(!l.loading, egui::Button::new("⟳ Refresh")).clicked() {
                    refresh = true;
                }
                if ui.button("▶ Continue").on_hover_text("Open the first image on this page that is not done yet").clicked() {
                    continue_clicked = true;
                }
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    self.connection_badge(ui);
                });
            });
        });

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
                    ui.label(format!("Showing {}-{} of {} images", start.min(d.total_count), end.max(0), d.total_count));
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
                ui.centered_and_justified(|ui| ui.label("No images here."));
                return;
            }

            let class_names: HashMap<i64, &str> = l.classes.iter().map(|c| (c.class_id, c.name.as_str())).collect();
            let pending: HashSet<i64> = self.backend.as_ref().map(|b| b.outbox.lock().unwrap().items.iter().map(|i| i.image_id).collect()).unwrap_or_default();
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
                    for t in ["#", "Filename", "Status", "Review", "Boxes", "Classes", "Size", "Annotated by", "QA", "Flag reason", "On this PC"] {
                        h.col(|ui| {
                            ui.strong(t);
                        });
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
                        });
                        row.col(|ui| {
                            ui.label(it.annotation_count.to_string());
                        });
                        row.col(|ui| {
                            let mut ids = it.class_ids.clone();
                            ids.sort_unstable();
                            let names: Vec<&str> = ids.iter().map(|c| class_names.get(c).copied().unwrap_or("?")).collect();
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
                            if pending.contains(&it.id) {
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
        if let Some(f) = new_filter {
            if let Some(l) = self.list.as_mut() {
                l.filter = f;
                l.page = 1;
                l.selected_row = None;
            }
            self.request_page();
        }
        if let Some(p) = new_page {
            if let Some(l) = self.list.as_mut() {
                l.page = p;
                l.selected_row = None;
            }
            self.request_page();
        }
        if refresh {
            self.request_page();
        }
        if continue_clicked {
            match self.page_items().iter().position(|i| !is_done(&i.status)) {
                Some(i) => open = Some(i),
                None => self.toast(ctx, "All images on this page are done. Go to the next page.", false),
            }
        }
        if let Some(i) = open {
            self.enter_annotate(ctx, i);
        }
    }
}
