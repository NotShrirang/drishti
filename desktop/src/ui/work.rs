//! "My Work": a plain table of assigned batches. Same data as the webapp's MyWork page.

use std::sync::atomic::Ordering;

use eframe::egui::{self, RichText};
use egui_extras::{Column, TableBuilder};

use super::*;
use crate::app::App;
use crate::models::*;

enum Action {
    None,
    Open(MyWorkBatch),
    OpenAdmin(BatchSummary),
    Download(i64),
    Cancel,
}

impl App {
    pub fn ui_work(&mut self, ctx: &egui::Context) {
        let mut action = Action::None;

        egui::TopBottomPanel::top("work_top").frame(egui::Frame::new().fill(BG_DARK).inner_margin(8.0)).show(ctx, |ui| {
            ui.horizontal(|ui| {
                if let Some(logo) = &self.logo {
                    ui.add(egui::Image::new(logo).fit_to_exact_size(egui::vec2(24.0, 24.0)).corner_radius(4));
                }
                ui.label(RichText::new("Drishti").size(18.0).strong());
                ui.separator();
                ui.label(RichText::new(if self.is_admin() { "Batches" } else { "My Work" }).size(16.0));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if ui.button("Log out").clicked() {
                        let (pending, _) = self.outbox_counts();
                        if pending > 0 {
                            self.confirm_logout = true;
                        } else {
                            self.logout();
                        }
                    }
                    if ui.add_enabled(!self.work.loading, egui::Button::new("⟳ Refresh")).clicked() {
                        self.refresh_work();
                    }
                    if let Some(s) = &self.session {
                        ui.label(RichText::new(format!("{}  ·  {}", s.user.display_name(), s.user.role.replace('_', " "))).color(MUTED));
                    }
                    ui.separator();
                    self.connection_badge(ui);
                    self.update_button(ui, true);
                });
            });
        });

        egui::CentralPanel::default().show(ctx, |ui| {
            if self.is_admin() {
                self.ui_admin_batches(ui, &mut action);
                return;
            }
            if self.work.loading && self.work.data.is_none() {
                ui.centered_and_justified(|ui| ui.spinner());
                return;
            }
            if let Some(e) = &self.work.error {
                if self.work.data.is_none() {
                    ui.colored_label(RED, format!("Could not load your work: {e}"));
                    return;
                }
            }
            let Some(w) = self.work.data.clone() else { return };

            if self.work.from_cache {
                ui.colored_label(AMBER, "Could not refresh from the server. Showing the last copy saved on this PC. Numbers may be out of date.");
            }

            // ---------- summary line ----------
            ui.horizontal(|ui| {
                ui.label(RichText::new(format!("Assigned: {}", w.total_assigned)).strong());
                ui.separator();
                ui.label(RichText::new(format!("Completed: {}", w.completed)).color(EMERALD).strong());
                ui.separator();
                ui.label(RichText::new(format!("Pending: {}", w.pending)).color(AMBER).strong());
                ui.separator();
                let pct = if w.total_assigned > 0 { w.completed as f32 / w.total_assigned as f32 } else { 0.0 };
                ui.add(egui::ProgressBar::new(pct).desired_width(220.0).text(format!("{:.0}%", pct * 100.0)).fill(Color32::from_rgb(0, 0xaa, 0)));
                ui.separator();
                ui.label(RichText::new(format!("Offline cache: {}", human_bytes(self.work.cache_size))).color(MUTED));
                if ui.small_button("Clear cache").on_hover_text("Delete downloaded images from this PC. Unsynced work is kept.").clicked() {
                    self.work.confirm_clear_cache = true;
                }
                let (_, failed) = self.outbox_counts();
                if failed > 0 && ui.small_button(RichText::new(format!("⚠ {failed} rejected changes")).color(RED)).clicked() {
                    self.work.show_failed = true;
                }
                ui.separator();
                let server = self.cfg.server_url.clone();
                self.update_line(ui, &server);
            });
            ui.add_space(6.0);

            if w.batches.is_empty() {
                ui.add_space(40.0);
                ui.vertical_centered(|ui| {
                    ui.label(RichText::new("No assignments yet").size(18.0));
                    ui.label(RichText::new("You don't have any images assigned to you yet. Contact your admin.").color(MUTED));
                });
                return;
            }

            // ---------- table ----------
            let downloading = self.backend.as_ref().map(|b| b.downloading.load(Ordering::Relaxed)).unwrap_or(false);
            let outbox = self.backend.as_ref().map(|b| b.outbox.clone());
            TableBuilder::new(ui)
                .striped(true)
                .resizable(true)
                .sense(egui::Sense::click())
                .cell_layout(egui::Layout::left_to_right(egui::Align::Center))
                .column(Column::remainder().at_least(220.0).clip(true))
                .column(Column::exact(110.0))
                .column(Column::exact(80.0))
                .column(Column::exact(80.0))
                .column(Column::exact(80.0))
                .column(Column::exact(150.0))
                .column(Column::exact(130.0))
                .column(Column::exact(70.0))
                .column(Column::exact(250.0))
                .header(26.0, |mut h| {
                    for t in ["Batch", "Type", "Assigned", "Done", "Pending", "Progress", "Offline copy", "To sync", ""] {
                        h.col(|ui| {
                            ui.strong(t);
                        });
                    }
                })
                .body(|body| {
                    body.rows(30.0, w.batches.len(), |mut row| {
                        let b = &w.batches[row.index()];
                        let id = b.batch.id;
                        row.col(|ui| {
                            ui.label(RichText::new(&b.batch.name).strong()).on_hover_text(format!("Batch #{id}. Double-click the row to open."));
                        });
                        row.col(|ui| {
                            ui.label(b.batch.batch_type.replace('_', " "));
                        });
                        row.col(|ui| {
                            ui.label(b.total.to_string());
                        });
                        row.col(|ui| {
                            ui.colored_label(EMERALD, b.completed.to_string());
                        });
                        row.col(|ui| {
                            ui.colored_label(AMBER, b.pending.to_string());
                        });
                        row.col(|ui| {
                            let pct = if b.total > 0 { b.completed as f32 / b.total as f32 } else { 0.0 };
                            ui.add(egui::ProgressBar::new(pct).desired_width(140.0).text(format!("{:.0}%", pct * 100.0)).fill(Color32::from_rgb(0, 0xaa, 0)));
                        });
                        row.col(|ui| match self.work.downloads.get(&id) {
                            Some((done, total, _, false, _)) => {
                                ui.label(RichText::new(format!("⬇ {done}/{total}")).color(BLUE_INFO));
                            }
                            _ => {
                                let n = self.work.offline_counts.get(&id).copied().unwrap_or(0);
                                let full = n as i64 >= b.total && b.total > 0;
                                ui.label(RichText::new(format!("{n}/{}", b.total)).color(if full { EMERALD } else { MUTED }));
                            }
                        });
                        row.col(|ui| {
                            let n = outbox.as_ref().map(|o| o.lock().unwrap().pending_count_for_batch(id)).unwrap_or(0);
                            if n > 0 {
                                ui.colored_label(AMBER, n.to_string());
                            } else {
                                ui.colored_label(MUTED, "-");
                            }
                        });
                        row.col(|ui| {
                            if ui.button("▶ Open").clicked() {
                                action = Action::Open(b.clone());
                            }
                            let this_dl = matches!(self.work.downloads.get(&id), Some((_, _, _, false, _)));
                            if this_dl && downloading {
                                if ui.button("✖ Cancel download").clicked() {
                                    action = Action::Cancel;
                                }
                            } else if ui
                                .add_enabled(!downloading && self.is_online(), egui::Button::new("⬇ Download for offline"))
                                .on_hover_text("Save all images of this batch on this PC so you can work without network")
                                .clicked()
                            {
                                action = Action::Download(id);
                            }
                        });
                        // Double-click anywhere on the row (not on a button) opens the batch.
                        if row.response().double_clicked() && matches!(action, Action::None) {
                            action = Action::Open(b.clone());
                        }
                    });
                });
        });

        match action {
            Action::Open(b) => self.open_batch(&b),
            Action::OpenAdmin(b) => self.open_admin_batch(&b),
            Action::Download(id) => {
                if let Some(b) = &self.backend {
                    self.work.downloads.insert(id, (0, 0, 0, false, None));
                    crate::worker::start_download(b, id);
                }
            }
            Action::Cancel => {
                if let Some(b) = &self.backend {
                    b.cancel_download.store(true, Ordering::Relaxed);
                }
            }
            Action::None => {}
        }

        self.ui_work_dialogs(ctx);
    }

    /// Admins: every batch with progress and QA issues. Review happens inside a batch.
    fn ui_admin_batches(&mut self, ui: &mut egui::Ui, action: &mut Action) {
        if self.work.loading && self.work.batches.is_none() {
            ui.centered_and_justified(|ui| ui.spinner());
            return;
        }
        if let Some(e) = &self.work.error {
            if self.work.batches.is_none() {
                ui.colored_label(RED, format!("Could not load batches: {e}"));
                return;
            }
        }
        let Some(list) = self.work.batches.clone() else { return };
        if self.work.from_cache {
            ui.colored_label(AMBER, "Could not refresh from the server. Showing the last copy saved on this PC. Numbers may be out of date.");
        }

        // ---------- summary line ----------
        let total: i64 = list.iter().map(|b| b.total_images).sum();
        let done: i64 = list.iter().map(|b| b.annotated_images).sum();
        let verified: i64 = list.iter().map(|b| b.verified_images).sum();
        let qa: i64 = list.iter().map(|b| b.qa_issues).sum();
        ui.horizontal(|ui| {
            ui.label(RichText::new(format!("{} batches", list.len())).strong());
            ui.separator();
            ui.label(RichText::new(format!("Images: {total}")).strong());
            ui.separator();
            ui.label(RichText::new(format!("Annotated: {done}")).color(EMERALD).strong());
            ui.separator();
            ui.label(RichText::new(format!("Verified: {verified}")).color(VIOLET).strong());
            ui.separator();
            ui.label(RichText::new(format!("QA issues: {qa}")).color(if qa > 0 { AMBER } else { MUTED }).strong());
            ui.separator();
            ui.label(RichText::new(format!("Offline cache: {}", human_bytes(self.work.cache_size))).color(MUTED));
            if ui.small_button("Clear cache").on_hover_text("Delete downloaded images from this PC. Unsynced work is kept.").clicked() {
                self.work.confirm_clear_cache = true;
            }
            let (_, failed) = self.outbox_counts();
            if failed > 0 && ui.small_button(RichText::new(format!("⚠ {failed} rejected changes")).color(RED)).clicked() {
                self.work.show_failed = true;
            }
            ui.separator();
            let server = self.cfg.server_url.clone();
            self.update_line(ui, &server);
        });
        ui.add_space(6.0);

        if list.is_empty() {
            ui.add_space(40.0);
            ui.vertical_centered(|ui| ui.label(RichText::new("No batches yet").size(18.0)));
            return;
        }

        let downloading = self.backend.as_ref().map(|b| b.downloading.load(Ordering::Relaxed)).unwrap_or(false);
        let outbox = self.backend.as_ref().map(|b| b.outbox.clone());
        TableBuilder::new(ui)
            .striped(true)
            .resizable(true)
            .sense(egui::Sense::click())
            .cell_layout(egui::Layout::left_to_right(egui::Align::Center))
            .column(Column::remainder().at_least(220.0).clip(true))
            .column(Column::exact(100.0))
            .column(Column::exact(90.0))
            .column(Column::exact(70.0))
            .column(Column::exact(80.0))
            .column(Column::exact(80.0))
            .column(Column::exact(150.0))
            .column(Column::exact(80.0))
            .column(Column::exact(110.0))
            .column(Column::exact(70.0))
            .column(Column::exact(250.0))
            .header(26.0, |mut h| {
                for t in ["Batch", "Type", "Status", "Images", "Annotated", "Verified", "Progress", "QA issues", "Offline copy", "To sync", ""] {
                    h.col(|ui| {
                        ui.strong(t);
                    });
                }
            })
            .body(|body| {
                body.rows(30.0, list.len(), |mut row| {
                    let b = &list[row.index()];
                    let id = b.id;
                    row.col(|ui| {
                        ui.label(RichText::new(&b.name).strong()).on_hover_text(format!("Batch #{id}. Double-click the row to open."));
                    });
                    row.col(|ui| {
                        ui.label(b.batch_type.replace('_', " "));
                    });
                    row.col(|ui| {
                        ui.label(RichText::new(b.status.replace('_', " ")).color(MUTED));
                    });
                    row.col(|ui| {
                        ui.label(b.total_images.to_string());
                    });
                    row.col(|ui| {
                        ui.colored_label(EMERALD, b.annotated_images.to_string());
                    });
                    row.col(|ui| {
                        ui.colored_label(VIOLET, b.verified_images.to_string());
                    });
                    row.col(|ui| {
                        let pct = if b.total_images > 0 { b.annotated_images as f32 / b.total_images as f32 } else { 0.0 };
                        ui.add(egui::ProgressBar::new(pct).desired_width(140.0).text(format!("{:.0}%", pct * 100.0)).fill(Color32::from_rgb(0, 0xaa, 0)));
                    });
                    row.col(|ui| {
                        if b.qa_issues > 0 {
                            ui.colored_label(AMBER, format!("⚠ {}", b.qa_issues));
                        } else {
                            ui.colored_label(MUTED, "-");
                        }
                    });
                    row.col(|ui| match self.work.downloads.get(&id) {
                        Some((done, total, _, false, _)) => {
                            ui.label(RichText::new(format!("⬇ {done}/{total}")).color(BLUE_INFO));
                        }
                        _ => {
                            let n = self.work.offline_counts.get(&id).copied().unwrap_or(0);
                            let full = n as i64 >= b.total_images && b.total_images > 0;
                            ui.label(RichText::new(format!("{n}/{}", b.total_images)).color(if full { EMERALD } else { MUTED }));
                        }
                    });
                    row.col(|ui| {
                        let n = outbox.as_ref().map(|o| o.lock().unwrap().pending_count_for_batch(id)).unwrap_or(0);
                        if n > 0 {
                            ui.colored_label(AMBER, n.to_string());
                        } else {
                            ui.colored_label(MUTED, "-");
                        }
                    });
                    row.col(|ui| {
                        if ui.button("▶ Open").clicked() {
                            *action = Action::OpenAdmin(b.clone());
                        }
                        let this_dl = matches!(self.work.downloads.get(&id), Some((_, _, _, false, _)));
                        if this_dl && downloading {
                            if ui.button("✖ Cancel download").clicked() {
                                *action = Action::Cancel;
                            }
                        } else if ui
                            .add_enabled(!downloading && self.is_online(), egui::Button::new("⬇ Download for offline"))
                            .on_hover_text("Save all images of this batch on this PC so you can review without network")
                            .clicked()
                        {
                            *action = Action::Download(id);
                        }
                    });
                    // Double-click anywhere on the row (not on a button) opens the batch.
                    if row.response().double_clicked() && matches!(action, Action::None) {
                        *action = Action::OpenAdmin(b.clone());
                    }
                });
            });
    }

    fn ui_work_dialogs(&mut self, ctx: &egui::Context) {
        if self.confirm_logout {
            let (pending, _) = self.outbox_counts();
            let mut close = false;
            let mut go = false;
            egui::Modal::new(egui::Id::new("confirm_logout")).show(ctx, |ui| {
                ui.set_width(420.0);
                ui.heading("Log out?");
                ui.label(format!("{pending} change(s) are not on the server yet."));
                ui.label("They stay saved on this PC and will be sent the next time this user logs in here.");
                ui.horizontal(|ui| {
                    if ui.button("Log out anyway").clicked() {
                        go = true;
                    }
                    if ui.button("Cancel").clicked() {
                        close = true;
                    }
                });
            });
            if go {
                self.confirm_logout = false;
                self.logout();
            } else if close {
                self.confirm_logout = false;
            }
        }

        if self.work.confirm_clear_cache {
            let mut close = false;
            let mut go = false;
            egui::Modal::new(egui::Id::new("confirm_clear_cache")).show(ctx, |ui| {
                ui.set_width(420.0);
                ui.heading("Clear offline cache?");
                ui.label("Downloaded images will be deleted from this PC. Unsynced work is kept.");
                ui.horizontal(|ui| {
                    if ui.button("Clear").clicked() {
                        go = true;
                    }
                    if ui.button("Cancel").clicked() {
                        close = true;
                    }
                });
            });
            if go {
                if let Some(b) = &self.backend {
                    b.store.clear_cache();
                    self.work.cache_size = b.store.cache_size();
                }
                self.work.confirm_clear_cache = false;
                self.refresh_work();
            } else if close {
                self.work.confirm_clear_cache = false;
            }
        }

        if self.work.show_failed {
            let failed = self.backend.as_ref().map(|b| b.outbox.lock().unwrap().failed.clone()).unwrap_or_default();
            let mut close = false;
            let mut clear = false;
            egui::Modal::new(egui::Id::new("failed")).show(ctx, |ui| {
                ui.set_width(640.0);
                ui.heading("Changes the server rejected");
                ui.label(RichText::new("Usually the image was reassigned to someone else or deleted. Tell your admin if this looks wrong.").color(MUTED));
                if let Some(b) = &self.backend {
                    ui.label(RichText::new(format!("Full details are kept in {}", b.store.failed_path().display())).small().color(MUTED));
                }
                egui::ScrollArea::vertical().max_height(360.0).show(ui, |ui| {
                    egui::Grid::new("failed_grid").striped(true).num_columns(4).show(ui, |ui| {
                        ui.strong("Image");
                        ui.strong("Batch");
                        ui.strong("Change");
                        ui.strong("Error");
                        ui.end_row();
                        for f in &failed {
                            ui.label(f.item.image_id.to_string());
                            ui.label(f.item.batch_id.to_string());
                            ui.label(f.item.kind.describe());
                            ui.label(&f.error);
                            ui.end_row();
                        }
                    });
                });
                ui.horizontal(|ui| {
                    if ui.button("Close").clicked() {
                        close = true;
                    }
                    if ui.button("Dismiss all").clicked() {
                        clear = true;
                    }
                });
            });
            if clear {
                if let Some(b) = &self.backend {
                    b.outbox.lock().unwrap().clear_failed();
                }
                self.work.show_failed = false;
            } else if close {
                self.work.show_failed = false;
            }
        }
    }
}
