//! Image canvas. Behaviour copies the PyQt Drishti tool:
//! - Left drag: draw a box (needs more than 10 px of movement, else it is a click).
//! - Left click: select the smallest box under the cursor, or deselect.
//! - Double-click then drag: move a box.
//! - Drag a corner of the selected box: resize it, opposite corner stays fixed.
//! - Right click on a box: change its class.
//! - Right or middle drag (when zoomed in): pan.
//! - Mouse wheel: zoom around the cursor (20% to 1000%).
//! - Black crosshair follows the cursor.
//!
//! All box coordinates are normalised (0..1) like YOLO, so nothing depends on screen size.

use eframe::egui::{self, Color32, CursorIcon, Pos2, Rect, Sense, Shape, Stroke, Vec2};

use crate::models::Annotation;

const DRAG_MIN_MANHATTAN: f32 = 10.0;
const CORNER_HIT: f32 = 10.0;
const MIN_BOX_PX: f32 = 10.0;
const DOUBLE_CLICK_SECS: f64 = 0.4;
const MIN_ZOOM: f32 = 0.2;
const MAX_ZOOM: f32 = 10.0;

pub const SELECTED: Color32 = Color32::from_rgb(255, 255, 0);
pub const CANVAS_BG: Color32 = Color32::from_rgb(0x1e, 0x1e, 0x1e);

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Corner {
    Tl,
    Tr,
    Bl,
    Br,
}

#[derive(Clone, Copy, Debug)]
enum Mode {
    Idle,
    /// Start point in normalised image coordinates.
    Drawing { start: Pos2 },
    Moving { idx: usize, last: Pos2 },
    /// Opposite corner in normalised coordinates.
    Resizing { idx: usize, opposite: Pos2 },
    Panning { last: Pos2 },
}

pub enum CanvasEvent {
    /// A new box was drawn. Normalised rect. The app must ask for its class.
    BoxDrawn(Rect),
    /// User right-clicked a box to change its class.
    EditLabel(usize),
    /// A move or resize is about to change a box. Push an undo snapshot now.
    BeginEdit,
    /// A move or resize finished.
    Modified,
}

pub struct Canvas {
    pub zoom: f32,
    /// Offset of the image's top-left corner from the base position, in screen points.
    offset: Vec2,
    pub selected: Option<usize>,
    mode: Mode,
    last_click: Option<(f64, Pos2)>,
    /// Size of the viewport last frame. If it changes we reset the view.
    last_viewport: Option<Rect>,
    /// Pending box shown dashed while the class popup is open.
    pub pending: Option<Rect>,
}

impl Default for Canvas {
    fn default() -> Self {
        Self {
            zoom: 1.0,
            offset: Vec2::ZERO,
            selected: None,
            mode: Mode::Idle,
            last_click: None,
            last_viewport: None,
            pending: None,
        }
    }
}

pub struct CanvasInput<'a> {
    pub texture: Option<&'a egui::TextureHandle>,
    pub image_size: [usize; 2],
    pub boxes: &'a mut Vec<Annotation>,
    pub boxes_visible: bool,
    pub labels_visible: bool,
    pub filter_class: Option<i64>,
    pub keep_aspect: bool,
    /// Colour for the box being drawn (the currently chosen class).
    pub draw_color: Color32,
    /// Block interaction while a modal popup is open.
    pub interactive: bool,
    pub color_of: &'a dyn Fn(&Annotation) -> Color32,
    /// Extra words after the class name in the label, like "should be person" from the AI admin.
    pub note_of: &'a dyn Fn(&Annotation) -> Option<String>,
}

impl Canvas {
    pub fn reset_view(&mut self) {
        self.zoom = 1.0;
        self.offset = Vec2::ZERO;
        self.mode = Mode::Idle;
        self.selected = None;
        self.pending = None;
    }

    pub fn reset_zoom(&mut self) {
        self.zoom = 1.0;
        self.offset = Vec2::ZERO;
    }

    pub fn is_busy(&self) -> bool {
        !matches!(self.mode, Mode::Idle)
    }

    /// Image rect at zoom 1.0 inside the viewport (PyQt keeps a 10 px margin).
    fn base_rect(vp: Rect, img: [usize; 2], keep_aspect: bool) -> Rect {
        let area = vp.shrink(10.0);
        if !keep_aspect || img[0] == 0 || img[1] == 0 {
            // The PyQt tool stretches the image to fill the canvas.
            return area;
        }
        let s = (area.width() / img[0] as f32).min(area.height() / img[1] as f32);
        Rect::from_center_size(area.center(), Vec2::new(img[0] as f32 * s, img[1] as f32 * s))
    }

    fn image_rect(&self, base: Rect) -> Rect {
        Rect::from_min_size(base.min + self.offset, base.size() * self.zoom)
    }

    /// Keep the image covering the viewport when it is larger, centred when it is smaller.
    /// This is how a QScrollArea with AlignCenter behaves.
    fn clamp_offset(&mut self, vp: Rect, base: Rect) {
        let size = base.size() * self.zoom;
        let mut min = base.min + self.offset;
        for axis in 0..2 {
            let (vmin, vmax, s) = if axis == 0 {
                (vp.min.x, vp.max.x, size.x)
            } else {
                (vp.min.y, vp.max.y, size.y)
            };
            let v = if axis == 0 { &mut min.x } else { &mut min.y };
            if s <= vmax - vmin {
                *v = vmin + (vmax - vmin - s) / 2.0;
            } else {
                *v = v.min(vmin).max(vmax - s);
            }
        }
        self.offset = min - base.min;
    }

    /// The part of `full` that shows the image, and which scrollbars it needs (horizontal,
    /// vertical). A bar takes space from the other axis, so check twice.
    fn view_rect(full: Rect, content: Vec2) -> (Rect, bool, bool) {
        let mut h = content.x > full.width() + 0.5;
        let mut v = content.y > full.height() + 0.5;
        if h && !v {
            v = content.y > full.height() - SCROLLBAR + 0.5;
        }
        if v && !h {
            h = content.x > full.width() - SCROLLBAR + 0.5;
        }
        let mut r = full;
        if h {
            r.max.y -= SCROLLBAR;
        }
        if v {
            r.max.x -= SCROLLBAR;
        }
        (r, h, v)
    }

    pub fn show(&mut self, ui: &mut egui::Ui, inp: CanvasInput) -> Vec<CanvasEvent> {
        let mut events = Vec::new();
        let (full, resp) = ui.allocate_exact_size(ui.available_size(), Sense::click_and_drag());
        ui.painter_at(full).rect_filled(full, 0.0, CANVAS_BG);

        if self.last_viewport.map(|r| r.size() != full.size()).unwrap_or(true) {
            self.last_viewport = Some(full);
            self.zoom = 1.0;
            self.offset = Vec2::ZERO;
        }

        let Some(tex) = inp.texture else {
            return events;
        };

        // The fit size comes from the whole area, so boxes don't jump when the bars appear.
        let base = Self::base_rect(full, inp.image_size, inp.keep_aspect);
        let (vp, hbar, vbar) = Self::view_rect(full, base.size() * self.zoom);
        let painter = ui.painter_at(vp);
        self.clamp_offset(vp, base);
        let mut img = self.image_rect(base);

        // ---------- scrollbars (only when zoomed past the view) ----------
        // Added after the canvas response, so they sit on top of it and get the clicks.
        if inp.interactive && !matches!(self.mode, Mode::Drawing { .. } | Mode::Moving { .. } | Mode::Resizing { .. }) {
            let mut moved = false;
            if hbar {
                let track = Rect::from_min_max(Pos2::new(vp.min.x, vp.max.y), Pos2::new(vp.max.x, full.max.y));
                let d = scrollbar_input(ui, ui.id().with("hbar"), track, true, vp.width(), img.width(), vp.min.x - img.min.x);
                if d != 0.0 {
                    self.offset.x -= d;
                    moved = true;
                }
            }
            if vbar {
                let track = Rect::from_min_max(Pos2::new(vp.max.x, vp.min.y), Pos2::new(full.max.x, vp.max.y));
                let d = scrollbar_input(ui, ui.id().with("vbar"), track, false, vp.height(), img.height(), vp.min.y - img.min.y);
                if d != 0.0 {
                    self.offset.y -= d;
                    moved = true;
                }
            }
            if moved {
                self.clamp_offset(vp, base);
                img = self.image_rect(base);
            }
        }

        let to_norm = |p: Pos2, img: Rect| -> Pos2 {
            Pos2::new((p.x - img.min.x) / img.width(), (p.y - img.min.y) / img.height())
        };
        let box_screen = |a: &Annotation, img: Rect| -> Rect {
            Rect::from_min_max(
                Pos2::new(img.min.x + (a.x_center - a.width / 2.0) * img.width(), img.min.y + (a.y_center - a.height / 2.0) * img.height()),
                Pos2::new(img.min.x + (a.x_center + a.width / 2.0) * img.width(), img.min.y + (a.y_center + a.height / 2.0) * img.height()),
            )
        };
        let visible = |a: &Annotation| inp.boxes_visible && inp.filter_class.map(|c| c == a.class_label).unwrap_or(true);
        let hit_smallest = |p: Pos2, boxes: &Vec<Annotation>, img: Rect| -> Option<usize> {
            boxes
                .iter()
                .enumerate()
                .filter(|(_, a)| visible(a))
                .map(|(i, a)| (i, box_screen(a, img)))
                .filter(|(_, r)| r.contains(p))
                .min_by(|a, b| a.1.area().total_cmp(&b.1.area()))
                .map(|(i, _)| i)
        };
        let corner_at = |p: Pos2, r: Rect| -> Option<Corner> {
            let near = |c: Pos2| (p.x - c.x).abs() < CORNER_HIT && (p.y - c.y).abs() < CORNER_HIT;
            if near(r.left_top()) {
                Some(Corner::Tl)
            } else if near(r.right_top()) {
                Some(Corner::Tr)
            } else if near(r.left_bottom()) {
                Some(Corner::Bl)
            } else if near(r.right_bottom()) {
                Some(Corner::Br)
            } else {
                None
            }
        };

        if self.selected.map(|i| i >= inp.boxes.len()).unwrap_or(false) {
            self.selected = None;
        }

        let hover = resp.hover_pos();

        if inp.interactive {
            // ---------- zoom ----------
            if let Some(h) = hover {
                let dy = ui.input(|i| i.raw_scroll_delta.y);
                if dy.abs() > 0.5 {
                    let steps = (dy / 50.0).clamp(-3.0, 3.0);
                    let steps = if steps.abs() < 1.0 { steps.signum() } else { steps };
                    let new_zoom = (self.zoom * 1.1f32.powf(steps)).clamp(MIN_ZOOM, MAX_ZOOM);
                    if (new_zoom - self.zoom).abs() > 0.0005 {
                        let u = to_norm(h, img);
                        let new_size = base.size() * new_zoom;
                        let new_min = Pos2::new(h.x - u.x * new_size.x, h.y - u.y * new_size.y);
                        self.zoom = new_zoom;
                        self.offset = new_min - base.min;
                        self.clamp_offset(vp, base);
                        img = self.image_rect(base);
                    }
                }
            }

            let now = ui.input(|i| i.time);
            let press_origin = ui.input(|i| i.pointer.press_origin());

            // ---------- drag start ----------
            if resp.drag_started_by(egui::PointerButton::Primary) {
                let p = press_origin.unwrap_or_else(|| hover.unwrap_or(vp.center()));
                let mut started = false;
                // 1. Corner of the selected box: resize.
                if let Some(si) = self.selected {
                    if visible(&inp.boxes[si]) {
                        let r = box_screen(&inp.boxes[si], img);
                        if let Some(c) = corner_at(p, r) {
                            let opp = match c {
                                Corner::Tl => r.right_bottom(),
                                Corner::Tr => r.left_bottom(),
                                Corner::Bl => r.right_top(),
                                Corner::Br => r.left_top(),
                            };
                            self.mode = Mode::Resizing { idx: si, opposite: to_norm(opp, img) };
                            events.push(CanvasEvent::BeginEdit);
                            started = true;
                        }
                    }
                }
                // 2. Second press of a double click on a box: move.
                if !started {
                    if let Some((t, lp)) = self.last_click {
                        if now - t < DOUBLE_CLICK_SECS && lp.distance(p) < 8.0 {
                            if let Some(i) = hit_smallest(p, inp.boxes, img) {
                                self.selected = Some(i);
                                events.push(CanvasEvent::BeginEdit);
                                self.mode = Mode::Moving { idx: i, last: p };
                                started = true;
                            }
                        }
                    }
                }
                // 3. Otherwise draw.
                if !started {
                    self.mode = Mode::Drawing { start: to_norm(p, img) };
                }
            }

            let pan_start = resp.drag_started_by(egui::PointerButton::Secondary) || resp.drag_started_by(egui::PointerButton::Middle);
            if pan_start && self.zoom > 1.0 {
                let p = press_origin.unwrap_or_else(|| hover.unwrap_or(vp.center()));
                self.mode = Mode::Panning { last: p };
            }

            // ---------- dragging ----------
            if let Some(p) = ui.input(|i| i.pointer.interact_pos()) {
                match self.mode {
                    Mode::Panning { last } => {
                        self.offset += p - last;
                        self.mode = Mode::Panning { last: p };
                        self.clamp_offset(vp, base);
                        img = self.image_rect(base);
                    }
                    Mode::Moving { idx, last } => {
                        let a = &mut inp.boxes[idx];
                        let dx = (p.x - last.x) / img.width();
                        let dy = (p.y - last.y) / img.height();
                        a.x_center = (a.x_center + dx).clamp(a.width / 2.0, 1.0 - a.width / 2.0);
                        a.y_center = (a.y_center + dy).clamp(a.height / 2.0, 1.0 - a.height / 2.0);
                        self.mode = Mode::Moving { idx, last: p };
                    }
                    Mode::Resizing { idx, opposite } => {
                        let o = Pos2::new(img.min.x + opposite.x * img.width(), img.min.y + opposite.y * img.height());
                        let (x1, x2) = (p.x.min(o.x), p.x.max(o.x));
                        let (y1, y2) = (p.y.min(o.y), p.y.max(o.y));
                        if x2 - x1 > MIN_BOX_PX && y2 - y1 > MIN_BOX_PX {
                            let w = ((x2 - x1) / img.width()).min(1.0);
                            let h = ((y2 - y1) / img.height()).min(1.0);
                            let xc = ((x1 + x2) / 2.0 - img.min.x) / img.width();
                            let yc = ((y1 + y2) / 2.0 - img.min.y) / img.height();
                            let a = &mut inp.boxes[idx];
                            a.width = w;
                            a.height = h;
                            a.x_center = xc.clamp(w / 2.0, 1.0 - w / 2.0);
                            a.y_center = yc.clamp(h / 2.0, 1.0 - h / 2.0);
                        }
                    }
                    _ => {}
                }
            }

            // ---------- drag end ----------
            if resp.drag_stopped() {
                match self.mode {
                    Mode::Drawing { start } => {
                        let end_screen = ui.input(|i| i.pointer.interact_pos()).unwrap_or(vp.center());
                        let start_screen = Pos2::new(img.min.x + start.x * img.width(), img.min.y + start.y * img.height());
                        let dist = (end_screen.x - start_screen.x).abs() + (end_screen.y - start_screen.y).abs();
                        if dist > DRAG_MIN_MANHATTAN {
                            let end = to_norm(end_screen, img);
                            let r = Rect::from_two_pos(start, end);
                            let r = Rect::from_min_max(
                                Pos2::new(r.min.x.clamp(0.0, 1.0), r.min.y.clamp(0.0, 1.0)),
                                Pos2::new(r.max.x.clamp(0.0, 1.0), r.max.y.clamp(0.0, 1.0)),
                            );
                            if r.width() > 0.0005 && r.height() > 0.0005 {
                                self.selected = None;
                                self.pending = Some(r);
                                events.push(CanvasEvent::BoxDrawn(r));
                            }
                        } else {
                            self.selected = hit_smallest(start_screen, inp.boxes, img);
                        }
                    }
                    Mode::Moving { .. } | Mode::Resizing { .. } => events.push(CanvasEvent::Modified),
                    _ => {}
                }
                self.mode = Mode::Idle;
            }

            // ---------- clicks ----------
            if resp.clicked_by(egui::PointerButton::Primary) {
                if let Some(p) = resp.interact_pointer_pos() {
                    self.last_click = Some((now, p));
                    self.selected = hit_smallest(p, inp.boxes, img);
                }
            }
            if resp.clicked_by(egui::PointerButton::Secondary) {
                if let Some(p) = resp.interact_pointer_pos() {
                    if let Some(i) = hit_smallest(p, inp.boxes, img) {
                        self.selected = Some(i);
                        events.push(CanvasEvent::EditLabel(i));
                    }
                }
            }

            // ---------- cursor ----------
            match self.mode {
                Mode::Panning { .. } => ui.ctx().set_cursor_icon(CursorIcon::Grabbing),
                Mode::Moving { .. } => ui.ctx().set_cursor_icon(CursorIcon::Move),
                _ => {
                    if let (Some(h), Some(si)) = (hover, self.selected) {
                        if si < inp.boxes.len() && visible(&inp.boxes[si]) {
                            match corner_at(h, box_screen(&inp.boxes[si], img)) {
                                Some(Corner::Tl) | Some(Corner::Br) => ui.ctx().set_cursor_icon(CursorIcon::ResizeNwSe),
                                Some(Corner::Tr) | Some(Corner::Bl) => ui.ctx().set_cursor_icon(CursorIcon::ResizeNeSw),
                                None => {}
                            }
                        }
                    }
                }
            }
        }

        // ---------- paint ----------
        let uv = Rect::from_min_max(Pos2::ZERO, Pos2::new(1.0, 1.0));
        painter.image(tex.id(), img, uv, Color32::WHITE);

        if inp.boxes_visible {
            let font = egui::FontId::proportional(13.0);
            for (i, a) in inp.boxes.iter().enumerate() {
                if !visible(a) {
                    continue;
                }
                let r = box_screen(a, img);
                let color = (inp.color_of)(a);
                if Some(i) == self.selected {
                    painter.rect_stroke(r, 0.0, Stroke::new(3.0, SELECTED), egui::StrokeKind::Middle);
                    for c in [r.left_top(), r.right_top(), r.left_bottom(), r.right_bottom()] {
                        painter.circle_stroke(c, 4.0, Stroke::new(2.0, SELECTED));
                    }
                } else {
                    painter.rect_stroke(r, 0.0, Stroke::new(2.0, color), egui::StrokeKind::Middle);
                }
                let issue = a.has_quality_issue();
                if issue {
                    // Dashed outline in the QA colour, so problem boxes stand out even with labels hidden.
                    let qc = crate::ui::review::qa_color(&a.quality_status);
                    let o = r.expand(4.0);
                    let pts = [o.left_top(), o.right_top(), o.right_bottom(), o.left_bottom(), o.left_top()];
                    painter.extend(Shape::dashed_line(&pts, Stroke::new(2.0, qc), 6.0, 4.0));
                }
                if inp.labels_visible {
                    let text = match (inp.note_of)(a) {
                        Some(n) => format!("{}: {n}", a.class_name),
                        None => a.class_name.clone(),
                    };
                    // Dark text on the light AI colours (yellow, green, grey), white on the rest.
                    use crate::app::{AI_GOOD, AI_NONE, AI_UNSURE};
                    let fg = if [AI_GOOD, AI_UNSURE, AI_NONE].contains(&color) { Color32::BLACK } else { Color32::WHITE };
                    let galley = painter.layout_no_wrap(text, font.clone(), fg);
                    let bg = Rect::from_min_size(Pos2::new(r.min.x, r.min.y - 20.0), Vec2::new(galley.size().x + 6.0, 20.0));
                    painter.rect_filled(bg, 0.0, color);
                    painter.galley(Pos2::new(bg.min.x + 3.0, bg.center().y - galley.size().y / 2.0), galley, fg);
                }
                if issue {
                    // "⚠ blurry" tag under the box, in the QA colour.
                    let qc = crate::ui::review::qa_color(&a.quality_status);
                    let galley = painter.layout_no_wrap(format!("⚠ {}", crate::models::qa_text(&a.quality_status)), font.clone(), Color32::BLACK);
                    let bg = Rect::from_min_size(Pos2::new(r.min.x - 4.0, r.max.y + 5.0), Vec2::new(galley.size().x + 6.0, 18.0));
                    painter.rect_filled(bg, 2.0, qc);
                    painter.galley(Pos2::new(bg.min.x + 3.0, bg.center().y - galley.size().y / 2.0), galley, Color32::BLACK);
                }
            }
        }

        // Box being drawn (dashed), or the pending box waiting for a class.
        let dashed = |r: Rect, color: Color32| {
            let pts = [r.left_top(), r.right_top(), r.right_bottom(), r.left_bottom(), r.left_top()];
            painter.extend(Shape::dashed_line(&pts, Stroke::new(2.0, color), 6.0, 4.0));
        };
        if let Mode::Drawing { start } = self.mode {
            if let Some(p) = ui.input(|i| i.pointer.interact_pos()) {
                let s = Pos2::new(img.min.x + start.x * img.width(), img.min.y + start.y * img.height());
                dashed(Rect::from_two_pos(s, p), inp.draw_color);
            }
        }
        if let Some(pr) = self.pending {
            let r = Rect::from_min_max(
                Pos2::new(img.min.x + pr.min.x * img.width(), img.min.y + pr.min.y * img.height()),
                Pos2::new(img.min.x + pr.max.x * img.width(), img.min.y + pr.max.y * img.height()),
            );
            dashed(r, inp.draw_color);
        }

        // Crosshair, always on top, like the PyQt tool.
        let cross = if matches!(self.mode, Mode::Drawing { .. }) { ui.input(|i| i.pointer.interact_pos()) } else { hover };
        if let Some(c) = cross {
            if vp.contains(c) && inp.interactive {
                let s = Stroke::new(1.0, Color32::BLACK);
                painter.hline(vp.x_range(), c.y, s);
                painter.vline(c.x, vp.y_range(), s);
            }
        }

        if hbar {
            let track = Rect::from_min_max(Pos2::new(vp.min.x, vp.max.y), Pos2::new(vp.max.x, full.max.y));
            paint_scrollbar(ui, ui.id().with("hbar"), track, true, vp.width(), img.width(), vp.min.x - img.min.x);
        }
        if vbar {
            let track = Rect::from_min_max(Pos2::new(vp.max.x, vp.min.y), Pos2::new(full.max.x, vp.max.y));
            paint_scrollbar(ui, ui.id().with("vbar"), track, false, vp.height(), img.height(), vp.min.y - img.min.y);
        }

        events
    }
}

/// Thickness of the scrollbars. Same as the app's other scroll areas.
const SCROLLBAR: f32 = 12.0;
const MIN_THUMB: f32 = 24.0;

/// Thumb rect inside `track`. `scrolled` is how far the view start is past the image start.
fn thumb_rect(track: Rect, horiz: bool, view: f32, content: f32, scrolled: f32) -> Rect {
    let len = if horiz { track.width() } else { track.height() };
    let thumb = (len * view / content).clamp(MIN_THUMB.min(len), len);
    let free = (len - thumb).max(0.0);
    let max_scroll = (content - view).max(1.0);
    let start = (scrolled / max_scroll).clamp(0.0, 1.0) * free;
    if horiz {
        Rect::from_min_size(Pos2::new(track.min.x + start, track.min.y), Vec2::new(thumb, track.height()))
    } else {
        Rect::from_min_size(Pos2::new(track.min.x, track.min.y + start), Vec2::new(track.width(), thumb))
    }
}

/// Mouse input on one scrollbar. Returns how much to scroll, in screen points (positive =
/// right or down). Drag the thumb, click the track to jump a page, or use the wheel on it.
fn scrollbar_input(ui: &mut egui::Ui, id: egui::Id, track: Rect, horiz: bool, view: f32, content: f32, scrolled: f32) -> f32 {
    let r = ui.interact(track, id, Sense::click_and_drag());
    let thumb = thumb_rect(track, horiz, view, content, scrolled);
    let axis = |v: Vec2| if horiz { v.x } else { v.y };
    let along = |p: Pos2| if horiz { p.x } else { p.y };
    let len = if horiz { track.width() } else { track.height() };
    let thumb_len = if horiz { thumb.width() } else { thumb.height() };
    // Screen points of image per point of thumb movement.
    let ratio = (content - view).max(0.0) / (len - thumb_len).max(1.0);

    let mut d = 0.0;
    if r.drag_started() {
        // Pressed on the track, not the thumb: jump so the thumb centre is under the pointer.
        if let Some(p) = r.interact_pointer_pos().filter(|p| !thumb.contains(*p)) {
            let centre = if horiz { thumb.center().x } else { thumb.center().y };
            d += (along(p) - centre) * ratio;
        }
    }
    if r.dragged() {
        d += axis(r.drag_delta()) * ratio;
    } else if r.clicked() {
        if let Some(p) = r.interact_pointer_pos() {
            let (a, b) = if horiz { (thumb.min.x, thumb.max.x) } else { (thumb.min.y, thumb.max.y) };
            if along(p) < a {
                d -= view * 0.9;
            } else if along(p) > b {
                d += view * 0.9;
            }
        }
    }
    if r.hovered() {
        let w = ui.input(|i| i.raw_scroll_delta);
        // Wheel down / right scrolls on. Either wheel axis works on either bar.
        let s = if horiz { if w.x != 0.0 { -w.x } else { -w.y } } else { -w.y };
        d += s;
    }
    d
}

fn paint_scrollbar(ui: &egui::Ui, id: egui::Id, track: Rect, horiz: bool, view: f32, content: f32, scrolled: f32) {
    let p = ui.painter();
    p.rect_filled(track, 0.0, Color32::from_rgb(0x26, 0x26, 0x26));
    let thumb = thumb_rect(track, horiz, view, content, scrolled).shrink(2.0);
    let active = ui.ctx().is_being_dragged(id);
    let hot = ui.rect_contains_pointer(track);
    let c = if active {
        Color32::from_gray(0xc0)
    } else if hot {
        Color32::from_gray(0x90)
    } else {
        Color32::from_gray(0x6a)
    };
    p.rect_filled(thumb, 4.0, c);
}
