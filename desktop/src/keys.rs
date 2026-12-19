//! Keyboard shortcuts the user can change. Each user has their own set, saved on this PC.

use std::collections::BTreeMap;

use eframe::egui::{Event, InputState, Key, Modifiers};

/// Most keys one action can have.
pub const MAX_KEYS: usize = 3;

/// Something the user can do with a key on the annotate screen.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
pub enum Action {
    Next,
    Prev,
    ResetZoom,
    Save,
    Delete,
    Undo,
    Redo,
    ToggleBoxes,
    ShowBoxes,
    Deselect,
    ClearClass,
    VerifyNext,
    SkipNext,
    /// Show or hide the AI admin's colours on the boxes.
    ToggleAi,
    /// Pick the class at this place in the class list. 0 is the first class.
    Class(u8),
}

/// Where an action works. Two actions can share a key when they never work at the same time.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Scope {
    Both,
    Boxes,
    Classify,
}

impl Action {
    pub fn all() -> Vec<Action> {
        use Action::*;
        let mut v = vec![Next, Prev, ResetZoom, Save, Delete, Undo, Redo, ToggleBoxes, ShowBoxes, Deselect, ClearClass, VerifyNext, SkipNext, ToggleAi];
        v.extend((0..9).map(Class));
        v
    }

    /// Name in the saved file. Never change one: users would lose that key.
    fn id(self) -> String {
        use Action::*;
        match self {
            Next => "next".into(),
            Prev => "prev".into(),
            ResetZoom => "reset_zoom".into(),
            Save => "save".into(),
            Delete => "delete".into(),
            Undo => "undo".into(),
            Redo => "redo".into(),
            ToggleBoxes => "toggle_boxes".into(),
            ShowBoxes => "show_boxes".into(),
            Deselect => "deselect".into(),
            ClearClass => "clear_class".into(),
            VerifyNext => "verify_next".into(),
            SkipNext => "skip_next".into(),
            ToggleAi => "toggle_ai".into(),
            Class(n) => format!("class_{}", n + 1),
        }
    }

    /// Text in the shortcuts window.
    pub fn title(self) -> String {
        use Action::*;
        match self {
            Next => "Next image".into(),
            Prev => "Previous image".into(),
            ResetZoom => "Reset zoom".into(),
            Save => "Save".into(),
            Delete => "Delete the selected box".into(),
            Undo => "Undo".into(),
            Redo => "Redo".into(),
            ToggleBoxes => "Hide or show all boxes".into(),
            ShowBoxes => "Show all boxes".into(),
            Deselect => "Deselect the box".into(),
            ClearClass => "Clear the class of the image".into(),
            VerifyNext => "Verify & Next".into(),
            SkipNext => "Skip & Next".into(),
            ToggleAi => "Show or hide the AI admin's colours".into(),
            Class(n) => format!("Class {}", n + 1),
        }
    }

    fn scope(self) -> Scope {
        use Action::*;
        match self {
            Next | Prev | ResetZoom | VerifyNext | SkipNext | Class(_) => Scope::Both,
            Save | Delete | Undo | Redo | ToggleBoxes | ShowBoxes | Deselect | ToggleAi => Scope::Boxes,
            ClearClass => Scope::Classify,
        }
    }

    fn overlaps(self, other: Action) -> bool {
        let (a, b) = (self.scope(), other.scope());
        a == Scope::Both || b == Scope::Both || a == b
    }

    fn defaults(self) -> Vec<Combo> {
        use Action::*;
        let plain = Combo::plain;
        let ctrl = Combo::ctrl;
        match self {
            Next => vec![plain(Key::D), plain(Key::ArrowRight)],
            Prev => vec![plain(Key::A), plain(Key::ArrowLeft)],
            ResetZoom => vec![ctrl(Key::Num0)],
            Save => vec![ctrl(Key::S)],
            Delete => vec![plain(Key::Delete), plain(Key::Backspace)],
            Undo => vec![ctrl(Key::Z)],
            Redo => vec![ctrl(Key::Y), Combo { ctrl: true, shift: true, alt: false, key: Key::Z }],
            ToggleBoxes => vec![ctrl(Key::H)],
            ShowBoxes => vec![ctrl(Key::A)],
            Deselect => vec![plain(Key::Escape)],
            ClearClass => vec![plain(Key::Num0), plain(Key::Delete), plain(Key::Backspace)],
            VerifyNext => vec![ctrl(Key::E)],
            SkipNext => vec![ctrl(Key::K)],
            ToggleAi => vec![ctrl(Key::I)],
            Class(n) => {
                let digits = [Key::Num1, Key::Num2, Key::Num3, Key::Num4, Key::Num5, Key::Num6, Key::Num7, Key::Num8, Key::Num9];
                digits.get(n as usize).map(|k| vec![plain(*k)]).unwrap_or_default()
            }
        }
    }
}

/// One key, with or without Ctrl, Shift and Alt.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Combo {
    pub ctrl: bool,
    pub shift: bool,
    pub alt: bool,
    pub key: Key,
}

impl Combo {
    pub fn plain(key: Key) -> Self {
        Self { ctrl: false, shift: false, alt: false, key }
    }

    pub fn ctrl(key: Key) -> Self {
        Self { ctrl: true, shift: false, alt: false, key }
    }

    pub fn from_event(key: Key, m: &Modifiers) -> Self {
        Self { ctrl: m.command, shift: m.shift, alt: m.alt, key }
    }

    /// The same keys held, no more and no less. So Ctrl+Z does not also fire Z.
    fn matches(&self, key: Key, m: &Modifiers) -> bool {
        self.key == key && self.ctrl == m.command && self.shift == m.shift && self.alt == m.alt
    }

    /// Ctrl+C, Ctrl+V and Ctrl+X never arrive as key presses. The system turns them into
    /// copy, paste and cut, so they can't be given to another action.
    pub fn is_reserved(&self) -> bool {
        self.ctrl && !self.shift && !self.alt && matches!(self.key, Key::C | Key::V | Key::X)
    }

    fn prefix(&self) -> String {
        let mut s = String::new();
        if self.ctrl {
            s.push_str("Ctrl+");
        }
        if self.shift {
            s.push_str("Shift+");
        }
        if self.alt {
            s.push_str("Alt+");
        }
        s
    }

    /// Text for the user, like "Ctrl+Shift+Z" or "Right".
    pub fn label(&self) -> String {
        let key = match self.key {
            Key::ArrowLeft => "Left",
            Key::ArrowRight => "Right",
            Key::ArrowUp => "Up",
            Key::ArrowDown => "Down",
            Key::Escape => "Esc",
            Key::Delete => "Del",
            k => k.name(),
        };
        format!("{}{key}", self.prefix())
    }

    /// Text in the saved file. `parse` reads it back.
    fn encode(&self) -> String {
        format!("{}{}", self.prefix(), self.key.name())
    }

    fn parse(s: &str) -> Option<Self> {
        let mut c = Combo::plain(Key::A);
        let mut parts: Vec<&str> = s.split('+').collect();
        c.key = Key::from_name(parts.pop()?)?;
        for p in parts {
            match p {
                "Ctrl" => c.ctrl = true,
                "Shift" => c.shift = true,
                "Alt" => c.alt = true,
                _ => return None,
            }
        }
        Some(c)
    }
}

/// The keys of every action for one user.
#[derive(Clone, PartialEq, Debug)]
pub struct KeyMap {
    map: BTreeMap<Action, Vec<Combo>>,
}

impl Default for KeyMap {
    fn default() -> Self {
        Self { map: Action::all().into_iter().map(|a| (a, a.defaults())).collect() }
    }
}

impl KeyMap {
    pub fn combos(&self, a: Action) -> &[Combo] {
        self.map.get(&a).map(|v| v.as_slice()).unwrap_or(&[])
    }

    /// First key of the action, for button texts and hints. "no key" when it has none.
    pub fn label(&self, a: Action) -> String {
        self.combos(a).first().map(|c| c.label()).unwrap_or_else(|| "no key".into())
    }

    pub fn is_default(&self) -> bool {
        *self == Self::default()
    }

    /// True when a key of the action was pressed in this frame. The key press is removed
    /// from the input, so nothing else reacts to it.
    pub fn pressed(&self, i: &mut InputState, a: Action) -> bool {
        let combos = self.combos(a);
        if combos.is_empty() {
            return false;
        }
        let mut hit = false;
        i.events.retain(|e| match e {
            Event::Key { key, pressed: true, modifiers, .. } if combos.iter().any(|c| c.matches(*key, modifiers)) => {
                hit = true;
                false
            }
            _ => true,
        });
        hit
    }

    /// The class picked with a key in this frame, as its place in the class list.
    pub fn class_pressed(&self, i: &mut InputState) -> Option<usize> {
        let mut picked = None;
        for n in 0..9u8 {
            if self.pressed(i, Action::Class(n)) {
                picked = Some(n as usize);
            }
        }
        picked
    }

    /// Give the key to the action. Other actions that work on the same screen lose it.
    /// Returns the actions that lost it.
    pub fn add(&mut self, a: Action, c: Combo) -> Vec<Action> {
        let mut lost = Vec::new();
        for (other, combos) in self.map.iter_mut() {
            if *other != a && other.overlaps(a) && combos.contains(&c) {
                combos.retain(|x| *x != c);
                lost.push(*other);
            }
        }
        let v = self.map.entry(a).or_default();
        if !v.contains(&c) && v.len() < MAX_KEYS {
            v.push(c);
        }
        lost
    }

    pub fn remove(&mut self, a: Action, c: Combo) {
        if let Some(v) = self.map.get_mut(&a) {
            v.retain(|x| *x != c);
        }
    }

    /// Form of the saved file: action name to key texts.
    pub fn to_file(&self) -> BTreeMap<String, Vec<String>> {
        self.map.iter().map(|(a, v)| (a.id(), v.iter().map(|c| c.encode()).collect())).collect()
    }

    /// Reads a saved file. An action the file does not have keeps its default keys, so an
    /// action added in a later version works for users with an older file. Keys that can't
    /// be read are left out.
    pub fn from_file(file: &BTreeMap<String, Vec<String>>) -> Self {
        let mut km = Self::default();
        for a in Action::all() {
            if let Some(list) = file.get(&a.id()) {
                let mut v: Vec<Combo> = Vec::new();
                for c in list.iter().filter_map(|s| Combo::parse(s)) {
                    if !c.is_reserved() && !v.contains(&c) && v.len() < MAX_KEYS {
                        v.push(c);
                    }
                }
                km.map.insert(a, v);
            }
        }
        km
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_have_no_clash_on_one_screen() {
        let km = KeyMap::default();
        let all = Action::all();
        for (n, a) in all.iter().enumerate() {
            for b in &all[n + 1..] {
                if a.overlaps(*b) {
                    for c in km.combos(*a) {
                        assert!(!km.combos(*b).contains(c), "{a:?} and {b:?} share {}", c.label());
                    }
                }
            }
        }
    }

    #[test]
    fn file_round_trip() {
        let mut km = KeyMap::default();
        km.add(Action::Next, Combo { ctrl: true, shift: true, alt: true, key: Key::F5 });
        km.remove(Action::Save, Combo::ctrl(Key::S));
        let json = serde_json::to_string(&km.to_file()).unwrap();
        let back = KeyMap::from_file(&serde_json::from_str(&json).unwrap());
        assert_eq!(km, back);
        assert!(back.combos(Action::Save).is_empty());
    }

    #[test]
    fn every_default_survives_the_file() {
        let km = KeyMap::default();
        assert_eq!(KeyMap::from_file(&km.to_file()), km);
    }

    #[test]
    fn old_or_broken_file_keeps_defaults() {
        let mut file = BTreeMap::new();
        file.insert("next".to_string(), vec!["Q".to_string(), "Nonsense".to_string(), "Hyper+Q".to_string(), "Ctrl+C".to_string()]);
        file.insert("no_such_action".to_string(), vec!["W".to_string()]);
        let km = KeyMap::from_file(&file);
        assert_eq!(km.combos(Action::Next), &[Combo::plain(Key::Q)]);
        assert_eq!(km.combos(Action::Prev), KeyMap::default().combos(Action::Prev));
    }

    #[test]
    fn a_key_moves_to_the_new_action() {
        let mut km = KeyMap::default();
        let lost = km.add(Action::Save, Combo::plain(Key::D));
        assert_eq!(lost, vec![Action::Next]);
        assert_eq!(km.combos(Action::Next), &[Combo::plain(Key::ArrowRight)]);
        assert!(km.combos(Action::Save).contains(&Combo::plain(Key::D)));
    }

    #[test]
    fn box_and_classify_actions_can_share_a_key() {
        let mut km = KeyMap::default();
        // Delete is "delete box" with boxes and "clear class" in classification.
        let lost = km.add(Action::ClearClass, Combo::plain(Key::Delete));
        assert!(lost.is_empty());
        assert!(km.combos(Action::Delete).contains(&Combo::plain(Key::Delete)));
    }

    #[test]
    fn at_most_three_keys() {
        let mut km = KeyMap::default();
        for k in [Key::Q, Key::W, Key::E, Key::R] {
            km.add(Action::Save, Combo::plain(k));
        }
        assert_eq!(km.combos(Action::Save).len(), MAX_KEYS);
    }

    #[test]
    fn exact_modifiers() {
        let z = Combo::ctrl(Key::Z);
        let ctrl = Modifiers { ctrl: true, command: true, ..Default::default() };
        let ctrl_shift = Modifiers { ctrl: true, command: true, shift: true, ..Default::default() };
        assert!(z.matches(Key::Z, &ctrl));
        assert!(!z.matches(Key::Z, &ctrl_shift));
        assert!(!Combo::plain(Key::Z).matches(Key::Z, &ctrl));
    }
}
