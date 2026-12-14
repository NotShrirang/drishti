//! Annotate screen. Same layout as the PyQt Drishti window:
//! canvas on the left, a 350 px panel on the right, status bar with progress at the bottom.

use eframe::egui::{self, Color32, Key, RichText};

use super::canvas::{CanvasEvent, CanvasInput};
use crate::keys::{Action, KeyMap};
use super::class_popup::{ClassPopup, PopupResult, PopupTarget};
use super::*;
use crate::app::{parse_color, App};
use crate::models::*;

impl App {
    fn handle_annotate_keys(&mut self, ctx: &egui::Context) {
        if self.ann.popup.is_some()
            || self.ann.confirm_clear
            || self.ann.flag_dialog.is_some()
            || self.relogin.is_some()
            || self.keys_dialog.is_some()
            || ctx.wants_keyboard_input()
        {
            return;
        }
        // The keys below are the user's own (see keys.rs). The defaults are named here.
        // Admins: Ctrl+E = Verify & Next, like the webapp.
        if self.is_admin() && ctx.input_mut(|i| self.keys.pressed(i, Action::VerifyNext)) && !self.ann.canvas.is_busy() {
            self.verify_and_next(ctx);
            return;
        }
        // Admins: Ctrl+K = Skip & Next.
        if self.is_admin() && ctx.input_mut(|i| self.keys.pressed(i, Action::SkipNext)) && !self.ann.canvas.is_busy() {
            self.skip_and_next(ctx);
            return;
        }
        // Classification: a number key picks the class and opens the next image. There are
        // no boxes, so the box keys (copy, paste, undo, delete box, save) do nothing here.
        if self.is_classification() {
            let keys = &self.keys;
            let (digit, zoom, next, prev, clear) = ctx.input_mut(|i| {
                (
                    keys.class_pressed(i),
                    keys.pressed(i, Action::ResetZoom),
                    keys.pressed(i, Action::Next),
                    keys.pressed(i, Action::Prev),
                    keys.pressed(i, Action::ClearClass),
                )
            });
            if zoom {
                self.ann.canvas.reset_zoom();
            }
            if let Some(d) = digit {
                self.classify(ctx, Some(d));
            } else if clear {
                self.classify(ctx, None);
            } else if next {
                self.next_image(ctx);
            } else if prev {
                self.prev_image(ctx);
            }
            return;
        }
        // egui turns Ctrl+C / Ctrl+V into Copy / Paste events, not key presses.
        let (copy, paste) = ctx.input(|i| {
            let mut c = false;
            let mut p = false;
            for e in &i.events {
                match e {
                    egui::Event::Copy => c = true,
                    egui::Event::Paste(_) => p = true,
                    _ => {}
                }
            }
            (c, p)
        });
        if copy {
            self.copy_boxes(ctx);
        }
        if paste {
            self.paste_boxes(ctx);
        }

        let keys = &self.keys;
        let (digit, zoom, next, prev, save, del, hide, show, undo, redo, esc) = ctx.input_mut(|i| {
            (
                keys.class_pressed(i),
                keys.pressed(i, Action::ResetZoom),
                keys.pressed(i, Action::Next),
                keys.pressed(i, Action::Prev),
                keys.pressed(i, Action::Save),
                keys.pressed(i, Action::Delete),
                keys.pressed(i, Action::ToggleBoxes),
                keys.pressed(i, Action::ShowBoxes),
                keys.pressed(i, Action::Undo),
                keys.pressed(i, Action::Redo),
                keys.pressed(i, Action::Deselect),
            )
        });
        if zoom {
            self.ann.canvas.reset_zoom();
        }

        if let Some(d) = digit {
            if let Some(c) = self.classes().get(d).cloned() {
                self.ann.current_class = Some(d);
                self.status(ctx, format!("✔ Selected class: {}", c.name));
            }
        }
        if save {
            self.manual_save(ctx);
        }
        if del {
            self.delete_selected(ctx);
        }
        if hide {
            // Webapp behaviour: Ctrl+H toggles.
            self.ann.boxes_visible = !self.ann.boxes_visible;
            let msg = if self.ann.boxes_visible { "Boxes shown".to_string() } else { format!("All boxes hidden ({} to show)", self.keys.label(Action::ShowBoxes)) };
            self.status(ctx, msg);
        }
        if show {
            self.ann.boxes_visible = true;
            let n = self.ann.boxes.len();
            self.status(ctx, format!("Showing {n} box{}", if n == 1 { "" } else { "es" }));
        }
        if undo {
            self.undo(ctx);
        }
        if redo {
            self.redo(ctx);
        }
        if esc {
            self.ann.canvas.selected = None;
        }
        if self.ann.canvas.is_busy() {
            return;
        }
        if next {
            self.next_image(ctx);
        } else if prev {
            self.prev_image(ctx);
        }
    }

    pub fn ui_annotate(&mut self, ctx: &egui::Context) {
        if self.list.is_none() {
            self.screen = crate::app::Screen::Work;
            return;
        }
        self.handle_annotate_keys(ctx);
        // Any pointer or key input counts as activity for time tracking.
        if ctx.input(|i| !i.events.is_empty()) {
            self.track_activity();
        }

        let classes: Vec<ClassLabel> = self.classes().to_vec();
        let color_of_class = |c: &ClassLabel| parse_color(&c.color, c.class_id);

        self.ui_status_bar(ctx);
        self.ui_right_panel(ctx, &classes);
        self.ui_problem_banner(ctx);

        // ---------- canvas ----------
        let mut events = Vec::new();
        let draw_color = self.ann.current_class.and_then(|i| classes.get(i)).map(color_of_class).unwrap_or(canvas::SELECTED);
        egui::CentralPanel::default().frame(egui::Frame::new().fill(canvas::CANVAS_BG)).show(ctx, |ui| {
            if self.ann.loading {
                ui.centered_and_justified(|ui| {
                    ui.label(RichText::new("Loading image...").color(MUTED).size(16.0));
                });
                return;
            }
            if let Some(e) = &self.ann.error {
                ui.centered_and_justified(|ui| {
                    ui.colored_label(RED, format!("{e}\n\nPress D for the next image."));
                });
                return;
            }
            // No box drawing on a classification image.
            let interactive = self.ann.popup.is_none() && !self.ann.confirm_clear && self.ann.flag_dialog.is_none() && self.relogin.is_none() && !self.is_classification();
            let color_of = |a: &Annotation| parse_color(&a.class_color, a.class_id);
            let ann = &mut self.ann;
            events = ann.canvas.show(
                ui,
                CanvasInput {
                    texture: ann.texture.as_ref(),
                    image_size: ann.image_size,
                    boxes: &mut ann.boxes,
                    boxes_visible: ann.boxes_visible,
                    labels_visible: ann.labels_visible,
                    filter_class: ann.filter_class,
                    keep_aspect: self.cfg.keep_aspect,
                    draw_color,
                    interactive,
                    color_of: &color_of,
                },
            );
        });

        for ev in events {
            match ev {
                CanvasEvent::BoxDrawn(r) => {
                    if classes.is_empty() {
                        self.ann.canvas.pending = None;
                        self.toast(ctx, "This batch has no classes yet. Ask your data admin to add them.", true);
                    } else {
                        self.ann.pending_box = Some(r);
                        self.ann.popup = Some(ClassPopup::new(PopupTarget::NewBox, self.ann.current_class));
                    }
                }
                CanvasEvent::EditLabel(i) => {
                    let pre = classes.iter().position(|c| c.id == self.ann.boxes[i].class_label);
                    self.ann.popup = Some(ClassPopup::new(PopupTarget::Edit(i), pre));
                }
                CanvasEvent::BeginEdit => self.push_undo(),
                CanvasEvent::Modified => {
                    // A moved or resized box is a new judgement. Its old QA result no longer applies.
                    if let Some(b) = self.ann.canvas.selected.and_then(|i| self.ann.boxes.get_mut(i)) {
                        b.quality_status.clear();
                    }
                    self.mark_changed(ctx);
                }
            }
        }

        // ---------- class popup ----------
        if let Some(mut p) = self.ann.popup.take() {
            match p.show(ctx, &classes, &color_of_class) {
                PopupResult::None => self.ann.popup = Some(p),
                PopupResult::Chosen(ci) => match p.target {
                    PopupTarget::NewBox => {
                        if let Some(r) = self.ann.pending_box.take() {
                            self.push_undo();
                            self.ann.boxes.push(App::make_annotation(&classes[ci], r));
                            self.mark_changed(ctx);
                        }
                        self.ann.canvas.pending = None;
                    }
                    PopupTarget::Edit(i) => self.set_box_class(ctx, i, ci),
                },
                PopupResult::Cancelled => {
                    if matches!(p.target, PopupTarget::NewBox) {
                        self.status(ctx, "Box cancelled - no class selected");
                    }
                    self.ann.pending_box = None;
                    self.ann.canvas.pending = None;
                }
            }
        }

        // ---------- clear all confirm ----------
        if self.ann.confirm_clear {
            let mut yes = false;
            let mut no = false;
            egui::Modal::new(egui::Id::new("confirm_clear")).show(ctx, |ui| {
                ui.heading("Clear All");
                ui.label("Delete all bounding boxes?");
                ui.horizontal(|ui| {
                    if ui.button("Yes").clicked() {
                        yes = true;
                    }
                    if ui.button("No").clicked() || ui.input(|i| i.key_pressed(Key::Escape)) {
                        no = true;
                    }
                });
            });
            if yes {
                self.clear_all(ctx);
                self.ann.confirm_clear = false;
            } else if no {
                self.ann.confirm_clear = false;
            }
        }

        self.ui_flag_dialog(ctx);
    }

    /// Admins: "Flag as wrong" with a reason. The annotator sees the reason on the image.
    fn ui_flag_dialog(&mut self, ctx: &egui::Context) {
        let Some(reason) = self.ann.flag_dialog.as_mut() else { return };
        const QUICK: [&str; 5] = ["Missing boxes", "Wrong class", "Boxes not tight", "Extra boxes on nothing", "Duplicate boxes"];
        let (mut go, mut close) = (false, false);
        egui::Modal::new(egui::Id::new("flag_dialog")).show(ctx, |ui| {
            ui.set_width(460.0);
            ui.heading("🚩 Flag as wrong");
            ui.label("Tell the annotator what to fix. They see this text on the image.");
            ui.add_space(4.0);
            let mut picked = false;
            ui.horizontal_wrapped(|ui| {
                for q in QUICK {
                    if ui.small_button(q).clicked() {
                        if !reason.trim().is_empty() {
                            reason.push_str(", ");
                        }
                        reason.push_str(q);
                        picked = true;
                    }
                }
            });
            let mut out = egui::TextEdit::multiline(reason).hint_text("For example: two cars on the left have no box").desired_rows(3).desired_width(f32::INFINITY).show(ui);
            // Focus the box when the dialog opens, and after a quick reason, with the cursor at the end.
            let first = ui.ctx().memory_mut(|m| {
                let id = egui::Id::new("flag_dialog_open");
                let seen = m.data.get_temp::<bool>(id).unwrap_or(false);
                m.data.insert_temp(id, true);
                !seen
            });
            if first || picked {
                out.response.request_focus();
                let end = egui::text::CCursor::new(reason.chars().count());
                out.state.cursor.set_char_range(Some(egui::text::CCursorRange::one(end)));
                out.state.store(ui.ctx(), out.response.id);
            }
            ui.horizontal(|ui| {
                let ok = !reason.trim().is_empty();
                go = ui.add_enabled(ok, egui::Button::new(RichText::new("🚩 Flag").color(RED).strong())).clicked();
                close = ui.button("Cancel").clicked();
            });
            if ui.input(|i| i.key_pressed(Key::Escape)) {
                close = true;
            }
        });
        if go || close {
            ctx.memory_mut(|m| m.data.remove::<bool>(egui::Id::new("flag_dialog_open")));
        }
        if go {
            let text = reason.trim().to_string();
            self.ann.flag_dialog = None;
            self.flag(ctx, text);
        } else if close {
            self.ann.flag_dialog = None;
        }
    }

    /// Bar over the image that says what is wrong with it: the reviewer's flag, and boxes the
    /// quality check did not like. This is what annotators look at to fix their work.
    fn ui_problem_banner(&mut self, ctx: &egui::Context) {
        let Some(d) = self.ann.detail.as_ref() else { return };
        let flagged = d.verification_status == "flagged";
        let mut kinds: Vec<(&str, usize)> = vec![];
        for b in self.ann.boxes.iter().filter(|b| b.has_quality_issue()) {
            match kinds.iter_mut().find(|(k, _)| *k == b.quality_status) {
                Some((_, n)) => *n += 1,
                None => kinds.push((b.quality_status.as_str(), 1)),
            }
        }
        if !flagged && kinds.is_empty() {
            return;
        }
        let reason = d.flag_reason.clone().filter(|s| !s.trim().is_empty());
        let by = d.flagged_by_name.clone().unwrap_or_else(|| "a reviewer".into());
        let admin = self.is_admin();
        let kinds: Vec<(String, usize)> = kinds.into_iter().map(|(k, n)| (k.to_string(), n)).collect();
        let fill = if flagged { Color32::from_rgb(0x4a, 0x1c, 0x1c) } else { Color32::from_rgb(0x45, 0x32, 0x0c) };
        egui::TopBottomPanel::top("problem_banner").frame(egui::Frame::new().fill(fill).inner_margin(egui::Margin::symmetric(10, 6))).show(ctx, |ui| {
            if flagged {
                ui.horizontal_wrapped(|ui| {
                    ui.label(RichText::new(format!("🚩 Flagged as wrong by {by}:")).color(RED).strong().size(15.0));
                    ui.label(RichText::new(reason.as_deref().unwrap_or("(no reason given)")).color(Color32::WHITE).strong().size(15.0));
                });
                if !admin {
                    ui.label(RichText::new("Fix the boxes, then click \"✔ Mark as Rectified\" on the right.").color(Color32::from_gray(0xdd)));
                }
            }
            if !kinds.is_empty() {
                ui.horizontal_wrapped(|ui| {
                    let n: usize = kinds.iter().map(|(_, n)| n).sum();
                    ui.label(RichText::new(format!("⚠ {n} box{} failed the quality check:", if n == 1 { "" } else { "es" })).color(AMBER).strong());
                    for (k, c) in &kinds {
                        ui.label(RichText::new(format!("{c} {}", qa_text(k))).color(super::review::qa_color(k)).strong()).on_hover_text(qa_hint(k));
                    }
                    ui.label(RichText::new("They have a ⚠ tag on the image. Click one in the box list to see what to check.").color(Color32::from_gray(0xdd)));
                });
            }
        });
    }

    fn ui_right_panel(&mut self, ctx: &egui::Context, classes: &[ClassLabel]) {
        egui::SidePanel::right("right_panel")
            .resizable(true)
            .default_width(350.0)
            .width_range(280.0..=480.0)
            .frame(egui::Frame::new().fill(BG).inner_margin(8.0))
            .show(ctx, |ui| {
                // ---------- file controls ----------
                let back = match self.list.as_ref().and_then(|l| l.custom.clone()) {
                    Some(t) => format!("◀ Back to {t}"),
                    None => "◀ Back to image list".into(),
                };
                if full_button(ui, back, true).clicked() {
                    self.leave_annotate();
                    return;
                }
                // Classification has no boxes: picking a class saves it, so there is no Save button.
                let classification = self.is_classification();
                if !classification {
                    if full_button(ui, format!("Save ({})", self.keys.label(Action::Save)), self.ann.detail.is_some()).clicked() {
                        self.manual_save(ctx);
                    }
                    let mut auto = self.cfg.auto_save;
                    if ui.checkbox(&mut auto, RichText::new("Auto Save").color(GREEN).strong()).changed() {
                        self.cfg.auto_save = auto;
                        self.cfg.save();
                        self.status(ctx, if auto { "✅ Auto Save: ON" } else { "❌ Auto Save: OFF" });
                    }
                    let mut hide = !self.ann.labels_visible;
                    if ui.checkbox(&mut hide, RichText::new("Hide Labels").color(ORANGE).strong()).changed() {
                        self.ann.labels_visible = !hide;
                        self.status(ctx, if hide { "Labels: Hidden" } else { "Labels: Visible" });
                    }
                }
                let mut keep = self.cfg.keep_aspect;
                if ui.checkbox(&mut keep, "Keep aspect ratio").on_hover_text("Off = stretch the image to fill the canvas, like the old Drishti tool").changed() {
                    self.cfg.keep_aspect = keep;
                    self.cfg.save();
                }
                if ui.small_button("Keyboard shortcuts…").on_hover_text("See the keys and set your own").clicked() {
                    self.open_keys_dialog();
                }

                ui.add_space(4.0);
                let (prev_key, next_key) = (self.keys.label(Action::Prev), self.keys.label(Action::Next));
                ui.columns(2, |c| {
                    if c[0].add_sized([c[0].available_width(), 28.0], egui::Button::new(format!("Previous ({prev_key})"))).clicked() {
                        self.prev_image(ctx);
                    }
                    if c[1].add_sized([c[1].available_width(), 28.0], egui::Button::new(format!("Next ({next_key})"))).clicked() {
                        self.next_image(ctx);
                    }
                });

                // ---------- image info ----------
                let (page, total) = self.list.as_ref().map(|l| (l.page, l.data.as_ref().map(|d| d.total_count).unwrap_or(0))).unwrap_or((1, 0));
                let n_global = (page - 1) * crate::store::PAGE_SIZE + self.ann.index as i64 + 1;
                ui.vertical_centered(|ui| {
                    let name = self.page_items().get(self.ann.index).map(|i| i.filename.clone()).unwrap_or_default();
                    let short = if name.chars().count() > 40 { format!("{}...", name.chars().take(37).collect::<String>()) } else { name.clone() };
                    ui.label(RichText::new(format!("Image {n_global}/{total}")).strong());
                    ui.label(RichText::new(short).strong()).on_hover_text(name);
                    if let Some(d) = &self.ann.detail {
                        let mut line = format!("{}  ·  {}×{}", status_text(&d.status), d.width, d.height);
                        if let Some(by) = d.annotated_by_name.as_deref() {
                            line.push_str(&format!("  ·  by {by}"));
                        }
                        ui.label(RichText::new(line).color(status_color(&d.status, "")).small());
                        if self.is_admin() {
                            let who = d.assigned_to_name.as_deref().unwrap_or("nobody");
                            ui.label(RichText::new(format!("Assigned to {who}")).color(MUTED).small());
                        }
                        if d.verification_status == "verified" {
                            ui.label(RichText::new(format!("✔ Verified by {}", d.verified_by_name.as_deref().unwrap_or("admin"))).color(VIOLET).small());
                        }
                    }
                });

                // ---------- review (admins) ----------
                if self.is_admin() {
                    let ok = self.ann.detail.is_some() && !self.ann.loading;
                    let verified = self.ann.detail.as_ref().map(|d| d.verification_status == "verified").unwrap_or(false);
                    let skipped = self.ann.detail.as_ref().map(|d| d.status == "skipped").unwrap_or(false);
                    ui.add_space(2.0);
                    egui::Frame::new().fill(BG_DARK).stroke(egui::Stroke::new(1.0, BORDER)).inner_margin(6.0).corner_radius(3.0).show(ui, |ui| {
                        ui.set_width(ui.available_width());
                        ui.label(RichText::new("Review").strong());
                        ui.columns(2, |c| {
                            let v = egui::Button::new(RichText::new("✔ Verify").color(EMERALD).strong());
                            if c[0].add_enabled(ok && !verified, v.min_size(egui::vec2(c[0].available_width(), 28.0))).on_hover_text("The boxes are correct").clicked() {
                                self.verify(ctx);
                            }
                            let f = egui::Button::new(RichText::new("🚩 Flag…").color(RED).strong());
                            if c[1].add_enabled(ok, f.min_size(egui::vec2(c[1].available_width(), 28.0))).on_hover_text("The boxes are wrong. You give a reason the annotator will see.").clicked() {
                                self.ann.flag_dialog = Some(String::new());
                            }
                        });
                        if full_button(ui, RichText::new(format!("✔ Verify & Next ({})", self.keys.label(Action::VerifyNext))).color(EMERALD), ok).on_hover_text("Verify, then open the next annotated image that is not verified yet").clicked() {
                            self.verify_and_next(ctx);
                        }
                        if skipped {
                            ui.label(RichText::new("This image is skipped").color(BLUE_INFO).small());
                            if full_button(ui, RichText::new("↩ Unskip"), ok).on_hover_text("Put this image back into the work lists").clicked() {
                                self.unskip(ctx);
                            }
                        } else if full_button(ui, RichText::new(format!("⏭ Skip & Next ({})", self.keys.label(Action::SkipNext))).color(BLUE_INFO), ok)
                            .on_hover_text("Nothing to annotate in this image. It leaves the work lists of the annotators and the reviewers. You can still find it with the Status filter \"Skipped\".")
                            .clicked()
                        {
                            self.skip_and_next(ctx);
                        }
                    });
                }

                // ---------- flagged ----------
                let flagged = self.ann.detail.as_ref().filter(|d| d.verification_status == "flagged").map(|d| (d.flag_reason.clone().unwrap_or_default(), d.flagged_by_name.clone().unwrap_or_default()));
                if let Some((reason, by)) = flagged {
                    egui::Frame::new().fill(Color32::from_rgb(0x4a, 0x1c, 0x1c)).stroke(egui::Stroke::new(1.0, RED)).inner_margin(6.0).corner_radius(3.0).show(ui, |ui| {
                        ui.set_width(ui.available_width());
                        ui.label(RichText::new(format!("🚩 Flagged as wrong by {by}")).color(RED).strong());
                        if !reason.is_empty() {
                            ui.label(reason);
                        }
                        if full_button(ui, RichText::new("✔ Mark as Rectified").color(AMBER), true).on_hover_text("Fix the boxes first, then click this").clicked() {
                            self.rectify(ctx);
                        }
                    });
                } else if self.ann.detail.as_ref().map(|d| d.verification_status == "rectified").unwrap_or(false) {
                    ui.vertical_centered(|ui| ui.label(RichText::new("✔ Rectified, waiting for review").color(ORANGE).small()));
                }

                ui.add_space(6.0);

                if classification {
                    self.ui_class_buttons(ctx, ui, classes);
                } else {
                // ---------- bounding boxes ----------
                ui.label(RichText::new("Bounding Boxes:").strong());
                ui.horizontal(|ui| {
                    ui.label("Filter:");
                    let cur = self.ann.filter_class.and_then(|id| classes.iter().find(|c| c.id == id)).map(|c| c.name.clone()).unwrap_or_else(|| "All Classes".into());
                    egui::ComboBox::from_id_salt("box_filter").selected_text(cur).width(ui.available_width() - 8.0).show_ui(ui, |ui| {
                        if ui.selectable_label(self.ann.filter_class.is_none(), "All Classes").clicked() {
                            self.ann.filter_class = None;
                            self.ann.canvas.selected = None;
                        }
                        for c in classes {
                            if ui.selectable_label(self.ann.filter_class == Some(c.id), &c.name).clicked() {
                                self.ann.filter_class = Some(c.id);
                                self.ann.canvas.selected = None;
                            }
                        }
                    });
                });
                let class_now = self.ann.current_class.and_then(|i| classes.get(i)).map(|c| c.name.clone()).unwrap_or_else(|| "ask every time".into());
                ui.label(RichText::new(format!("New box class (keys 1-9): {class_now}")).small().color(MUTED));

                let avail = ui.available_height();
                let list_h = ((avail - 150.0) / 2.0).max(80.0);
                let visible_idx: Vec<usize> = (0..self.ann.boxes.len()).filter(|&i| self.ann.filter_class.map(|c| c == self.ann.boxes[i].class_label).unwrap_or(true)).collect();
                egui::Frame::new().stroke(egui::Stroke::new(1.0, BORDER)).fill(BG).show(ui, |ui| {
                    ui.set_width(ui.available_width());
                    ui.spacing_mut().item_spacing.y = 0.0;
                    egui::ScrollArea::vertical().id_salt("box_list").max_height(list_h).min_scrolled_height(list_h).auto_shrink([false, false]).show_rows(ui, 20.0, visible_idx.len(), |ui, range| {
                        for &i in &visible_idx[range] {
                            let a = &self.ann.boxes[i];
                            let issue = a.has_quality_issue();
                            let text = if issue {
                                RichText::new(format!("{}. {}   ⚠ {}", i + 1, a.class_name, qa_text(&a.quality_status))).color(super::review::qa_color(&a.quality_status))
                            } else {
                                RichText::new(format!("{}. {}", i + 1, a.class_name))
                            };
                            let mut r = list_row(ui, self.ann.canvas.selected == Some(i), Some(parse_color(&a.class_color, a.class_id)), text, 20.0);
                            if issue {
                                r = r.on_hover_text(qa_hint(&a.quality_status));
                            }
                            if r.clicked() {
                                self.ann.canvas.selected = Some(i);
                            }
                            if r.double_clicked() || r.secondary_clicked() {
                                let pre = classes.iter().position(|c| c.id == self.ann.boxes[i].class_label);
                                self.ann.popup = Some(ClassPopup::new(PopupTarget::Edit(i), pre));
                            }
                        }
                    });
                });
                // What to check on the selected box, when the quality check flagged it.
                if let Some(a) = self.ann.canvas.selected.and_then(|i| self.ann.boxes.get(i)).filter(|a| a.has_quality_issue()) {
                    ui.label(RichText::new(format!("⚠ {}", qa_hint(&a.quality_status))).color(super::review::qa_color(&a.quality_status)).small());
                }
                if full_button(ui, format!("Delete Box ({})", self.keys.label(Action::Delete)), self.ann.canvas.selected.is_some()).clicked() {
                    self.delete_selected(ctx);
                }
                if full_button(ui, "Clear All", !self.ann.boxes.is_empty()).clicked() {
                    self.ann.confirm_clear = true;
                }
                }

                ui.add_space(6.0);

                // ---------- images on this page ----------
                ui.label(RichText::new("Images:").strong());
                let items: Vec<(i64, String, String, String)> = self.page_items().iter().map(|i| (i.id, i.filename.clone(), i.status.clone(), i.verification_status.clone())).collect();
                let pending: std::collections::HashSet<i64> = self.backend.as_ref().map(|b| b.outbox.lock().unwrap().items.iter().map(|i| i.image_id).collect()).unwrap_or_default();
                let mut open: Option<usize> = None;
                let cur = self.ann.index;
                egui::Frame::new().stroke(egui::Stroke::new(1.0, BORDER)).fill(BG).show(ui, |ui| {
                    ui.set_width(ui.available_width());
                    let mut sa = egui::ScrollArea::vertical().id_salt("img_list").auto_shrink([false, false]);
                    // Keep the current image in view when it changes with A/D.
                    let changed = ui.ctx().memory_mut(|m| {
                        let id = egui::Id::new("img_list_last");
                        let last: Option<usize> = m.data.get_temp(id);
                        m.data.insert_temp(id, cur);
                        last != Some(cur)
                    });
                    if changed {
                        sa = sa.vertical_scroll_offset((cur as f32 * 20.0 - 60.0).max(0.0));
                    }
                    ui.spacing_mut().item_spacing.y = 0.0;
                    sa.show_rows(ui, 20.0, items.len(), |ui, range| {
                        for i in range {
                            let (id, name, st, rv) = &items[i];
                            let mut t = name.clone();
                            if pending.contains(id) {
                                t.push_str("  ⟳");
                            }
                            if list_row(ui, i == cur, Some(status_color(st, rv)), t, 20.0).clicked() {
                                open = Some(i);
                            }
                        }
                    });
                });
                if let Some(i) = open {
                    self.open_index(ctx, i);
                }
            });
    }

    /// Classification: one button per class. A click (or its number key) sets the class of
    /// the image and opens the next image.
    fn ui_class_buttons(&mut self, ctx: &egui::Context, ui: &mut egui::Ui, classes: &[ClassLabel]) {
        let current = self.ann.detail.as_ref().and_then(|d| d.class_id);
        let ok = self.ann.detail.is_some() && !self.ann.loading;
        ui.label(RichText::new("Class of this image:").strong());
        match current.and_then(|id| classes.iter().find(|c| c.class_id == id)) {
            Some(c) => ui.label(RichText::new(format!("■ {}", c.name)).color(parse_color(&c.color, c.class_id)).strong().size(18.0)),
            None => ui.label(RichText::new("No class yet").color(MUTED).size(16.0)),
        };
        if classes.is_empty() {
            ui.label(RichText::new("This batch has no classes yet. Ask your data admin to add them.").color(AMBER));
        }
        ui.label(RichText::new("Click a class or press its number. The next image opens.").small().color(MUTED));
        let mut pick: Option<usize> = None;
        let h = ((ui.available_height() - 190.0) / 2.0).max(120.0);
        egui::ScrollArea::vertical().id_salt("class_buttons").max_height(h).auto_shrink([false, true]).show(ui, |ui| {
            for (i, c) in classes.iter().enumerate() {
                let color = parse_color(&c.color, c.class_id);
                let key = if i < 9 { format!("{}  ", i + 1) } else { "    ".into() };
                let selected = current == Some(c.class_id);
                let text = RichText::new(format!("{key}■ {}{}", c.name, if selected { "   ✔" } else { "" })).color(color).strong();
                let mut btn = egui::Button::new(text).min_size(egui::vec2(ui.available_width(), 30.0));
                if selected {
                    btn = btn.fill(SELECTION).stroke(egui::Stroke::new(1.5, color));
                }
                if ui.add_enabled(ok, btn).clicked() {
                    pick = Some(i);
                }
            }
        });
        if full_button(ui, "Clear class (0)", ok && current.is_some()).clicked() {
            self.classify(ctx, None);
        }
        if let Some(i) = pick {
            self.classify(ctx, Some(i));
        }
    }

    fn ui_status_bar(&mut self, ctx: &egui::Context) {
        egui::TopBottomPanel::bottom("status_bar").frame(egui::Frame::new().fill(BG_DARK).inner_margin(egui::Margin::symmetric(8, 4))).show(ctx, |ui| {
            ui.horizontal(|ui| {
                let msg = match &self.ann.status_msg {
                    Some((m, _)) => m.clone(),
                    None if self.is_classification() => {
                        let id = self.ann.detail.as_ref().and_then(|d| d.class_id);
                        match id.and_then(|id| self.classes().iter().find(|c| c.class_id == id)) {
                            Some(c) => format!("Ready | Class: {}", c.name),
                            None => "Ready | No class yet".into(),
                        }
                    }
                    None => {
                        let n = self.ann.boxes.len();
                        let shown = (0..n).filter(|&i| self.ann.filter_class.map(|c| c == self.ann.boxes[i].class_label).unwrap_or(true)).count();
                        let unsaved = if self.ann.dirty { "  ·  unsaved" } else { "" };
                        if self.ann.filter_class.is_some() {
                            format!("Ready | Showing {shown}/{n} boxes{unsaved}")
                        } else if n > 0 {
                            format!("Ready | {n} box{}{unsaved}", if n == 1 { "" } else { "es" })
                        } else {
                            format!("Ready{unsaved}")
                        }
                    }
                };
                ui.label(msg);
                if (self.ann.canvas.zoom - 1.0).abs() > 0.001 {
                    ui.label(RichText::new(format!("Zoom {:.0}%", self.ann.canvas.zoom * 100.0)).color(MUTED));
                    if ui.small_button("Fit").on_hover_text(format!("Reset zoom ({})", self.keys.label(Action::ResetZoom))).clicked() {
                        self.ann.canvas.reset_zoom();
                    }
                }
                let wide = ui.available_width() > 1150.0;
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if wide && self.is_classification() {
                        let k = &self.keys;
                        let class_keys = if (0..9).all(|n| k.combos(Action::Class(n)) == KeyMap::default().combos(Action::Class(n))) { "1-9" } else { "Class keys" };
                        let hint = format!(
                            "{class_keys}: Set class and go to next | {}: Clear class | {} / {}: Previous / Next",
                            k.label(Action::ClearClass),
                            k.label(Action::Prev),
                            k.label(Action::Next)
                        );
                        ui.label(RichText::new(hint).color(DARK_GREEN).strong().small());
                        ui.separator();
                    } else if wide {
                        let hint = format!("DRAG: Draw | DOUBLE-CLICK: Move | CORNER: Resize | RIGHT-CLICK: Edit | {}: Undo | Ctrl+C/V: Copy/Paste", self.keys.label(Action::Undo));
                        ui.label(RichText::new(hint).color(DARK_GREEN).strong().small());
                        ui.separator();
                    }
                    let (done, total) = self.list.as_ref().map(|l| (l.completed, l.total)).unwrap_or((0, 0));
                    let pct = if total > 0 { done as f32 / total as f32 } else { 0.0 };
                    ui.add(egui::ProgressBar::new(pct).desired_width(200.0).text(format!("{:.0}%", pct * 100.0)).fill(Color32::from_rgb(0, 0xcc, 0)));
                    ui.label(RichText::new(format!("Progress: {done}/{total} ({:.0}%)", pct * 100.0)).color(BLUE_INFO).strong());
                    ui.separator();
                    self.connection_badge(ui);
                });
            });
        });
    }
}
