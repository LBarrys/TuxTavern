//! The values a game keeps (variables, strings, its changeable database) as one list with names,
//! for the cheat menu and `tt --edit-save` (`TuxTavern`). A value goes by the number the game's own
//! commands use for it: `2_000_000 + n` a variable, `3_000_000 + n` a string,
//! `1_100_000_000 + type * 1_000_000 + row * 100 + field` a cell.

use std::collections::{BTreeSet, HashMap};
use std::io::{BufRead, Write};

use wolf_core::database::DbAddress;
use wolf_core::{Databases, DbCell, DbKind, EventScope, Saves, VarRef, VariableStore};

const VARIABLE: usize = 2_000_000;
const STRING: usize = 3_000_000;
const CELL: usize = 1_100_000_000;
/// The variables of one bank, and the system database's types that name its ten banks' variables.
const BANK: usize = 100_000;
const BANK_TYPES: std::ops::Range<usize> = 14..24;
/// The system database's type that names the strings.
const STRING_TYPE: usize = 4;
/// The system database's type that names the maps.
pub const MAP_TYPE: usize = 0;

/// None of the values belongs to a map event.
const SCOPE: EventScope = EventScope {
    map_id: 0,
    event_id: 0,
};

/// English for the names the game's maker gave, where the player had them translated.
#[derive(Debug, Default)]
pub struct Names(HashMap<String, String>);

impl Names {
    /// Takes `name<tab>English` lines; returns the last other one.
    pub fn learn(&mut self, text: &str) -> Option<String> {
        let mut said = None;
        for line in text.lines() {
            match line.split_once('\t') {
                Some((name, english)) if !english.is_empty() => {
                    self.0.insert(name.to_owned(), english.to_owned());
                }
                _ => said = Some(line.to_owned()),
            }
        }
        said
    }

    /// The English for `name`, or `name` itself.
    pub fn of(&self, name: String) -> String {
        self.0.get(name.trim()).cloned().unwrap_or(name)
    }

    /// Whether `name` is neither in English letters nor translated.
    pub fn lacks(&self, name: &str) -> bool {
        name.chars().any(|c| c.is_alphabetic() && !c.is_ascii()) && !self.0.contains_key(name)
    }
}

/// The names of all values and maps, as the game has them.
pub fn names(databases: &Databases) -> BTreeSet<String> {
    let mut all = BTreeSet::new();
    let mut add = |name: Option<String>| {
        if let Some(name) = name.as_deref().map(str::trim)
            && !name.is_empty()
            && !name.contains(['\n', '\t'])
        {
            all.insert(name.to_owned());
        }
    };
    for ty in BANK_TYPES.chain([STRING_TYPE, MAP_TYPE]) {
        for row in 0..databases.row_count(DbKind::System, ty).unwrap_or(0) {
            add(databases.data_name(DbKind::System, ty, row));
        }
    }
    for ty in 0..databases.type_count(DbKind::Variable) {
        add(databases.type_name(DbKind::Variable, ty));
        for row in 0..databases.row_count(DbKind::Variable, ty).unwrap_or(0) {
            add(databases.data_name(DbKind::Variable, ty, row));
        }
        for field in 0..databases.field_count(DbKind::Variable, ty).unwrap_or(0) {
            add(databases.field_name(DbKind::Variable, ty, field));
        }
    }
    all
}

fn raw(number: usize) -> i32 {
    i32::try_from(number).unwrap_or(i32::MAX)
}

/// The number of cell `field` of row `row` of type `ty`; `None` past what a number can say.
pub fn cell(ty: usize, row: usize, field: usize) -> Option<i32> {
    (ty < 100 && row < 10_000 && field < 100)
        .then(|| raw(CELL + ty * 1_000_000 + row * 100 + field))
}

fn at(ty: u32, row: u32, field: u32) -> DbAddress<'static> {
    let index = |n: u32| i32::try_from(n).unwrap_or(i32::MAX);
    DbAddress {
        type_name: None,
        type_index: index(ty),
        data_name: None,
        data_index: index(row),
        field_name: None,
        field_index: index(field),
    }
}

/// The variables the game declares.
pub fn variables(databases: &Databases) -> Vec<i32> {
    BANK_TYPES
        .enumerate()
        .flat_map(|(bank, ty)| {
            let rows = databases.row_count(DbKind::System, ty).unwrap_or(0);
            (0..rows.min(BANK)).map(move |n| raw(VARIABLE + bank * BANK + n))
        })
        .collect()
}

/// The strings the game declares.
pub fn strings(databases: &Databases) -> Vec<i32> {
    let rows = databases.row_count(DbKind::System, STRING_TYPE);
    (0..rows.unwrap_or(0)).map(|n| raw(STRING + n)).collect()
}

/// Every value there is.
pub fn all(databases: &Databases) -> Vec<i32> {
    let mut list = variables(databases);
    list.extend(strings(databases));
    for ty in 0..databases.type_count(DbKind::Variable) {
        let fields = databases.field_count(DbKind::Variable, ty).unwrap_or(0);
        for row in 0..databases.row_count(DbKind::Variable, ty).unwrap_or(0) {
            list.extend((0..fields).filter_map(|field| cell(ty, row, field)));
        }
    }
    list
}

/// The value with the number `raw`; `None` for a field that holds none.
pub fn get(variables: &VariableStore, databases: &Databases, raw: i32) -> Option<DbCell> {
    match VarRef::decode(raw) {
        VarRef::Normal(_) => Some(DbCell::Int(variables.get_int(SCOPE, raw))),
        VarRef::String(n) => Some(DbCell::Str(variables.string(n).to_owned())),
        VarRef::Cdb(c) => databases.get(
            DbKind::Variable,
            &at(c.type_index, c.data_index, c.field_index),
        ),
        _ => None,
    }
}

/// Stores the integer `value` under `raw`.
pub fn set_int(variables: &mut VariableStore, databases: &mut Databases, raw: i32, value: i32) {
    if let VarRef::Cdb(c) = VarRef::decode(raw) {
        let address = at(c.type_index, c.data_index, c.field_index);
        databases.set(DbKind::Variable, &address, DbCell::Int(value));
    } else {
        variables.set_int(SCOPE, raw, value);
    }
}

/// What the game's maker called the value `raw`, in English if `names` has it, after its number as
/// the editor shows it.
pub fn name(names: &Names, databases: &Databases, raw: i32) -> String {
    let index = |n: u32| usize::try_from(n).unwrap_or(usize::MAX);
    let named = |number: String, name: Option<String>| match name {
        Some(name) if !name.is_empty() => format!("{number} {}", names.of(name)),
        _ => number,
    };
    match VarRef::decode(raw) {
        VarRef::Normal(n) => {
            let (bank, slot) = (index(n) / BANK, index(n) % BANK);
            let number = if bank == 0 {
                format!("V{slot}")
            } else {
                format!("V{bank}-{slot}")
            };
            let ty = BANK_TYPES.start + bank;
            named(number, databases.data_name(DbKind::System, ty, slot))
        }
        VarRef::String(n) => named(
            format!("S{n}"),
            databases.data_name(DbKind::System, STRING_TYPE, index(n)),
        ),
        VarRef::Cdb(c) => {
            let (ty, row, field) = (
                index(c.type_index),
                index(c.data_index),
                index(c.field_index),
            );
            format!(
                "{} / {} / {}",
                type_name(names, databases, ty),
                row_name(names, databases, ty, row),
                field_name(names, databases, ty, field)
            )
        }
        _ => raw.to_string(),
    }
}

fn or_number(names: &Names, name: Option<String>, number: usize) -> String {
    match name {
        Some(name) if !name.trim().is_empty() => format!("{number} {}", names.of(name)),
        _ => number.to_string(),
    }
}

/// The name of type `ty` of the changeable database, after its number.
pub fn type_name(names: &Names, databases: &Databases, ty: usize) -> String {
    or_number(names, databases.type_name(DbKind::Variable, ty), ty)
}

/// The name of row `row` of type `ty`, after its number.
pub fn row_name(names: &Names, databases: &Databases, ty: usize, row: usize) -> String {
    or_number(names, databases.data_name(DbKind::Variable, ty, row), row)
}

/// The name of field `field` of type `ty`, after its number.
pub fn field_name(names: &Names, databases: &Databases, ty: usize, field: usize) -> String {
    or_number(
        names,
        databases.field_name(DbKind::Variable, ty, field),
        field,
    )
}

fn escape(text: &str) -> String {
    text.replace('\\', "\\\\")
        .replace('\n', "\\n")
        .replace('\r', "\\r")
        .replace('\t', "\\t")
}

fn unescape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        match (c, if c == '\\' { chars.next() } else { None }) {
            ('\\', Some('n')) => out.push('\n'),
            ('\\', Some('r')) => out.push('\r'),
            ('\\', Some('t')) => out.push('\t'),
            ('\\', Some(other)) => out.push(other),
            (c, _) => out.push(c),
        }
    }
    out
}

/// Writes the values of the save `path` (from the game's folder) to `out`, a line each: its
/// number, `i` or `s`, its value and its name, between tabs.
///
/// # Errors
///
/// A save that cannot be read, or an `out` that cannot be written.
pub fn read(
    saves: &Saves,
    databases: &Databases,
    path: &str,
    out: &mut dyn Write,
) -> Result<(), Box<dyn std::error::Error>> {
    let save = saves
        .load(0, path)
        .ok_or_else(|| format!("{path} is not a save this game's data can read"))?;
    let mut databases = databases.clone();
    let mut list = all(&databases);
    if let Some(cdb) = &save.cdb {
        databases
            .restore_variable(cdb)
            .map_err(|why| format!("{path} does not fit the game's database: {why:?}"))?;
        list = all(&databases);
    } else {
        // The save holds no database; the game's own values are not the save's.
        list.retain(|&raw| !matches!(VarRef::decode(raw), VarRef::Cdb(_)));
    }
    for raw in list {
        let (kind, value) = match get(&save.variables, &databases, raw) {
            Some(DbCell::Int(value)) => ('i', value.to_string()),
            Some(DbCell::Str(value)) => ('s', escape(&value)),
            None => continue,
        };
        let name = escape(&name(&Names::default(), &databases, raw));
        writeln!(out, "{raw}\t{kind}\t{value}\t{name}")?;
    }
    Ok(())
}

/// Stores the lines of `input` (a number, `i` or `s`, and a value, as [`read`] writes them) in the
/// save `path`.
///
/// # Errors
///
/// A line that is not one, or a value the save does not take.
pub fn write(
    saves: &Saves,
    path: &str,
    input: impl BufRead,
) -> Result<(), Box<dyn std::error::Error>> {
    for line in input.lines() {
        let line = line?;
        let bad = || format!("not a value: {line}");
        let mut parts = line.splitn(3, '\t');
        let (Some(raw), Some(kind), Some(value)) = (parts.next(), parts.next(), parts.next())
        else {
            return Err(bad().into());
        };
        let raw: i32 = raw.parse().map_err(|_| bad())?;
        let stored = if kind == "i" {
            saves.set_int(0, path, raw, value.parse().map_err(|_| bad())?)
        } else {
            saves.set_string(0, path, raw, &unescape(value))
        };
        if !stored {
            return Err(format!("the save does not take this value: {line}").into());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;
    use std::rc::Rc;
    use wolf_core::test_support::{db_type, row, test_database, test_system_database};
    use wolf_core::{MemorySaves, SaveData};
    use wolf_parsers::WolfDatabase;

    fn databases() -> Databases {
        Databases::new(None, Some(test_database()), Some(test_system_database()))
    }

    #[test]
    fn a_cell_is_read_written_and_named_by_its_number() {
        let (mut vars, mut dbs) = (VariableStore::new(), databases());
        let price = cell(1, 1, 1).unwrap();
        assert_eq!(price, 1_101_000_101);
        assert_eq!(get(&vars, &dbs, price), Some(DbCell::Int(8)));
        let mut english = Names::default();
        assert_eq!(name(&english, &dbs, price), "1 Items / 1 / 1 Price");
        assert!(names(&dbs).contains("Price"));
        let said = english.learn("Price\tCost\n価格\tCost\nDone.\n");
        assert_eq!(said.as_deref(), Some("Done."));
        assert_eq!(name(&english, &dbs, price), "1 Items / 1 / 1 Cost");
        assert!(english.lacks("剣") && !english.lacks("価格") && !english.lacks("HP"));
        set_int(&mut vars, &mut dbs, price, 99);
        set_int(&mut vars, &mut dbs, 2_100_003, 7);
        assert_eq!(get(&vars, &dbs, price), Some(DbCell::Int(99)));
        assert_eq!(get(&vars, &dbs, 2_100_003), Some(DbCell::Int(7)));
        assert!(name(&english, &dbs, 2_100_003).starts_with("V1-3"));
        assert!(all(&dbs).contains(&price));
    }

    #[test]
    fn a_saves_values_are_listed_and_written_back() {
        // Types up to the one naming the variables, three rows each; the strings' have a name.
        let mut entry = row(Vec::new(), &[]);
        entry.name = wolf_parsers::WolfString::new("Note");
        let types = (0..=BANK_TYPES.start).map(|_| db_type("", Vec::new(), vec![entry.clone(); 3]));
        let system = WolfDatabase {
            is_utf8: true,
            types: types.collect(),
        };
        let dbs = Databases::new(None, Some(test_database()), Some(system));
        let saves = Saves::new(Rc::new(MemorySaves::new())).with_native_magic(Some(0x9E));
        let mut data = SaveData::default();
        data.variables.set_int(SCOPE, 2_000_002, 41);
        assert!(saves.save(0, "Save/SaveData01.sav", &data));
        let lines = || {
            let mut out = Vec::new();
            read(&saves, &dbs, "Save/SaveData01.sav", &mut out).unwrap();
            String::from_utf8(out).unwrap()
        };
        assert!(lines().contains("2000002\ti\t41\tV2 Note\n"));
        let edit = "2000002\ti\t500\n3000001\ts\tA\\nB\\\\n\n";
        write(&saves, "Save/SaveData01.sav", edit.as_bytes()).unwrap();
        assert!(lines().contains("2000002\ti\t500\tV2 Note\n"));
        assert!(lines().contains("3000001\ts\tA\\nB\\\\n\tS1 Note\n"));
        assert!(write(&saves, "Save/SaveData01.sav", "x\ti\t1".as_bytes()).is_err());
        assert!(read(&saves, &dbs, "Save/None.sav", &mut Vec::new()).is_err());
    }
}
