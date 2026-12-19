//! First screen after login: the list of projects, then a plain table of the batches of one project
//! ("My Work" for annotators, "Batches" for admins).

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
    /// Show the batches of this project.
    OpenProject(i64),
    /// Back to the project list.
    Projects,
}

impl App {
    pub fn ui_work(&mut self, ctx: &egui::Context) {
        let mut action = Action::None;

        // The project list comes from the loaded batches, so it also works offline.
        let projects = self.work_projects();
        if let (Some(k), Some(rows)) = (self.work.project, &projects) {
            // The open project is gone after a refresh (deleted, or nothing assigned in it any more).
            if !rows.iter().any(|p| p.key == k) {
                self.work.project = None;
            }
        }
        let open_project = self.work.project.and_then(|k| projects.as_ref()?.iter().find(|p| p.key == k).cloned());

        egui::TopBottomPanel::top("work_top").frame(egui::Frame::new().fill(BG_DARK).inner_margin(8.0)).show(ctx, |ui| {
            ui.horizontal(|ui| {
                if let Some(logo) = &self.logo {
                    ui.add(egui::Image::new(logo).fit_to_exact_size(egui::vec2(24.0, 24.0)).corner_radius(4));
                }
                ui.label(RichText::new("Drishti").size(18.0).strong());
                ui.separator();
                match &open_project {
                    Some(p) => {
                        if ui.button("◀ Projects").clicked() {
                            action = Action::Projects;
                        }
                        ui.label(RichText::new(&p.name).size(16.0).strong());
                        ui.label(RichText::new(if self.is_admin() { "Batches" } else { "My Work" }).color(MUTED));
                    }
                    None => {
                        ui.label(RichText::new("Projects").size(16.0));
                    }
                }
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
                    if ui.button("⚙ Settings").on_hover_text("Disk space each batch uses on this PC").clicked() {
                        self.open_settings();
                    }
                    if ui.button("Shortcuts").on_hover_text("See the keyboard shortcuts and set your own").clicked() {
                        self.open_keys_dialog();
                    }
                    if self.notif_button(ui) {
                        self.toggle_notifications();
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
            if self.work.project.is_none() {
                self.ui_projects(ui, projects, &mut action);
                return;
            }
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
            let Some(mut w) = self.work.data.clone() else { return };
            // Only the batches of the open project, and the numbers for them.
            if let Some(k) = self.work.project {
                w.batches.retain(|b| b.batch.project_key() == k);
                w.total_assigned = w.batches.iter().map(|b| b.total).sum();
                w.completed = w.batches.iter().map(|b| b.completed).sum();
                w.pending = w.batches.iter().map(|b| b.pending).sum();
            }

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
                if ui.small_button("Manage").on_hover_text("See and remove what is saved on this PC, per batch").clicked() {
                    self.open_settings();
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
            // A download the app started by itself gives way to one the user asks for.
            let downloading = self.backend.as_ref().map(|b| b.downloading.load(Ordering::Relaxed) && !b.dl_auto.load(Ordering::Relaxed)).unwrap_or(false);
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
                            if b.batch.is_classification() {
                                classification_tag(ui);
                            }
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
                    crate::worker::start_download(b, id, false);
                }
            }
            Action::Cancel => {
                if let Some(b) = &self.backend {
                    b.stop_download();
                }
            }
            Action::OpenProject(k) => self.work.project = Some(k),
            Action::Projects => self.work.project = None,
            Action::None => {}
        }

        self.ui_work_dialogs(ctx);
    }

    /// The projects of this user, grouped from the loaded batches. None while nothing is loaded.
    fn work_projects(&self) -> Option<Vec<ProjectRow>> {
        if self.is_admin() {
            self.work.batches.as_ref().map(|l| project_rows(l.iter().map(|b| (b, b.total_images, b.annotated_images))))
        } else {
            self.work.data.as_ref().map(|w| project_rows(w.batches.iter().map(|b| (&b.batch, b.total, b.completed))))
        }
    }

    /// First screen: one row per project. Opening a project shows its batches.
    fn ui_projects(&mut self, ui: &mut egui::Ui, projects: Option<Vec<ProjectRow>>, action: &mut Action) {
        let admin = self.is_admin();
        let Some(rows) = projects else {
            if self.work.loading {
                ui.centered_and_justified(|ui| ui.spinner());
            } else if let Some(e) = &self.work.error {
                ui.colored_label(RED, format!("Could not load your projects: {e}"));
            }
            return;
        };
        if self.work.from_cache {
            ui.colored_label(AMBER, "Could not refresh from the server. Showing the last copy saved on this PC. Numbers may be out of date.");
        }

        // ---------- summary line ----------
        let batches: usize = rows.iter().map(|p| p.batches).sum();
        let total: i64 = rows.iter().map(|p| p.total).sum();
        let done: i64 = rows.iter().map(|p| p.done).sum();
        ui.horizontal(|ui| {
            ui.label(RichText::new(format!("{} projects", rows.len())).strong());
            ui.separator();
            ui.label(RichText::new(format!("{batches} batches")).strong());
            ui.separator();
            ui.label(RichText::new(format!("{}: {total}", if admin { "Images" } else { "Assigned" })).strong());
            ui.separator();
            ui.label(RichText::new(format!("Done: {done}")).color(EMERALD).strong());
            ui.separator();
            ui.label(RichText::new(format!("Offline cache: {}", human_bytes(self.work.cache_size))).color(MUTED));
            if ui.small_button("Manage").on_hover_text("See and remove what is saved on this PC, per batch").clicked() {
                self.open_settings();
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

        if rows.is_empty() {
            ui.add_space(40.0);
            ui.vertical_centered(|ui| {
                if admin {
                    ui.label(RichText::new("No batches yet").size(18.0));
                } else {
                    ui.label(RichText::new("No assignments yet").size(18.0));
                    ui.label(RichText::new("You don't have any images assigned to you yet. Contact your admin.").color(MUTED));
                }
            });
            return;
        }

        // ---------- table ----------
        TableBuilder::new(ui)
            .striped(true)
            .resizable(true)
            .sense(egui::Sense::click())
            .cell_layout(egui::Layout::left_to_right(egui::Align::Center))
            .column(Column::remainder().at_least(220.0).clip(true))
            .column(Column::exact(80.0))
            .column(Column::exact(90.0))
            .column(Column::exact(90.0))
            .column(Column::exact(90.0))
            .column(Column::exact(150.0))
            .column(Column::exact(100.0))
            .header(26.0, |mut h| {
                let third = if admin { "Verified" } else { "Pending" };
                for t in ["Project", "Batches", if admin { "Images" } else { "Assigned" }, "Done", third, "Progress", ""] {
                    h.col(|ui| {
                        ui.strong(t);
                    });
                }
            })
            .body(|body| {
                body.rows(30.0, rows.len(), |mut row| {
                    let p = &rows[row.index()];
                    row.col(|ui| {
                        ui.label(RichText::new(&p.name).strong()).on_hover_text("Double-click the row to open.");
                        if p.classification {
                            classification_tag(ui);
                        }
                    });
                    row.col(|ui| {
                        ui.label(p.batches.to_string());
                    });
                    row.col(|ui| {
                        ui.label(p.total.to_string());
                    });
                    row.col(|ui| {
                        ui.colored_label(EMERALD, p.done.to_string());
                    });
                    row.col(|ui| {
                        if admin {
                            ui.colored_label(VIOLET, p.verified.to_string());
                        } else {
                            ui.colored_label(AMBER, (p.total - p.done).max(0).to_string());
                        }
                    });
                    row.col(|ui| {
                        let pct = if p.total > 0 { p.done as f32 / p.total as f32 } else { 0.0 };
                        ui.add(egui::ProgressBar::new(pct).desired_width(140.0).text(format!("{:.0}%", pct * 100.0)).fill(Color32::from_rgb(0, 0xaa, 0)));
                    });
                    row.col(|ui| {
                        if ui.button("▶ Open").clicked() {
                            *action = Action::OpenProject(p.key);
                        }
                    });
                    if row.response().double_clicked() && matches!(action, Action::None) {
                        *action = Action::OpenProject(p.key);
                    }
                });
            });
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
        let Some(mut list) = self.work.batches.clone() else { return };
        // Only the batches of the open project.
        if let Some(k) = self.work.project {
            list.retain(|b| b.project_key() == k);
        }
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
            if ui.small_button("Manage").on_hover_text("See and remove what is saved on this PC, per batch").clicked() {
                self.open_settings();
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

        let downloading = self.backend.as_ref().map(|b| b.downloading.load(Ordering::Relaxed) && !b.dl_auto.load(Ordering::Relaxed)).unwrap_or(false);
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
                        if b.is_classification() {
                            classification_tag(ui);
                        }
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
                    // Stop saving batches in the background too. A batch starts again when
                    // one of its images is opened after the next start of the app.
                    for batch in b.store.auto_downloads() {
                        b.forget_download(batch);
                    }
                    b.store.clear_cache();
                    self.work.cache_size = b.store.cache_size();
                }
                self.work.downloads.clear();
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
