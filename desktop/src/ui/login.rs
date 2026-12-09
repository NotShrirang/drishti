use eframe::egui::{self, RichText};

use super::*;
use crate::api::normalize_base_url;
use crate::app::App;

impl App {
    pub fn ui_login(&mut self, ctx: &egui::Context) {
        egui::CentralPanel::default().frame(egui::Frame::new().fill(BG_DARK)).show(ctx, |ui| {
            let h = ui.available_height();
            ui.add_space((h / 2.0 - 260.0).max(20.0));
            ui.vertical_centered(|ui| {
                egui::Frame::new().fill(BG).stroke(egui::Stroke::new(1.0, BORDER)).inner_margin(28.0).corner_radius(6.0).show(ui, |ui| {
                    ui.set_width(340.0);
                    ui.vertical_centered(|ui| {
                        if let Some(logo) = &self.logo {
                            ui.add(egui::Image::new(logo).fit_to_exact_size(egui::vec2(72.0, 72.0)).corner_radius(10));
                        }
                        ui.label(RichText::new("Drishti").size(26.0).strong());
                        ui.label(RichText::new("Log in to annotate or review").color(MUTED));
                    });
                    ui.add_space(16.0);
                    ui.with_layout(egui::Layout::top_down(egui::Align::LEFT), |ui| {
                    let l = &mut self.login;
                    ui.label("Username");
                    let u = ui.add_enabled(!l.busy, egui::TextEdit::singleline(&mut l.username).desired_width(f32::INFINITY));
                    if l.username.is_empty() && !l.busy && !u.has_focus() && ui.memory(|m| m.focused().is_none()) {
                        u.request_focus();
                    }
                    ui.add_space(4.0);
                    ui.label("Password");
                    let p = ui.add_enabled(!l.busy, egui::TextEdit::singleline(&mut l.password).password(true).desired_width(f32::INFINITY));
                    if !l.username.is_empty() && l.password.is_empty() && !l.busy && ui.memory(|m| m.focused().is_none()) {
                        p.request_focus();
                    }
                    let enter = (u.lost_focus() || p.lost_focus()) && ui.input(|i| i.key_pressed(egui::Key::Enter));

                    ui.add_space(10.0);
                    let can = !l.busy && !l.username.trim().is_empty() && !l.password.is_empty() && !l.server.trim().is_empty();
                    let clicked = ui
                        .add_enabled(can, egui::Button::new(RichText::new(if l.busy { "Logging in..." } else { "Log in" }).strong()).min_size(egui::vec2(ui.available_width(), 34.0)))
                        .clicked();

                    if let Some(e) = &l.error {
                        ui.add_space(6.0);
                        ui.colored_label(RED, e);
                    }

                    ui.add_space(12.0);
                    egui::CollapsingHeader::new(RichText::new("Advanced").color(MUTED)).id_salt("advanced").show(ui, |ui| {
                        ui.label("Server address");
                        ui.add_enabled(!l.busy, egui::TextEdit::singleline(&mut l.server).hint_text("http://192.168.1.10:8000/api").desired_width(f32::INFINITY));
                        let norm = normalize_base_url(&l.server);
                        if !norm.is_empty() && norm != l.server.trim() {
                            ui.label(RichText::new(format!("Will use: {norm}")).small().color(MUTED));
                        }
                    });

                    if (clicked || enter) && can {
                        l.busy = true;
                        l.error = None;
                        crate::worker::spawn_login(l.server.clone(), l.username.trim().to_string(), l.password.clone(), self.tx.clone(), ctx.clone());
                    }
                    });
                });
                ui.add_space(8.0);
                let server = self.login.server.clone();
                ui.horizontal(|ui| {
                    // Centre the row: measure once, then pad on the left.
                    let w = ui.memory(|m| m.data.get_temp::<f32>(egui::Id::new("upd_row_w"))).unwrap_or(0.0);
                    ui.add_space(((ui.available_width() - w) / 2.0).max(0.0));
                    let start = ui.cursor().min.x;
                    self.update_line(ui, &server);
                    let used = ui.min_rect().max.x - start;
                    if (used - w).abs() > 1.0 {
                        ui.memory_mut(|m| m.data.insert_temp(egui::Id::new("upd_row_w"), used));
                        ui.ctx().request_repaint();
                    }
                });
                ui.add_space(4.0);
                self.update_button(ui, false);
            });
        });
    }
}
