pub mod annotate;
pub mod canvas;
pub mod class_popup;
pub mod images;
pub mod keys;
pub mod login;
pub mod review;
pub mod work;

use eframe::egui::{self, Color32, RichText, Stroke};

use crate::app::App;

// Colours taken from the PyQt stylesheet.
pub const BG: Color32 = Color32::from_rgb(0x2b, 0x2b, 0x2b);
pub const BG_DARK: Color32 = Color32::from_rgb(0x1e, 0x1e, 0x1e);
pub const BUTTON: Color32 = Color32::from_rgb(0x3c, 0x3c, 0x3c);
pub const BUTTON_HOVER: Color32 = Color32::from_rgb(0x4c, 0x4c, 0x4c);
pub const BUTTON_PRESSED: Color32 = Color32::from_rgb(0x2c, 0x2c, 0x2c);
pub const BORDER: Color32 = Color32::from_rgb(0x55, 0x55, 0x55);
pub const SELECTION: Color32 = Color32::from_rgb(0x0d, 0x47, 0xa1);
pub const GREEN: Color32 = Color32::from_rgb(0x00, 0xff, 0x00);
pub const ORANGE: Color32 = Color32::from_rgb(0xff, 0xaa, 0x00);
pub const BLUE_INFO: Color32 = Color32::from_rgb(0x00, 0xaa, 0xff);
pub const DARK_GREEN: Color32 = Color32::from_rgb(0x00, 0x64, 0x00);
pub const RED: Color32 = Color32::from_rgb(0xf8, 0x71, 0x71);
pub const AMBER: Color32 = Color32::from_rgb(0xfb, 0xbf, 0x24);
pub const EMERALD: Color32 = Color32::from_rgb(0x34, 0xd3, 0x99);
pub const VIOLET: Color32 = Color32::from_rgb(0xa7, 0x8b, 0xfa);
pub const MUTED: Color32 = Color32::from_rgb(0x9a, 0x9a, 0x9a);

/// Dark "Fusion" look of the PyQt app. Animations are off to save CPU on slow PCs.
pub fn apply_style(ctx: &egui::Context) {
    let mut v = egui::Visuals::dark();
    v.panel_fill = BG;
    v.window_fill = BG;
    v.extreme_bg_color = BG_DARK;
    v.faint_bg_color = Color32::from_rgb(0x33, 0x33, 0x33);
    v.override_text_color = Some(Color32::WHITE);
    v.selection.bg_fill = SELECTION;
    v.selection.stroke = Stroke::new(1.0, Color32::WHITE);
    v.window_stroke = Stroke::new(1.0, BORDER);
    v.window_shadow = egui::Shadow::NONE;
    v.popup_shadow = egui::Shadow::NONE;
    let r = egui::CornerRadius::same(3);
    v.widgets.noninteractive.bg_stroke = Stroke::new(1.0, BORDER);
    v.widgets.inactive.bg_fill = BUTTON;
    v.widgets.inactive.weak_bg_fill = BUTTON;
    v.widgets.inactive.bg_stroke = Stroke::new(1.0, BORDER);
    v.widgets.inactive.corner_radius = r;
    v.widgets.hovered.bg_fill = BUTTON_HOVER;
    v.widgets.hovered.weak_bg_fill = BUTTON_HOVER;
    v.widgets.hovered.bg_stroke = Stroke::new(1.0, Color32::from_gray(0x77));
    v.widgets.hovered.corner_radius = r;
    v.widgets.active.bg_fill = BUTTON_PRESSED;
    v.widgets.active.weak_bg_fill = BUTTON_PRESSED;
    v.widgets.active.corner_radius = r;
    v.widgets.open.weak_bg_fill = BUTTON;
    ctx.set_visuals(v);

    ctx.style_mut(|s| {
        s.animation_time = 0.0;
        // Labels must not catch clicks meant for table rows and list items.
        s.interaction.selectable_labels = false;
        s.spacing.button_padding = egui::vec2(8.0, 5.0);
        s.spacing.item_spacing = egui::vec2(6.0, 5.0);
        s.spacing.scroll.floating = false;
        s.spacing.scroll.bar_width = 12.0;
        s.text_styles.insert(egui::TextStyle::Body, egui::FontId::proportional(14.0));
        s.text_styles.insert(egui::TextStyle::Button, egui::FontId::proportional(14.0));
        s.text_styles.insert(egui::TextStyle::Small, egui::FontId::proportional(12.0));
        s.text_styles.insert(egui::TextStyle::Heading, egui::FontId::proportional(20.0));
    });
    ctx.options_mut(|o| o.zoom_with_keyboard = false);
}

/// Small tag next to the name of a classification project or batch.
pub fn classification_tag(ui: &mut egui::Ui) {
    ui.label(RichText::new("Classification").color(VIOLET).small())
        .on_hover_text("Each image gets one class. There are no boxes to draw.");
}

pub fn full_button(ui: &mut egui::Ui, text: impl Into<egui::WidgetText>, enabled: bool) -> egui::Response {
    ui.add_enabled(enabled, egui::Button::new(text).min_size(egui::vec2(ui.available_width(), 28.0)))
}

/// Left aligned list row like a QListWidget item: optional colour swatch, text, selection highlight.
/// Drawn by hand because it is cheaper than nested widgets and egui centres sized labels.
pub fn list_row(ui: &mut egui::Ui, selected: bool, swatch: Option<Color32>, text: impl Into<egui::WidgetText>, height: f32) -> egui::Response {
    let (rect, resp) = ui.allocate_exact_size(egui::vec2(ui.available_width(), height), egui::Sense::click());
    if ui.is_rect_visible(rect) {
        let p = ui.painter();
        if selected {
            p.rect_filled(rect, 0.0, SELECTION);
        } else if resp.hovered() {
            p.rect_filled(rect, 0.0, BUTTON);
        }
        let mut x = rect.min.x + 4.0;
        if let Some(c) = swatch {
            let s = egui::Rect::from_center_size(egui::pos2(x + 5.0, rect.center().y), egui::vec2(10.0, 10.0));
            p.rect_filled(s, 1.0, c);
            x += 16.0;
        }
        let galley = text.into().into_galley(ui, Some(egui::TextWrapMode::Truncate), rect.max.x - x - 2.0, egui::TextStyle::Body);
        p.galley(egui::pos2(x, rect.center().y - galley.size().y / 2.0), galley, Color32::WHITE);
    }
    resp
}

pub fn status_color(status: &str, review: &str) -> Color32 {
    match (status, review) {
        (_, "flagged") => RED,
        (_, "rectified") => ORANGE,
        ("verified", _) => VIOLET,
        ("skipped", _) => BLUE_INFO,
        ("annotated", _) => EMERALD,
        ("being_annotated", _) => AMBER,
        _ => MUTED,
    }
}

pub fn human_bytes(n: u64) -> String {
    let n = n as f64;
    if n > 1e9 {
        format!("{:.2} GB", n / 1e9)
    } else if n > 1e6 {
        format!("{:.1} MB", n / 1e6)
    } else if n > 1e3 {
        format!("{:.0} KB", n / 1e3)
    } else {
        format!("{n:.0} B")
    }
}

/// "45 s", "4 min 20 s", "12 min", "2 h 5 min". For countdowns.
pub fn fmt_wait(secs: f64) -> String {
    let s = secs.max(0.0).ceil() as i64;
    if s < 60 {
        format!("{s} s")
    } else if s < 600 {
        format!("{} min {:02} s", s / 60, s % 60)
    } else if s < 3600 {
        format!("{} min", (s + 30) / 60)
    } else {
        format!("{} h {} min", s / 3600, (s % 3600) / 60)
    }
}

impl App {
    /// "● Online" / "● Offline", plus how many changes wait to be sent.
    pub fn connection_badge(&self, ui: &mut egui::Ui) {
        let (pending, failed) = self.outbox_counts();
        let online = self.is_online();
        let (c, t) = if online { (EMERALD, "⏺ Online") } else { (RED, "⏺ Offline") };
        let next = self.backend.as_ref().and_then(|b| b.next_check_in());
        ui.label(RichText::new(t).color(c).strong()).on_hover_text(if online {
            "Connected to the server".to_string()
        } else {
            let when = match next {
                Some(s) => format!("Next check for the server in {}.", fmt_wait(s as f64)),
                None => "Checking for the server now.".to_string(),
            };
            format!("Server not reachable. You can keep working. Changes are saved on this PC and sent later.\n{when} Refresh on My Work checks right away.")
        });
        if pending > 0 {
            ui.label(RichText::new(format!("⟳ {pending} to sync")).color(AMBER))
                .on_hover_text("Changes saved on this PC that are not on the server yet");
        } else {
            ui.label(RichText::new("✔ All synced").color(MUTED));
        }
        if failed > 0 {
            ui.label(RichText::new(format!("⚠ {failed} rejected")).color(RED))
                .on_hover_text("The server refused these changes. See the list on My Work.");
        }
    }

    /// "Update to vX" when a newer version is on the server, "Restart to update" when one is
    /// downloaded. Nothing otherwise. `sep` draws a separator before it, only when there is
    /// something to show.
    pub fn update_button(&mut self, ui: &mut egui::Ui, sep: bool) {
        use crate::update::State;
        let st = self.updater.state();
        if sep && matches!(st, State::Ready { .. } | State::Downloading(_) | State::Available { .. }) {
            ui.separator();
        }
        match st {
            State::Available { version, .. } => {
                if ui.button(format!("⬆ Update to v{version}")).on_hover_text("A new version is available. Click to see what's new.").clicked() {
                    self.update_prompt.open = true;
                }
            }
            State::Ready { version, notes } => {
                let b = egui::Button::new(RichText::new(format!("⬆ Restart to update (v{version})")).strong().color(Color32::WHITE))
                    .fill(Color32::from_rgb(0x1f, 0x6f, 0xb5));
                let mut tip = format!("Version {version} is downloaded. Your work is saved first.\nIf you don't restart now, it starts next time you open the app.");
                if !notes.trim().is_empty() {
                    tip.push_str(&format!("\n\nWhat's new:\n{}", notes.trim()));
                }
                if ui.add(b).on_hover_text(tip).clicked() {
                    let ctx = ui.ctx().clone();
                    self.restart_for_update(&ctx);
                }
            }
            State::Downloading(v) => {
                ui.label(RichText::new(format!("⬇ Downloading update v{v}...")).color(MUTED));
            }
            _ => {}
        }
    }

    /// "App v0.1.0 · Up to date · Check for updates", for My Work and the login screen.
    pub fn update_line(&mut self, ui: &mut egui::Ui, server: &str) {
        use crate::update::{State, VERSION};
        ui.label(RichText::new(format!("App v{VERSION}")).color(MUTED));
        let st = self.updater.state();
        match &st {
            State::Disabled => {
                ui.label(RichText::new("(auto update off)").color(MUTED)).on_hover_text("This build has no update key. Builds made with packaging/build.sh have one.");
            }
            State::Checking => {
                ui.label(RichText::new("Checking for updates...").color(MUTED));
            }
            State::UpToDate => {
                ui.label(RichText::new("✔ Up to date").color(MUTED));
            }
            State::Failed(e) => {
                ui.label(RichText::new("⚠ Update check failed").color(AMBER)).on_hover_text(e);
            }
            State::Available { version, .. } => {
                ui.label(RichText::new(format!("v{version} available")).color(BLUE_INFO));
            }
            State::Idle | State::Ready { .. } | State::Downloading(_) => {}
        }
        if !matches!(st, State::Disabled | State::Checking | State::Downloading(_)) && ui.small_button("Check for updates").clicked() {
            self.updater.check(server);
        }
    }

    /// "Update available" popup. The user can update now, be asked again next start ("Later"),
    /// or never be asked about this version again ("Skip this version").
    pub fn ui_update_popup(&mut self, ctx: &egui::Context) {
        use crate::update::{State, VERSION};
        if self.relogin.is_some() {
            return;
        }
        let st = self.updater.state();

        // ---------- after "Update now" ----------
        if self.update_prompt.installing {
            match st {
                State::Ready { .. } => {
                    self.update_prompt.installing = false;
                    self.restart_for_update(ctx);
                }
                State::Checking | State::Downloading(_) => {
                    let mut hide = false;
                    egui::Modal::new(egui::Id::new("update_progress")).show(ctx, |ui| {
                        ui.set_width(380.0);
                        ui.heading("Updating");
                        ui.horizontal(|ui| {
                            ui.spinner();
                            ui.label("Downloading the new version...");
                        });
                        ui.label(RichText::new("The app restarts by itself when it's done. Your work is saved first.").color(MUTED));
                        ui.add_space(4.0);
                        if ui.button("Keep working").on_hover_text("The download goes on. A \"Restart to update\" button shows up when it's ready.").clicked() {
                            hide = true;
                        }
                    });
                    if hide {
                        self.update_prompt.installing = false;
                    }
                }
                State::Failed(e) => {
                    let (mut retry, mut close) = (false, false);
                    egui::Modal::new(egui::Id::new("update_failed")).show(ctx, |ui| {
                        ui.set_width(420.0);
                        ui.heading("Update failed");
                        ui.colored_label(RED, &e);
                        ui.label(RichText::new("Nothing changed. You can keep using this version.").color(MUTED));
                        ui.horizontal(|ui| {
                            retry = ui.button("Try again").clicked();
                            close = ui.button("Close").clicked();
                        });
                    });
                    if retry {
                        self.updater.download();
                    } else if close {
                        self.update_prompt.installing = false;
                    }
                }
                // The release was taken down meanwhile, or the server says we are up to date.
                _ => self.update_prompt.installing = false,
            }
            return;
        }

        // ---------- the question ----------
        let State::Available { version, notes } = st else {
            self.update_prompt.open = false;
            return;
        };
        let p = &self.update_prompt;
        let asked_away = self.cfg.skipped_update == version || p.later.as_deref() == Some(version.as_str());
        // Don't pop up by itself in the middle of drawing boxes. It shows when the user leaves.
        if !p.open && (asked_away || self.screen == crate::app::Screen::Annotate) {
            return;
        }

        #[derive(PartialEq)]
        enum Pick {
            None,
            Now,
            Later,
            Skip,
        }
        let mut pick = Pick::None;
        egui::Modal::new(egui::Id::new("update_available")).show(ctx, |ui| {
            ui.set_width(460.0);
            ui.heading("Update available");
            ui.label(format!("Version {version} is out. You have version {VERSION}."));
            if !notes.trim().is_empty() {
                ui.add_space(6.0);
                ui.label(RichText::new("What's new").strong());
                egui::Frame::new().fill(BG_DARK).inner_margin(8.0).corner_radius(4.0).show(ui, |ui| {
                    egui::ScrollArea::vertical().max_height(200.0).show(ui, |ui| {
                        ui.set_width(ui.available_width());
                        ui.label(notes.trim());
                    });
                });
            }
            ui.add_space(6.0);
            ui.label(RichText::new("Updating saves your work, then restarts the app. Unsynced changes are kept.").color(MUTED));
            ui.add_space(8.0);
            ui.horizontal(|ui| {
                let now = egui::Button::new(RichText::new("Update now").strong().color(Color32::WHITE)).fill(Color32::from_rgb(0x1f, 0x6f, 0xb5));
                if ui.add(now).clicked() {
                    pick = Pick::Now;
                }
                if ui.button("Later").on_hover_text("Ask again the next time the app starts").clicked() {
                    pick = Pick::Later;
                }
                if ui.button("Skip this version").on_hover_text("Don't ask about this version again. You can still update from the button in the top bar.").clicked() {
                    pick = Pick::Skip;
                }
            });
        });
        // Escape means "Later". A click outside does nothing: the popup can appear just as the
        // user clicks somewhere, and that must not answer it for them.
        if pick == Pick::None && ctx.input(|i| i.key_pressed(egui::Key::Escape)) {
            pick = Pick::Later;
        }
        match pick {
            Pick::None => {}
            Pick::Now => {
                self.update_prompt = crate::app::UpdatePrompt { installing: true, ..Default::default() };
                self.updater.download();
            }
            Pick::Later => {
                self.update_prompt.open = false;
                self.update_prompt.later = Some(version);
            }
            Pick::Skip => {
                self.update_prompt.open = false;
                self.cfg.skipped_update = version;
                self.cfg.save();
            }
        }
    }

    /// A bar at the top of every screen while a server downtime is planned or running.
    pub fn ui_downtime(&mut self, ctx: &egui::Context) {
        let Some(info) = self.downtime.info.clone() else { return };
        let (start, end) = (info.until_start(), info.until_end());
        let online = self.is_online();
        // The planned end has passed and the server answers: nothing to say. The next
        // answer from the server removes the entry.
        if end <= 0.0 && online {
            return;
        }
        let about = format!("about {} min", info.expected_minutes.max(1));
        let (headline, colour) = if start > 0.0 {
            (format!("⚠ Server maintenance in {} ({about}).", fmt_wait(start)), AMBER)
        } else if end > 0.0 {
            (format!("⚠ Server maintenance is running. Back in about {}.", fmt_wait(end)), AMBER)
        } else {
            ("⚠ Server maintenance is taking longer than planned.".to_string(), RED)
        };
        let advice = if start > 0.0 {
            "You can keep working. The app continues offline and sends your changes when the server is back."
        } else {
            "Keep working. Your changes are saved on this PC and sent when the server is back."
        };
        let saved = match self.downtime.prepare {
            Some((_, 0, _)) => Some("Your next images are already saved on this PC.".to_string()),
            Some((done, total, false)) => Some(format!("Saving your next images for offline work: {done} of {total}")),
            Some((done, _, true)) => Some(format!("{done} of your next images are saved for offline work.")),
            None if start > 0.0 => Some("Getting your next images ready for offline work...".to_string()),
            None => None,
        };
        let has_notes = !info.notes.trim().is_empty();
        egui::TopBottomPanel::top("downtime_bar")
            .frame(egui::Frame::new().fill(Color32::from_rgb(0x3d, 0x2f, 0x0a)).inner_margin(egui::Margin::symmetric(10, 6)))
            .show(ctx, |ui| {
                ui.horizontal_wrapped(|ui| {
                    ui.label(RichText::new(headline).color(colour).strong());
                    ui.label(advice);
                    if let Some(t) = saved {
                        ui.label(RichText::new(t).color(MUTED));
                    }
                    if has_notes {
                        let label = if self.downtime.show_notes { "Hide what's new" } else { "What's new" };
                        if ui.small_button(label).clicked() {
                            self.downtime.show_notes = !self.downtime.show_notes;
                        }
                    }
                });
                if has_notes && self.downtime.show_notes {
                    ui.label(info.notes.trim());
                }
            });
        // Keep the countdown moving: every second near the start, else every 10 seconds.
        let step = if start > 0.0 && start < 600.0 { 1 } else { 10 };
        ctx.request_repaint_after(std::time::Duration::from_secs(step));
    }

    pub fn ui_toast(&mut self, ctx: &egui::Context) {
        let Some((msg, _, error)) = self.toast.clone() else { return };
        egui::Area::new(egui::Id::new("toast"))
            .anchor(egui::Align2::CENTER_TOP, egui::vec2(0.0, 12.0))
            .order(egui::Order::Foreground)
            .show(ctx, |ui| {
                egui::Frame::new()
                    .fill(if error { Color32::from_rgb(0x5c, 0x1a, 0x1a) } else { Color32::from_rgb(0x1a, 0x3c, 0x5c) })
                    .stroke(Stroke::new(1.0, BORDER))
                    .inner_margin(10.0)
                    .corner_radius(4.0)
                    .show(ui, |ui| {
                        ui.set_max_width(700.0);
                        if ui.add(egui::Label::new(RichText::new(msg).strong()).sense(egui::Sense::click())).clicked() {
                            self.toast = None;
                        }
                    });
            });
    }

    /// Shown when the server says the token is no longer valid (7 day expiry).
    pub fn ui_relogin(&mut self, ctx: &egui::Context) {
        let Some(r) = self.relogin.as_mut() else { return };
        let mut submit = false;
        let mut logout = false;
        egui::Modal::new(egui::Id::new("relogin")).show(ctx, |ui| {
            ui.set_width(360.0);
            ui.heading("Session expired");
            ui.label(format!("Please enter the password for {} to continue.", r.username));
            ui.label(RichText::new("Your unsynced work is safe on this PC.").color(MUTED));
            ui.add_space(6.0);
            let resp = ui.add(egui::TextEdit::singleline(&mut r.password).password(true).hint_text("Password").desired_width(f32::INFINITY));
            if !r.busy && resp.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter)) {
                submit = true;
            }
            if let Some(e) = &r.error {
                ui.colored_label(RED, e);
            }
            ui.horizontal(|ui| {
                if ui.add_enabled(!r.busy, egui::Button::new(if r.busy { "Logging in..." } else { "Log in" })).clicked() {
                    submit = true;
                }
                if ui.button("Log out").clicked() {
                    logout = true;
                }
            });
        });
        if submit && !r.password.is_empty() {
            r.busy = true;
            r.error = None;
            crate::worker::spawn_login(r.server.clone(), r.username.clone(), r.password.clone(), self.tx.clone(), ctx.clone());
        }
        if logout {
            self.relogin = None;
            self.logout();
        }
    }
}
