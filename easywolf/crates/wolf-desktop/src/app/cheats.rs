//! The F8 cheat menu of `TuxTavern`'s other engines, for WOLF games. `tt` allows it with
//! `TUXTAVERN_CHEAT=1`; without that, F8 is the debug panel's. The game stands still while it is
//! open.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::{Read, Write};
use std::process::{Command, Stdio};
use std::thread::JoinHandle;

use winit::keyboard::KeyCode;
use wolf_core::collision::is_empty_tile;
use wolf_core::{DbCell, DbKind, MapCollision};
use wolf_host_ui::SettingsSession;
use wolf_render::Color;
use wolf_render::overlay::{OverlayCanvas, ui_scale};

use super::DesktopApp;
use crate::values::{self, Names};

/// The game's speeds, in ticks run for two that are due.
const SPEEDS: [(u32, &str); 6] = [
    (1, "x0.5"),
    (2, "x1"),
    (3, "x1.5"),
    (4, "x2"),
    (6, "x3"),
    (8, "x4"),
];
const NORMAL_SPEED: usize = 1;
/// The most characters of a string value shown.
const SHOWN: usize = 40;

const BACK: Color = Color::rgb(0x10, 0x14, 0x1C);
const SELECTED: Color = Color::rgb(0x2B, 0x3A, 0x55);
const TEXT: Color = Color::rgb(0xE6, 0xEA, 0xF2);
const DIM: Color = Color::rgb(0x93, 0x9D, 0xB0);
const ACCENT: Color = Color::rgb(0xFF, 0xD1, 0x66);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
enum Page {
    Main,
    Variables,
    Strings,
    Types,
    Rows(usize),
    Fields(usize, usize),
    Everything,
    Changes,
    Maps,
}

/// What a row does.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Act {
    Nothing,
    Search,
    Open(Page),
    NoClip,
    Speed,
    Translate,
    /// A whole number of the game's, by its number ([`values`]).
    Number(i32),
    Map(u32),
}

#[derive(Debug, Clone)]
struct Row {
    label: String,
    value: String,
    act: Act,
}

impl Row {
    fn new(label: impl Into<String>, value: impl Into<String>, act: Act) -> Self {
        Self {
            label: label.into(),
            value: value.into(),
            act,
        }
    }
}

/// What the keys are typed into.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Typing {
    Search,
    Number(i32, String),
}

#[derive(Debug, Default)]
pub(super) struct Cheats {
    /// `tt` turned the menu on.
    pub(super) allowed: bool,
    open: bool,
    /// The pages gone through to the one shown, last.
    path: Vec<Page>,
    /// The row each page was left on.
    cursors: HashMap<Page, usize>,
    /// The page's rows, those the search keeps.
    rows: Vec<Row>,
    search: String,
    typing: Option<Typing>,
    /// What the last action said.
    note: String,
    no_clip: bool,
    speed: Option<usize>,
    /// The half tick the speed left over.
    half: u32,
    /// The numbers held at a value.
    locks: BTreeMap<i32, i32>,
    /// Every value when the menu was last closed, and those the game has changed since.
    before: HashMap<i32, DbCell>,
    changes: Vec<(i32, DbCell)>,
    /// English for the game's names, and the command that gives more, if it may be asked.
    names: Names,
    translator: Vec<String>,
    translating: Option<JoinHandle<std::io::Result<String>>>,
}

/// Runs `command` with `names` as its input, a line each; returns what it writes.
fn ask(command: &[String], names: &str) -> std::io::Result<String> {
    let (program, args) = command.split_first().ok_or(std::io::ErrorKind::NotFound)?;
    let mut child = Command::new(program)
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()?;
    // Dropped once written, which ends the command's input.
    if let Some(mut input) = child.stdin.take() {
        input.write_all(names.as_bytes())?;
    }
    let mut answer = String::new();
    if let Some(mut output) = child.stdout.take() {
        output.read_to_string(&mut answer)?;
    }
    child.wait()?;
    Ok(answer)
}

fn shown(value: &DbCell) -> String {
    match value {
        DbCell::Int(value) => value.to_string(),
        DbCell::Str(value) => {
            let line = value.replace(['\r', '\n'], " ");
            match line.char_indices().nth(SHOWN) {
                Some((cut, _)) => format!("{}…", line.get(..cut).unwrap_or_default()),
                None => line,
            }
        }
    }
}

impl Cheats {
    pub(super) fn is_open(&self) -> bool {
        self.open
    }

    fn page(&self) -> Page {
        self.path.last().copied().unwrap_or(Page::Main)
    }

    fn cursor(&self) -> usize {
        let at = self.cursors.get(&self.page()).copied().unwrap_or(0);
        at.min(self.rows.len().saturating_sub(1))
    }

    fn selected(&self) -> Act {
        self.rows.get(self.cursor()).map_or(Act::Nothing, |r| r.act)
    }

    fn step(&mut self, down: bool, by: usize) {
        let (at, last) = (self.cursor(), self.rows.len().saturating_sub(1));
        let next = match (down, by) {
            (true, 1) if at == last => 0,
            (false, 1) if at == 0 => last,
            (true, _) => at.saturating_add(by).min(last),
            (false, _) => at.saturating_sub(by),
        };
        self.cursors.insert(self.page(), next);
    }

    fn speed(&self) -> usize {
        self.speed.unwrap_or(NORMAL_SPEED)
    }

    /// The ticks to run for `ticks` that are due at the speed chosen.
    pub(super) fn ticks(&mut self, ticks: u32) -> u32 {
        let (halves, _) = SPEEDS.get(self.speed()).copied().unwrap_or((2, ""));
        let due = ticks.saturating_mul(halves).saturating_add(self.half);
        self.half = due % 2;
        due / 2
    }

    /// Draws the open menu over a window of `width` x `height`.
    pub(super) fn compose(&self, session: &mut SettingsSession, width: u32, height: u32) {
        session.compose_panel(width, height, |canvas| draw(self, canvas, width, height));
    }
}

impl DesktopApp {
    /// Turns the cheat menu on or off.
    pub fn allow_cheats(&mut self, allowed: bool) {
        self.cheats.allowed = allowed;
    }

    /// Gives the menu `known` English names (`name<tab>English` lines), and the command that
    /// translates more; none, and it does not offer to.
    pub fn set_cheat_names(&mut self, known: &str, translator: Vec<String>) {
        self.cheats.names.learn(known);
        self.cheats.translator = translator;
    }

    fn lacks_names(&self) -> bool {
        !self.cheats.translator.is_empty()
            && values::names(&self.host.events.world.databases)
                .iter()
                .any(|name| self.cheats.names.lacks(name))
    }

    fn translate_names(&mut self) {
        "Translating...".clone_into(&mut self.cheats.note);
        if self.cheats.translating.is_some() {
            return;
        }
        let mut names = String::new();
        for name in values::names(&self.host.events.world.databases) {
            names.push_str(&name);
            names.push('\n');
        }
        let command = self.cheats.translator.clone();
        self.cheats.translating = Some(std::thread::spawn(move || ask(&command, &names)));
    }

    /// Takes the translation in once it is done.
    pub(super) fn take_translation(&mut self) {
        if !(self.cheats.translating.as_ref()).is_some_and(JoinHandle::is_finished) {
            return;
        }
        let answer = self.cheats.translating.take().map(JoinHandle::join);
        self.cheats.note = match answer {
            Some(Ok(Ok(text))) => self.cheats.names.learn(&text).unwrap_or_default(),
            Some(Ok(Err(why))) => format!("Not translated: {why}"),
            _ => "Not translated.".to_owned(),
        };
        if self.cheats.open {
            self.list_cheats();
            self.request_redraw();
        }
    }

    fn cheat_value(&self, raw: i32) -> Option<DbCell> {
        let world = &self.host.events.world;
        values::get(&world.variables, &world.databases, raw)
    }

    fn cheat_set(&mut self, raw: i32, value: i32) {
        let world = &mut self.host.events.world;
        values::set_int(&mut world.variables, &mut world.databases, raw, value);
        if let Some(lock) = self.cheats.locks.get_mut(&raw) {
            *lock = value;
        }
    }

    /// Puts the cheats in force before a tick.
    pub(super) fn apply_cheats(&mut self) {
        if self.cheats.no_clip {
            self.host.events.world.no_clip = true;
        }
        let world = &mut self.host.events.world;
        for (&raw, &value) in &self.cheats.locks {
            values::set_int(&mut world.variables, &mut world.databases, raw, value);
        }
    }

    fn open_cheats(&mut self) {
        self.release_game_input();
        self.cheats.open = true;
        self.cheats.note.clear();
        if self.cheats.path.is_empty() {
            self.cheats.path.push(Page::Main);
        }
        let mut changes = Vec::new();
        if !self.cheats.before.is_empty() {
            for raw in values::all(&self.host.events.world.databases) {
                let now = self.cheat_value(raw);
                // A row added since has no value from before.
                if let Some(old) = self.cheats.before.get(&raw)
                    && now.as_ref() != Some(old)
                {
                    changes.push((raw, old.clone()));
                }
            }
        }
        self.cheats.changes = changes;
        self.list_cheats();
    }

    fn close_cheats(&mut self) {
        self.cheats.open = false;
        self.cheats.typing = None;
        self.cheats.rows = Vec::new();
        self.cheats.before = values::all(&self.host.events.world.databases)
            .into_iter()
            .filter_map(|raw| Some((raw, self.cheat_value(raw)?)))
            .collect();
        self.release_game_input();
    }

    /// The row of value `raw`, labelled `label`.
    fn value_row(&self, raw: i32, label: String) -> Option<Row> {
        let value = self.cheat_value(raw)?;
        let act = match value {
            DbCell::Int(_) => Act::Number(raw),
            DbCell::Str(_) => Act::Nothing,
        };
        let lock = if self.cheats.locks.contains_key(&raw) {
            " [locked]"
        } else {
            ""
        };
        Some(Row::new(label, format!("{}{lock}", shown(&value)), act))
    }

    fn value_rows(&self, list: Vec<i32>) -> Vec<Row> {
        let databases = &self.host.events.world.databases;
        list.into_iter()
            .filter_map(|raw| self.value_row(raw, values::name(&self.cheats.names, databases, raw)))
            .collect()
    }

    fn main_rows(&self) -> Vec<Row> {
        let speed = SPEEDS.get(self.cheats.speed()).map_or("", |s| s.1);
        let open = |label: &str, page| Row::new(label, ">", Act::Open(page));
        let mut rows = vec![
            Row::new(
                "Walk through walls",
                if self.cheats.no_clip { "on" } else { "off" },
                Act::NoClip,
            ),
            Row::new("Game speed", speed, Act::Speed),
            open("Recent changes", Page::Changes),
            open("Variables", Page::Variables),
            open("Strings", Page::Strings),
            open("Database", Page::Types),
            open("Find a value", Page::Everything),
            open("Teleport", Page::Maps),
        ];
        if self.lacks_names() {
            let own = std::env::var_os("TUXTAVERN_TRANSLATE").is_some_and(|line| !line.is_empty());
            let with = if own { "" } else { " (Google)" };
            let label = format!("Translate names to English{with}");
            rows.push(Row::new(label, "", Act::Translate));
        }
        rows
    }

    fn change_rows(&self) -> Vec<Row> {
        let databases = &self.host.events.world.databases;
        self.cheats
            .changes
            .iter()
            .filter_map(|(raw, old)| {
                let name = values::name(&self.cheats.names, databases, *raw);
                self.value_row(*raw, format!("{name} (was {})", shown(old)))
            })
            .collect()
    }

    fn map_rows(&self) -> Vec<Row> {
        let databases = &self.host.events.world.databases;
        let count = databases.row_count(DbKind::System, values::MAP_TYPE);
        (0..count.unwrap_or(0))
            .filter_map(|id| {
                let name = databases.data_name(DbKind::System, values::MAP_TYPE, id)?;
                let map = u32::try_from(id).ok()?;
                (!name.is_empty()).then(|| {
                    let name = self.cheats.names.of(name);
                    Row::new(format!("{id} {name}"), "", Act::Map(map))
                })
            })
            .collect()
    }

    /// Makes the page's rows again, as the values are now.
    fn list_cheats(&mut self) {
        let databases = &self.host.events.world.databases;
        let page = self.cheats.page();
        let rows = match page {
            Page::Main => self.main_rows(),
            Page::Variables => self.value_rows(values::variables(databases)),
            Page::Strings => self.value_rows(values::strings(databases)),
            Page::Types => (0..databases.type_count(DbKind::Variable))
                .map(|ty| {
                    Row::new(
                        values::type_name(&self.cheats.names, databases, ty),
                        ">",
                        Act::Open(Page::Rows(ty)),
                    )
                })
                .collect(),
            Page::Rows(ty) => (0..databases.row_count(DbKind::Variable, ty).unwrap_or(0))
                .map(|row| {
                    let open = Act::Open(Page::Fields(ty, row));
                    Row::new(
                        values::row_name(&self.cheats.names, databases, ty, row),
                        ">",
                        open,
                    )
                })
                .collect(),
            Page::Fields(ty, row) => (0..databases.field_count(DbKind::Variable, ty).unwrap_or(0))
                .filter_map(|field| {
                    let label = values::field_name(&self.cheats.names, databases, ty, field);
                    self.value_row(values::cell(ty, row, field)?, label)
                })
                .collect(),
            Page::Everything => self.value_rows(values::all(databases)),
            Page::Changes => self.change_rows(),
            Page::Maps => self.map_rows(),
        };
        self.cheats.rows = if page == Page::Main {
            rows
        } else {
            self.searched(rows)
        };
    }

    /// The search row, and those of `rows` that hold the search's words in their name, or are
    /// exactly it in their value.
    fn searched(&self, rows: Vec<Row>) -> Vec<Row> {
        let search = self.cheats.search.to_lowercase();
        let mut kept = vec![Row::new("Search", self.cheats.search.clone(), Act::Search)];
        kept.extend(rows.into_iter().filter(|row| {
            let value = row.value.strip_suffix(" [locked]").unwrap_or(&row.value);
            search.is_empty()
                || value.to_lowercase() == search
                || row.label.to_lowercase().contains(&search)
        }));
        kept
    }

    fn open_page(&mut self, page: Page) {
        self.cheats.path.push(page);
        self.cheats.search.clear();
        self.list_cheats();
    }

    fn confirm_cheat(&mut self) {
        match self.cheats.selected() {
            Act::Nothing => {}
            Act::Search => self.cheats.typing = Some(Typing::Search),
            Act::Open(page) => self.open_page(page),
            Act::NoClip | Act::Speed => self.adjust_cheat(true, 1),
            Act::Number(raw) => self.cheats.typing = Some(Typing::Number(raw, String::new())),
            Act::Map(map) => self.teleport(map),
            Act::Translate => self.translate_names(),
        }
    }

    fn adjust_cheat(&mut self, up: bool, by: i32) {
        match self.cheats.selected() {
            Act::NoClip => self.cheats.no_clip = !self.cheats.no_clip,
            Act::Speed => {
                let count = SPEEDS.len();
                let step = if up { 1 } else { count - 1 };
                self.cheats.speed = Some((self.cheats.speed() + step) % count);
            }
            Act::Number(raw) => {
                if let Some(DbCell::Int(value)) = self.cheat_value(raw) {
                    let change = if up { by } else { -by };
                    self.cheat_set(raw, value.saturating_add(change));
                }
            }
            _ => return,
        }
        self.list_cheats();
    }

    /// Holds the selected number at its value, or lets it go.
    fn lock_cheat(&mut self) {
        if let Act::Number(raw) = self.cheats.selected()
            && let Some(DbCell::Int(value)) = self.cheat_value(raw)
        {
            if self.cheats.locks.remove(&raw).is_none() {
                self.cheats.locks.insert(raw, value);
            }
            self.list_cheats();
        }
    }

    /// Takes the hero to map `map`, where [`Self::landing`] says.
    fn teleport(&mut self, map: u32) {
        if let Err(why) = self.host.transfer(map, 0, 0) {
            self.cheats.note = format!("Cannot go there: {why:?}");
            return;
        }
        let (x, y) = self.landing();
        if let Err(why) = self.host.transfer(map, x, y) {
            self.cheats.note = format!("Cannot go there: {why:?}");
            return;
        }
        self.close_cheats();
    }

    /// Where to stand on the map: see [`landing`]. Walls' tops and roofs are open too, but drawn
    /// over the hero.
    fn landing(&self) -> (i32, i32) {
        let (map, tileset) = (&self.host.map, &self.host.tileset);
        let collision = MapCollision::new(map, tileset);
        let layers = usize::try_from(map.layer_count).unwrap_or(0);
        let tile = |x: i32, y: i32, layer: usize| {
            let index = |n: i32| usize::try_from(n).ok();
            let (width, height) = (
                usize::try_from(map.width).ok()?,
                usize::try_from(map.height).ok()?,
            );
            let at = (layer * height + index(y)?) * width + index(x)?;
            map.tiles.get(at).copied()
        };
        let size = |n: u32| i32::try_from(n).unwrap_or(1).max(1);
        landing(size(map.width), size(map.height), |x, y| {
            let mut shown = (0..layers)
                .filter_map(|layer| Some((layer, tile(x, y, layer)?)))
                .filter(|&(layer, raw)| !is_empty_tile(raw, layer))
                .map(|(_, raw)| MapCollision::tile_slot(raw))
                .peekable();
            collision.is_fully_passable(x, y)
                && shown.peek().is_some()
                && !shown.any(|slot| tileset.is_drawn_above_characters(slot))
        })
    }

    fn cheat_typed(&mut self, code: KeyCode, text: &str) {
        let Some(mut typing) = self.cheats.typing.take() else {
            return;
        };
        let typed: String = text.chars().filter(|c| !c.is_control()).collect();
        match (code, &mut typing) {
            (KeyCode::Enter | KeyCode::NumpadEnter, Typing::Number(raw, number)) => {
                if let Ok(value) = number.parse() {
                    self.cheat_set(*raw, value);
                }
                self.list_cheats();
                return;
            }
            (KeyCode::Escape, _) | (KeyCode::Enter | KeyCode::NumpadEnter, Typing::Search) => {
                return;
            }
            (KeyCode::Backspace, Typing::Number(_, number)) => {
                number.pop();
            }
            (_, Typing::Number(_, number)) => {
                let fits = |c: &char| c.is_ascii_digit() || *c == '-';
                number.extend(typed.chars().filter(fits));
            }
            (KeyCode::Backspace, Typing::Search) => {
                self.cheats.search.pop();
                self.list_cheats();
            }
            (_, Typing::Search) => {
                self.cheats.search.push_str(&typed);
                self.list_cheats();
            }
        }
        self.cheats.typing = Some(typing);
    }

    /// A key of the keyboard, `text` what it types; true when the menu took it.
    pub(super) fn cheat_key(
        &mut self,
        code: KeyCode,
        pressed: bool,
        repeat: bool,
        text: &str,
    ) -> bool {
        if !self.cheats.allowed || (!self.cheats.open && code != KeyCode::F8) {
            return false;
        }
        if matches!(code, KeyCode::ShiftLeft | KeyCode::ShiftRight) {
            self.shift_held = pressed;
        }
        if !pressed {
            return true;
        }
        let (by, page) = if self.shift_held { (10, 50) } else { (1, 10) };
        match code {
            KeyCode::F8 if repeat => {}
            KeyCode::F8 if self.cheats.open => self.close_cheats(),
            KeyCode::F8 => self.open_cheats(),
            _ if self.cheats.typing.is_some() => self.cheat_typed(code, text),
            KeyCode::ArrowUp => self.cheats.step(false, 1),
            KeyCode::ArrowDown => self.cheats.step(true, 1),
            KeyCode::PageUp => self.cheats.step(false, page),
            KeyCode::PageDown => self.cheats.step(true, page),
            KeyCode::ArrowLeft => self.adjust_cheat(false, by),
            KeyCode::ArrowRight => self.adjust_cheat(true, by),
            _ if repeat => {}
            KeyCode::Enter | KeyCode::NumpadEnter | KeyCode::Space | KeyCode::KeyZ => {
                self.confirm_cheat();
            }
            KeyCode::KeyL => self.lock_cheat(),
            KeyCode::Escape | KeyCode::KeyX if self.cheats.path.len() > 1 => {
                self.cheats.path.pop();
                self.cheats.search.clear();
                self.list_cheats();
            }
            KeyCode::Escape | KeyCode::KeyX => self.close_cheats(),
            _ => {}
        }
        self.request_redraw();
        true
    }
}

/// The tile nearest the middle of a `width` x `height` map, of its largest connected area of
/// `open` tiles; the middle when there are none.
fn landing(width: i32, height: i32, open: impl Fn(i32, i32) -> bool) -> (i32, i32) {
    let (mx, my) = (width / 2, height / 2);
    let mut left: HashSet<(i32, i32)> = (0..height)
        .flat_map(|y| (0..width).map(move |x| (x, y)))
        .filter(|&(x, y)| open(x, y))
        .collect();
    let mut largest = Vec::new();
    while let Some(&first) = left.iter().next() {
        left.remove(&first);
        let mut area = vec![first];
        let mut at = 0;
        while let Some(&(x, y)) = area.get(at) {
            let around = [(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)];
            area.extend(around.into_iter().filter(|next| left.remove(next)));
            at += 1;
        }
        if area.len() > largest.len() {
            largest = area;
        }
    }
    let far = |&(x, y): &(i32, i32)| ((x - mx).pow(2) + (y - my).pow(2), x, y);
    largest.into_iter().min_by_key(far).unwrap_or((mx, my))
}

/// The part of `text` that fits in `room` pixels.
fn fitted(canvas: &OverlayCanvas<'_>, text: &str, scale: u32, room: u32) -> String {
    if canvas.text_width(text, scale) <= room {
        return text.to_owned();
    }
    let mut cut = String::new();
    for c in text.chars() {
        cut.push(c);
        if canvas.text_width(&format!("{cut}…"), scale) > room {
            cut.pop();
            break;
        }
    }
    cut.push('…');
    cut
}

fn draw(cheats: &Cheats, canvas: &mut OverlayCanvas<'_>, width: u32, height: u32) {
    let px = |n: u32| i32::try_from(n).unwrap_or(i32::MAX);
    // A size above the HUD's: names are Japanese more often than not, and read closely.
    let scale = ui_scale(width, height) + 1;
    let (line, pad) = (12 * scale, 6 * scale);
    canvas.fill_rect(0, 0, width, height, Color { a: 0xE6, ..BACK });
    let title = match cheats.page() {
        Page::Main => "Cheats",
        Page::Variables => "Variables",
        Page::Strings => "Strings",
        Page::Types | Page::Rows(_) | Page::Fields(..) => "Database",
        Page::Everything => "Find a value",
        Page::Changes => "Recent changes (since this menu was last closed)",
        Page::Maps => "Teleport",
    };
    canvas.draw_text(title, px(pad), px(pad), scale, ACCENT);
    let help = match (&cheats.typing, cheats.note.is_empty()) {
        (Some(_), _) => "Type, Enter: done, Esc: cancel",
        (None, false) => cheats.note.as_str(),
        (None, true) => "Shift+arrows: x10  Enter: open, type  L: lock  Esc: back  F8: close",
    };
    let room = width.saturating_sub(2 * pad);
    let help = fitted(canvas, help, scale, room);
    canvas.draw_text(&help, px(pad), px(height.saturating_sub(line)), scale, DIM);
    let top = pad + line + line / 2;
    let fits = usize::try_from(height.saturating_sub(top + 2 * line) / line)
        .unwrap_or(1)
        .max(1);
    let cursor = cheats.cursor();
    let first = cursor
        .saturating_sub(fits / 2)
        .min(cheats.rows.len().saturating_sub(fits));
    let mut y = top;
    for (at, row) in cheats.rows.iter().enumerate().skip(first).take(fits) {
        let chosen = at == cursor;
        if chosen {
            canvas.fill_rect(
                px(pad / 2),
                px(y),
                width.saturating_sub(pad),
                line,
                SELECTED,
            );
        }
        let value = match &cheats.typing {
            Some(Typing::Number(_, number)) if chosen => format!("{number}_"),
            Some(Typing::Search) if row.act == Act::Search => format!("{}_", row.value),
            _ => row.value.clone(),
        };
        let value = fitted(canvas, &value, scale, room / 2);
        let taken = canvas.text_width(&value, scale);
        let label = fitted(canvas, &row.label, scale, room.saturating_sub(taken + pad));
        let text_y = px(y + 2 * scale);
        canvas.draw_text(&label, px(pad), text_y, scale, TEXT);
        let right = width.saturating_sub(pad + taken);
        canvas.draw_text(
            &value,
            px(right),
            text_y,
            scale,
            if chosen { ACCENT } else { DIM },
        );
        y += line;
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::rig;
    use super::*;
    use pretty_assertions::assert_eq;
    use std::time::Instant;
    use wolf_core::Databases;
    use wolf_core::test_support::{test_database, test_system_database};

    fn press(app: &mut DesktopApp, code: KeyCode) -> bool {
        app.cheat_key(code, true, false, "")
    }

    fn write(app: &mut DesktopApp, text: &str) {
        for c in text.chars() {
            app.cheat_key(KeyCode::KeyA, true, false, &c.to_string());
        }
    }

    fn labels(app: &DesktopApp) -> Vec<String> {
        app.cheats
            .rows
            .iter()
            .map(|row| row.label.clone())
            .collect()
    }

    fn open(app: &mut DesktopApp, label: &str) {
        let at = labels(app).iter().position(|l| l == label).unwrap();
        app.cheats.cursors.insert(app.cheats.page(), at);
        press(app, KeyCode::Enter);
    }

    fn with_data(tag: &str) -> super::super::tests::Rig {
        let mut rig = rig(tag);
        rig.app.allow_cheats(true);
        rig.app.host.events.world.databases =
            Databases::new(None, Some(test_database()), Some(test_system_database()));
        rig
    }

    #[test]
    fn f8_is_the_debug_panels_unless_tt_allows_the_menu() {
        let mut rig = rig("cheats-off");
        assert!(!press(&mut rig.app, KeyCode::F8));
        rig.app.allow_cheats(true);
        assert!(
            !press(&mut rig.app, KeyCode::ArrowUp),
            "closed, the keys are the game's"
        );
        assert!(press(&mut rig.app, KeyCode::F8));
        assert!(rig.app.cheats.is_open());
        rig.app.run_ticks(3, Instant::now());
        assert_eq!(rig.app.host.tick_count, 0, "the game stands still");
        press(&mut rig.app, KeyCode::F8);
        rig.app.run_ticks(3, Instant::now());
        assert_eq!(rig.app.host.tick_count, 3);
    }

    #[test]
    fn a_number_is_found_by_its_value_typed_and_locked() {
        let mut rig = with_data("cheats-find");
        let app = &mut rig.app;
        press(app, KeyCode::F8);
        open(app, "Find a value");
        press(app, KeyCode::Enter);
        write(app, "8");
        press(app, KeyCode::Enter);
        let price = "1 Items / 1 / 1 Price";
        assert!(labels(app).contains(&price.to_owned()), "{:?}", labels(app));
        open(app, price);
        write(app, "x-12");
        press(app, KeyCode::Enter);
        let raw = values::cell(1, 1, 1).unwrap();
        assert_eq!(app.cheat_value(raw), Some(DbCell::Int(-12)));
        app.cheats.search.clear();
        app.list_cheats();
        let at = labels(app).iter().position(|l| l == price).unwrap();
        app.cheats.cursors.insert(Page::Everything, at);
        app.shift_held = true;
        press(app, KeyCode::ArrowRight);
        assert_eq!(app.cheat_value(raw), Some(DbCell::Int(-2)));
        press(app, KeyCode::KeyL);
        press(app, KeyCode::F8);
        let world = &mut app.host.events.world;
        values::set_int(&mut world.variables, &mut world.databases, raw, 5);
        app.run_ticks(1, Instant::now());
        assert_eq!(app.cheat_value(raw), Some(DbCell::Int(-2)), "locked");
        press(app, KeyCode::F8);
        assert_eq!(
            app.cheats.page(),
            Page::Everything,
            "opens where it was left"
        );
    }

    #[test]
    fn what_changed_since_the_menu_closed_is_listed() {
        let mut rig = with_data("cheats-changes");
        let app = &mut rig.app;
        press(app, KeyCode::F8);
        press(app, KeyCode::F8);
        let world = &mut app.host.events.world;
        values::set_int(&mut world.variables, &mut world.databases, 1_100_000_100, 4);
        press(app, KeyCode::F8);
        open(app, "Recent changes");
        assert_eq!(
            labels(app),
            ["Search", "0 Owned Items / 1 / 0 Owned Quantity (was 3)"]
        );
    }

    #[test]
    fn names_are_shown_in_english_once_translated() {
        let mut rig = with_data("cheats-names");
        let app = &mut rig.app;
        let mut system = test_system_database();
        system.types[0].data[0].name = wolf_parsers::WolfString::new("町");
        app.host.events.world.databases = Databases::new(None, Some(test_database()), Some(system));
        press(app, KeyCode::F8);
        let row = "Translate names to English (Google)";
        assert!(!labels(app).contains(&row.to_owned()), "nothing to ask");
        press(app, KeyCode::F8);
        let script = "grep 町 >/dev/null && printf '町\\tTown\\nDone.\\n'";
        let command = ["sh", "-c", script].map(str::to_owned).to_vec();
        app.set_cheat_names("Price\tCost\n", command);
        press(app, KeyCode::F8);
        open(app, row);
        while app.cheats.translating.is_some() {
            std::thread::sleep(std::time::Duration::from_millis(5));
            app.run_ticks(1, Instant::now());
        }
        assert_eq!(app.cheats.note, "Done.");
        assert!(!labels(app).contains(&row.to_owned()), "all are translated");
        open(app, "Teleport");
        assert!(
            labels(app).contains(&"0 Town".to_owned()),
            "{:?}",
            labels(app)
        );
        press(app, KeyCode::Escape);
        open(app, "Find a value");
        let price = "1 Items / 1 / 1 Cost".to_owned();
        assert!(labels(app).contains(&price), "known from the start");
    }

    #[test]
    fn the_speed_and_the_walls() {
        let mut rig = with_data("cheats-speed");
        let app = &mut rig.app;
        press(app, KeyCode::F8);
        press(app, KeyCode::Enter);
        press(app, KeyCode::ArrowDown);
        press(app, KeyCode::ArrowLeft);
        press(app, KeyCode::Escape);
        assert!(!app.cheats.is_open());
        for _ in 0..4 {
            app.run_ticks(1, Instant::now());
        }
        assert_eq!(app.host.tick_count, 2, "half the speed");
        assert!(app.host.events.world.no_clip);
        app.cheats.speed = Some(5);
        app.run_ticks(1, Instant::now());
        assert_eq!(app.host.tick_count, 6);
    }

    #[test]
    fn teleport_lands_in_the_largest_open_area() {
        let map = ["..#....", "..#....", "###.#..", ".#....."];
        let open = |x: i32, y: i32| {
            let row = map[usize::try_from(y).unwrap()].as_bytes();
            row[usize::try_from(x).unwrap()] == b'.'
        };
        assert_eq!(landing(7, 4, open), (3, 2));
        assert_eq!(landing(3, 4, open), (1, 1), "the larger of two corners");
        assert_eq!(landing(7, 4, |_, _| false), (3, 2));
    }

    #[test]
    fn the_menu_is_drawn() {
        let mut rig = with_data("cheats-draw");
        let app = &mut rig.app;
        press(app, KeyCode::F8);
        app.cheats.compose(&mut app.session, 640, 480);
        let first = app.session.layer().revision();
        press(app, KeyCode::ArrowDown);
        app.cheats.compose(&mut app.session, 640, 480);
        assert_eq!(app.session.layer().size(), (640, 480));
        assert_ne!(app.session.layer().revision(), first);
    }
}
