//! "Keyboard shortcuts" window: the user gives their own keys to the actions.

use eframe::egui::{self, Event, Key, RichText};

use super::*;
use crate::app::{App, KeysDialog};
use crate::keys::{Action, Combo, KeyMap, MAX_KEYS};

/// What the user pressed while the window waited for a key.
enum Got {
    Combo(Combo),
    /// Ctrl+C, Ctrl+V or Ctrl+X. The system turns these into copy, paste and cut.
    Clipboard,
}

impl App {
    pub fn open_keys_dialog(&mut self) {
        self.keys_dialog = Some(KeysDialog::default());
    }

    fn save_keys(&self) {
        if let Some(b) = &self.backend {
            b.store.save_keys(&self.keys);
        }
    }

    /// While the window waits for a key: take the next key press and give it to the action.
    /// Runs before the screens are drawn, so the key does nothing else.
    pub fn capture_key(&mut self, ctx: &egui::Context) {
        let Some(action) = self.keys_dialog.as_ref().and_then(|d| d.capture) else {
            return;
        };
        let got = ctx.input_mut(|i| {
            let mut got = None;
            for e in &i.events {
                match e {
                    Event::Key { key, pressed: true, repeat: false, modifiers, .. } if got.is_none() => {
                        got = Some(Got::Combo(Combo::from_event(*key, modifiers)));
                    }
                    Event::Copy | Event::Cut | Event::Paste(_) if got.is_none() => got = Some(Got::Clipboard),
                    _ => {}
                }
            }
            i.events.retain(|e| !matches!(e, Event::Key { .. } | Event::Text(_) | Event::Copy | Event::Cut | Event::Paste(_)));
            got
        });
        let Some(got) = got else {
            return;
        };
        let mut note = None;
        match got {
            Got::Combo(c) if c == Combo::plain(Key::Escape) => {}
            Got::Combo(c) if !c.is_reserved() => {
                let lost = self.keys.add(action, c);
                if !lost.is_empty() {
                    let names: Vec<String> = lost.iter().map(|a| format!("\"{}\"", a.title())).collect();
                    note = Some(format!("{} was taken from {}.", c.label(), names.join(" and ")));
                }
                self.save_keys();
            }
            _ => note = Some("Ctrl+C, Ctrl+V and Ctrl+X are fixed. They copy and paste boxes.".to_string()),
        }
        if let Some(d) = self.keys_dialog.as_mut() {
            d.capture = None;
            d.note = note;
        }
    }

    pub fn ui_keys_dialog(&mut self, ctx: &egui::Context) {
        let Some(mut d) = self.keys_dialog.take() else {
            return;
        };
        let mut groups: Vec<(&str, Vec<Action>)> = vec![
            ("Move", vec![Action::Next, Action::Prev, Action::ResetZoom]),
            ("Boxes", vec![Action::Save, Action::Delete, Action::Undo, Action::Redo, Action::ToggleBoxes, Action::ShowBoxes, Action::Deselect, Action::ToggleAi]),
            ("Classification", vec![Action::ClearClass]),
        ];
        if self.is_admin() {
            groups.push(("Review", vec![Action::VerifyNext, Action::SkipNext]));
        }
        groups.push(("Pick a class", (0..9).map(Action::Class).collect()));

        let mut close = false;
        let mut changed = false;
        let max_h = (ctx.screen_rect().height() - 290.0).max(160.0);
        let modal = egui::Modal::new(egui::Id::new("keys_dialog")).show(ctx, |ui| {
            ui.set_width(540.0);
            ui.heading("Keyboard shortcuts");
            ui.label(RichText::new(format!("These keys are yours. Other users of this PC keep their own. An action can have up to {MAX_KEYS} keys.")).color(MUTED));
            ui.add_space(4.0);
            // A fixed height and a note line that is always there: the window must not move
            // while the user clicks in it.
            egui::ScrollArea::vertical().max_height(max_h).auto_shrink([false, false]).show(ui, |ui| {
                for (title, actions) in &groups {
                    ui.add_space(6.0);
                    ui.label(RichText::new(*title).strong().color(BLUE_INFO));
                    egui::Grid::new(*title).num_columns(2).spacing([16.0, 4.0]).min_col_width(210.0).show(ui, |ui| {
                        for a in actions {
                            ui.label(a.title());
                            ui.horizontal(|ui| {
                                changed |= key_row(ui, &mut self.keys, &mut d, *a);
                            });
                            ui.end_row();
                        }
                    });
                }
            });
            ui.add_space(6.0);
            ui.label(RichText::new(d.note.as_deref().unwrap_or(" ")).color(AMBER));
            ui.label(RichText::new("Fixed keys: Ctrl+C and Ctrl+V copy and paste boxes. The class list that opens after you draw a box always uses 1 to 9.").color(MUTED).small());
            ui.add_space(6.0);
            ui.horizontal(|ui| {
                if d.confirm_reset {
                    ui.label("Put every key back to the default?");
                    if ui.button("Yes, reset").clicked() {
                        self.keys = KeyMap::default();
                        d.confirm_reset = false;
                        d.capture = None;
                        d.note = Some("All keys are back to the defaults.".to_string());
                        changed = true;
                    }
                    if ui.button("No").clicked() {
                        d.confirm_reset = false;
                    }
                } else if ui.add_enabled(!self.keys.is_default(), egui::Button::new("Reset to defaults")).clicked() {
                    d.confirm_reset = true;
                }
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if ui.button("Close").clicked() {
                        close = true;
                    }
                });
            });
        });
        if changed {
            self.save_keys();
        }
        // Esc while the window waits for a key only stops the waiting. `capture_key` removed
        // that key press already, so the window does not see it here.
        if close || modal.should_close() {
            return;
        }
        // The window needs a few frames to find its place. Draw them right away. Without
        // this it would move at the user's first click.
        if d.frames < 6 {
            d.frames += 1;
            ctx.request_repaint();
        }
        self.keys_dialog = Some(d);
    }
}

/// The keys of one action as buttons. A click on a key removes it. Returns true on a change.
fn key_row(ui: &mut egui::Ui, keys: &mut KeyMap, d: &mut KeysDialog, a: Action) -> bool {
    let mut changed = false;
    let combos: Vec<Combo> = keys.combos(a).to_vec();
    for c in &combos {
        if ui.add(egui::Button::new(format!("{}  ✖", c.label())).small()).on_hover_text("Remove this key").clicked() {
            keys.remove(a, *c);
            d.note = None;
            changed = true;
        }
    }
    if d.capture == Some(a) {
        ui.label(RichText::new("Press a key...").color(AMBER).strong());
        if ui.small_button("Cancel").clicked() {
            d.capture = None;
        }
    } else if combos.len() < MAX_KEYS {
        if ui.add_enabled(d.capture.is_none(), egui::Button::new("+ Add key").small()).clicked() {
            d.capture = Some(a);
            d.note = None;
        }
    }
    if combos.is_empty() && d.capture != Some(a) {
        ui.label(RichText::new("no key").color(MUTED).small());
    }
    changed
}
