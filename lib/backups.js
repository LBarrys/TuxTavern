'use strict';
// Copies of a game's saves, made by tt before the game starts (TUXTAVERN_BACKUPS) and put back by
// tt --restore. One folder a copy, named after the time; a save unchanged since the copy before is
// a hard link to it, so many copies take little room.
const fs = require('fs');
const path = require('path');

const FOLDER = /^(saves?|save ?data|user ?data)$/i;
const FILE = /\.(rxdata|rvdata2?|sav|rpgsave|rmmzsave)$/i;
// PMJS and games log into the save folder on every run: no reason for another copy.
const LOG = /(^|\/)logs\/|\.log$/i;

// The save files under DIR (a game's folder, www/ for MV): path -> stat. Links are not followed.
function listing(dir, all = false) {
  const found = new Map();
  const walk = rel => {
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const name = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) { if (rel || all || FOLDER.test(entry.name)) walk(name); }
      else if (entry.isFile() && !LOG.test(name) && (rel || all || FILE.test(name))) found.set(name, fs.statSync(path.join(dir, name)));
    }
  };
  walk('');
  return found;
}

// Times go through seconds in a double, so they may differ by less than a millisecond.
const same = (a, b) => !!a && !!b && a.size === b.size && Math.abs(a.mtimeMs - b.mtimeMs) < 2;

function copy(from, to, st) {
  fs.copyFileSync(from, to, fs.constants.COPYFILE_FICLONE);
  fs.utimesSync(to, st.atimeMs / 1000, st.mtimeMs / 1000);
}

// The copies in STORE, newest first.
function list(store) {
  let names;
  try { names = fs.readdirSync(store); } catch { return []; }
  return names.filter(n => /^\d{8}-\d{6}(-\d+)?$/.test(n))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    .map(name => {
      const files = listing(path.join(store, name), true);
      let bytes = 0;
      for (const st of files.values()) bytes += st.size;
      const t = /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)/.exec(name);
      return { name, dir: path.join(store, name), files, bytes, time: `${t[1]}-${t[2]}-${t[3]} ${t[4]}:${t[5]}:${t[6]}` };
    });
}

// Copies DIR's saves into STORE unless they are as in the newest copy; KEEP is how many copies stay
// (Infinity: all). Returns the new copy's folder, or '' for none.
function backup(dir, store, keep, now = new Date()) {
  const files = listing(dir), copies = list(store), last = copies[0];
  if (!files.size) return '';
  if (last && last.files.size === files.size && [...files].every(([name, st]) => same(st, last.files.get(name)))) return '';
  const two = n => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
  let name = stamp;
  for (let i = 2; fs.existsSync(path.join(store, name)); i++) name = `${stamp}-${i}`;
  // Built beside the others and renamed when whole.
  const part = path.join(store, `.part-${process.pid}`);
  try {
    for (const [file, st] of files) {
      const to = path.join(part, file);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      if (last && same(st, last.files.get(file))) {
        try { fs.linkSync(path.join(last.dir, file), to); continue; } catch { /* A file system without links. */ }
      }
      copy(path.join(dir, file), to, st);
    }
    fs.renameSync(part, path.join(store, name));
  } catch (error) {
    fs.rmSync(part, { recursive: true, force: true });
    throw error;
  }
  for (const old of copies.slice(Math.max(0, keep - 1))) fs.rmSync(old.dir, { recursive: true, force: true });
  return path.join(store, name);
}

// Puts COPY's files back into DIR. Saves made since stay: nothing is deleted. Each file is replaced
// whole, and only inside DIR, whatever links the game may have left there.
function restore(copied, dir) {
  const root = fs.realpathSync(dir);
  for (const [file, st] of copied.files) {
    const to = path.join(root, file);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (fs.realpathSync(path.dirname(to)) !== path.dirname(to)) throw new Error(`${path.dirname(to)} is a link; not restoring through it`);
    const part = `${to}.tt-part`;
    fs.rmSync(part, { force: true });
    copy(path.join(copied.dir, file), part, st);
    fs.renameSync(part, to);
  }
}

module.exports = { backup, list, listing, restore };
