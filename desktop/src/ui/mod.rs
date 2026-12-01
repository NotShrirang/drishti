pub mod annotate;
pub mod canvas;
pub mod class_popup;
pub mod images;
pub mod login;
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

impl App {
    /// "● Online" / "● Offline", plus how many changes wait to be sent.
    pub fn connection_badge(&self, ui: &mut egui::Ui) {
        let (pending, failed) = self.outbox_counts();
        let online = self.is_online();
        let (c, t) = if online { (EMERALD, "⏺ Online") } else { (RED, "⏺ Offline") };
        ui.label(RichText::new(t).color(c).strong()).on_hover_text(if online {
            "Connected to the server"
        } else {
            "Server not reachable. You can keep working. Changes are saved on this PC and sent later."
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

    /// "Restart to update" button when an update is downloaded. Nothing otherwise.
    /// `sep` draws a separator before it, only when there is something to show.
    pub fn update_button(&mut self, ui: &mut egui::Ui, sep: bool) {
        use crate::update::State;
        let st = self.updater.state();
        if sep && matches!(st, State::Ready { .. } | State::Downloading(_)) {
            ui.separator();
        }
        match st {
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
            State::Idle | State::Ready { .. } | State::Downloading(_) => {}
        }
        if !matches!(st, State::Disabled | State::Checking | State::Downloading(_)) && ui.small_button("Check for updates").clicked() {
            self.updater.check(server);
        }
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
