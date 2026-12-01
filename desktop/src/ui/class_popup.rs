//! "Select Class for Box" popup. Same behaviour as the PyQt ClassPopupDialog:
//! search box with focus, list of "idx: name", Enter or double-click to accept,
//! keys 1-9 pick a class directly, Esc or Cancel closes it.

use eframe::egui::{self, Color32, Event, Key, Modifiers, RichText};

use crate::models::ClassLabel;

#[derive(Clone, Copy, Debug)]
pub enum PopupTarget {
    NewBox,
    Edit(usize),
}

pub enum PopupResult {
    None,
    Chosen(usize),
    Cancelled,
}

pub struct ClassPopup {
    pub target: PopupTarget,
    search: String,
    highlight: usize,
    first_frame: bool,
}

impl ClassPopup {
    pub fn new(target: PopupTarget, preselect: Option<usize>) -> Self {
        Self { target, search: String::new(), highlight: preselect.unwrap_or(0), first_frame: true }
    }

    pub fn show(&mut self, ctx: &egui::Context, classes: &[ClassLabel], color_of: &dyn Fn(&ClassLabel) -> Color32) -> PopupResult {
        // Digits pick a class directly. Remove them from the event stream first so they are not
        // typed into the search box.
        let mut digit: Option<usize> = None;
        ctx.input_mut(|i| {
            for (n, k) in [Key::Num1, Key::Num2, Key::Num3, Key::Num4, Key::Num5, Key::Num6, Key::Num7, Key::Num8, Key::Num9]
                .into_iter()
                .enumerate()
            {
                if i.consume_key(Modifiers::NONE, k) {
                    digit = Some(n);
                }
            }
            i.events.retain(|e| !matches!(e, Event::Text(t) if t.chars().all(|c| c.is_ascii_digit())));
        });
        if let Some(d) = digit {
            if d < classes.len() {
                return PopupResult::Chosen(d);
            }
        }

        let q = self.search.to_lowercase();
        let filtered: Vec<usize> = (0..classes.len()).filter(|&i| q.is_empty() || classes[i].name.to_lowercase().contains(&q)).collect();
        if !filtered.contains(&self.highlight) {
            self.highlight = filtered.first().copied().unwrap_or(0);
        }
        let pos = filtered.iter().position(|&i| i == self.highlight).unwrap_or(0);

        let (up, down, enter, esc) = ctx.input_mut(|i| {
            (
                i.consume_key(Modifiers::NONE, Key::ArrowUp),
                i.consume_key(Modifiers::NONE, Key::ArrowDown),
                i.consume_key(Modifiers::NONE, Key::Enter),
                i.consume_key(Modifiers::NONE, Key::Escape),
            )
        });
        if esc {
            return PopupResult::Cancelled;
        }
        if up && pos > 0 {
            self.highlight = filtered[pos - 1];
        }
        if down && pos + 1 < filtered.len() {
            self.highlight = filtered[pos + 1];
        }
        if enter && !filtered.is_empty() {
            return PopupResult::Chosen(self.highlight);
        }

        let mut result = PopupResult::None;
        let modal = egui::Modal::new(egui::Id::new("class_popup")).show(ctx, |ui| {
            ui.set_width(400.0);
            ui.vertical_centered(|ui| {
                ui.label(RichText::new("Select Class for Box").size(18.0).strong());
            });
            ui.add_space(6.0);
            ui.horizontal(|ui| {
                ui.label("Search:");
                let r = ui.add(egui::TextEdit::singleline(&mut self.search).desired_width(f32::INFINITY));
                if self.first_frame {
                    r.request_focus();
                    self.first_frame = false;
                }
            });
            ui.add_space(4.0);
            let row_h = 26.0;
            egui::Frame::new().stroke(egui::Stroke::new(1.0, Color32::from_gray(0x55))).show(ui, |ui| {
                egui::ScrollArea::vertical().max_height(480.0).auto_shrink([false, true]).show_rows(ui, row_h, filtered.len(), |ui, range| {
                    for &ci in &filtered[range] {
                        let c = &classes[ci];
                        let selected = ci == self.highlight;
                        let text = if ci < 9 { format!("{}: {}   [{}]", c.class_id, c.name, ci + 1) } else { format!("{}: {}", c.class_id, c.name) };
                        let r = super::list_row(ui, selected, Some(color_of(c)), RichText::new(text).size(15.0), row_h);
                        if selected && (up || down) {
                            r.scroll_to_me(None);
                        }
                        if r.clicked() {
                            self.highlight = ci;
                        }
                        if r.double_clicked() {
                            result = PopupResult::Chosen(ci);
                        }
                    }
                });
            });
            ui.add_space(6.0);
            ui.columns(2, |cols| {
                if cols[0].add_sized([cols[0].available_width(), 28.0], egui::Button::new("OK")).clicked() && !filtered.is_empty() {
                    result = PopupResult::Chosen(self.highlight);
                }
                if cols[1].add_sized([cols[1].available_width(), 28.0], egui::Button::new("Cancel")).clicked() {
                    result = PopupResult::Cancelled;
                }
            });
        });
        if matches!(result, PopupResult::None) && modal.should_close() {
            result = PopupResult::Cancelled;
        }
        result
    }
}
