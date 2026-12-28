//! Things shown on every screen: the "server not reachable" ribbon, the notifications
//! list, and the Settings window (disk use per batch).

use eframe::egui::{self, Color32, RichText};

use super::*;
use crate::app::{App, Screen};
use crate::models::Notification;

impl App {
    /// A ribbon across the top while the server can't be reached, and while images wait
    /// for the user to solve a merge conflict.
    pub fn ui_ribbon(&mut self, ctx: &egui::Context) {
        if self.screen == Screen::Login {
            return;
        }
        let Some(b) = self.backend.clone() else { return };
        let online = b.is_online();
        let conflicts = self.conflict_count();
        if online && conflicts == 0 {
            return;
        }
        let (pending, _) = self.outbox_counts();
        let fill = if online { Color32::from_rgb(0x45, 0x32, 0x0c) } else { Color32::from_rgb(0x5c, 0x1a, 0x1a) };
        // The image on screen already shows its own conflict bar. "Open" is for the others.
        let here = self.screen == Screen::Annotate
            && self.ann.image_id.is_some_and(|id| b.outbox.lock().unwrap().conflict_for(id).is_some());
        let others = conflicts - usize::from(here);
        let mut open = false;
        egui::TopBottomPanel::top("ribbon").frame(egui::Frame::new().fill(fill).inner_margin(egui::Margin::symmetric(10, 6))).show(ctx, |ui| {
            if !online {
                let kind = b.down_kind();
                ui.horizontal_wrapped(|ui| {
                    let text = if pending == 0 {
                        format!("{}. You can keep working. Your changes are saved on this PC.", kind.title())
                    } else {
                        format!("{}. Your changes are saved on this PC ({pending} waiting)", kind.title())
                    };
                    ui.label(RichText::new(text).color(Color32::WHITE).strong().size(15.0));
                    let when = match b.next_check_in() {
                        Some(s) => format!("Next try in {}.", fmt_wait(s as f64)),
                        None => "Trying now...".to_string(),
                    };
                    ui.label(RichText::new(when).color(Color32::from_gray(0xdd)));
                    if ui.small_button("Try now").on_hover_text("Check for the server right away").clicked() {
                        b.retry_now();
                    }
                });
                ui.label(RichText::new(kind.hint()).color(Color32::from_gray(0xdd)));
            }
            if conflicts > 0 {
                let what = if conflicts == 1 { "1 image has".to_string() } else { format!("{conflicts} images have") };
                ui.horizontal_wrapped(|ui| {
                    ui.label(
                        RichText::new(format!("⚠ {what} a merge conflict: someone else changed the boxes. Open it to pick which boxes to keep."))
                            .color(AMBER)
                            .strong(),
                    );
                    if others > 0 {
                        let text = if here { "Open the next one" } else { "Open" };
                        if ui
                            .button(RichText::new(text).strong())
                            .on_hover_text("Go to the image with the merge conflict")
                            .clicked()
                        {
                            open = true;
                        }
                    }
                });
            }
        });
        if open {
            self.open_next_conflict(ctx);
        }
    }

    /// The bell in the top bar, with the number of unread notifications. Hidden on an old
    /// server that has none. Returns true when clicked: then call `toggle_notifications`.
    pub fn notif_button(&self, ui: &mut egui::Ui) -> bool {
        if self.notifications.is_none() {
            return false;
        }
        let n = self.unread();
        let text = if n > 0 { RichText::new(format!("🔔 {n}")).color(AMBER).strong() } else { RichText::new("🔔").color(MUTED) };
        let tip = if n > 0 { format!("{n} unread notification(s)") } else { "Notifications".to_string() };
        ui.button(text).on_hover_text(tip).clicked()
    }

    pub fn toggle_notifications(&mut self) {
        self.notif_open = !self.notif_open;
        if self.notif_open {
            if let Some(b) = &self.backend {
                b.refresh_notifications();
            }
        }
    }

    /// The notifications list. It opens only from the bell. A click on a message with an
    /// image opens that image.
    pub fn ui_notifications(&mut self, ctx: &egui::Context) {
        if !self.notif_open || self.screen == Screen::Login {
            return;
        }
        let Some(list) = self.notifications.clone() else {
            self.notif_open = false;
            return;
        };
        let mut open = true;
        let mut clicked: Option<Notification> = None;
        let mut all_read = false;
        egui::Window::new("Notifications")
            .open(&mut open)
            .collapsible(false)
            .resizable(false)
            .default_width(440.0)
            .anchor(egui::Align2::RIGHT_TOP, egui::vec2(-10.0, 48.0))
            .show(ctx, |ui| {
                ui.horizontal(|ui| {
                    ui.label(RichText::new(format!("{} unread", list.unread)).color(MUTED));
                    if ui.add_enabled(list.unread > 0, egui::Button::new("Mark all as read").small()).clicked() {
                        all_read = true;
                    }
                });
                ui.separator();
                if list.results.is_empty() {
                    ui.label(RichText::new("Nothing yet.").color(MUTED));
                    return;
                }
                egui::ScrollArea::vertical().max_height(420.0).show(ui, |ui| {
                    ui.set_width(420.0);
                    for n in &list.results {
                        let when = n.created_at.replace('T', " ").chars().take(16).collect::<String>();
                        let fill = if n.read { BG } else { Color32::from_rgb(0x1a, 0x2c, 0x44) };
                        let r = egui::Frame::new().fill(fill).inner_margin(6.0).corner_radius(3.0).show(ui, |ui| {
                            ui.set_width(ui.available_width());
                            let text = if n.read { RichText::new(&n.text) } else { RichText::new(&n.text).strong() };
                            ui.label(text);
                            ui.horizontal(|ui| {
                                ui.label(RichText::new(when).small().color(MUTED));
                                if n.image.is_some() {
                                    ui.label(RichText::new("Click to open the image").small().color(BLUE_INFO));
                                }
                            });
                        });
                        let r = ui.interact(r.response.rect, egui::Id::new(("notif", n.id)), egui::Sense::click());
                        if r.clicked() {
                            clicked = Some(n.clone());
                        }
                        ui.add_space(3.0);
                    }
                });
            });
        if all_read {
            self.mark_notifications_read(None);
        }
        if !open {
            self.notif_open = false;
        }
        if let Some(n) = clicked {
            self.open_notification(ctx, &n);
        }
    }

    /// Settings: how much disk each batch uses on this PC, and a way to remove it.
    pub fn ui_settings(&mut self, ctx: &egui::Context) {
        if self.settings.is_none() || self.screen == Screen::Login {
            return;
        }
        let batches = self.my_batches();
        let mut open = true;
        let mut remove: Option<i64> = None;
        let mut ask: Option<Option<i64>> = None;
        let mut clear_all = false;
        let s = self.settings.as_ref().unwrap();
        egui::Window::new("Settings").open(&mut open).collapsible(false).resizable(false).default_width(560.0).show(ctx, |ui| {
            ui.label(RichText::new("Saved on this PC").strong().size(16.0));
            ui.label(
                RichText::new("Each batch you open is saved on this PC, so you can keep working when the server is down. A batch is removed by itself once all its images are done and verified. Your changes that are not on the server yet are never removed.")
                    .color(MUTED),
            );
            ui.add_space(6.0);
            let Some((rows, total)) = &s.disk else {
                ui.horizontal(|ui| {
                    ui.spinner();
                    ui.label("Measuring...");
                });
                return;
            };
            egui::ScrollArea::vertical().max_height(360.0).show(ui, |ui| {
                egui::Grid::new("disk_grid").striped(true).num_columns(4).min_col_width(60.0).show(ui, |ui| {
                    ui.strong("Batch");
                    ui.strong("Images");
                    ui.strong("Disk");
                    ui.label("");
                    ui.end_row();
                    for (id, name) in &batches {
                        let (bytes, n) = rows.iter().find(|r| r.0 == *id).map(|r| (r.1, r.2)).unwrap_or((0, 0));
                        ui.label(name);
                        ui.label(n.to_string());
                        ui.label(human_bytes(bytes));
                        if bytes == 0 {
                            ui.label(RichText::new("-").color(MUTED));
                        } else if s.confirm_remove == Some(*id) {
                            ui.horizontal(|ui| {
                                ui.label("Remove?");
                                if ui.small_button("Yes").clicked() {
                                    remove = Some(*id);
                                }
                                if ui.small_button("No").clicked() {
                                    ask = Some(None);
                                }
                            });
                        } else if ui.small_button("Remove").on_hover_text("Delete the images and boxes of this batch from this PC").clicked() {
                            ask = Some(Some(*id));
                        }
                        ui.end_row();
                    }
                });
            });
            ui.add_space(6.0);
            ui.horizontal(|ui| {
                ui.label(RichText::new(format!("All saved images: {}", human_bytes(*total))).strong());
                if ui.small_button("Clear everything").on_hover_text("Delete all saved images. Unsynced work is kept.").clicked() {
                    clear_all = true;
                }
            });
        });
        if let Some(a) = ask {
            if let Some(s) = self.settings.as_mut() {
                s.confirm_remove = a;
            }
        }
        if let Some(id) = remove {
            self.remove_batch_copy(id);
        }
        if clear_all {
            self.work.confirm_clear_cache = true;
            self.settings = None;
        }
        if !open {
            self.settings = None;
        }
    }
}
