'use strict';
// lib/backups.js: copies of a game's saves, and putting one back.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { backup, list, listing, restore } = require('../../lib/backups.js');

let failed = 0;
function is(desc, got, want) {
  got = JSON.stringify(got);
  want = JSON.stringify(want);
  if (got === want) { console.log('ok backups: ' + desc); return; }
  failed++;
  console.log('FAIL backups: ' + desc + ' (got ' + got + ', wanted ' + want + ')');
}

const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tuxtavern-backups-')));
const game = path.join(top, 'game'), store = path.join(top, 'store');
let clock = 1e9;
const put = (name, data) => {
  const file = path.join(game, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  fs.utimesSync(file, ++clock, clock + 0.123);
};
const text = (...names) => fs.readFileSync(path.join(...names), 'utf8');
const at = n => new Date(2027, 0, 2, 3, 4, n);
try {
  is('a game without saves has nothing to copy', [backup(game + '/..', store, 5, at(0)), list(store)], ['', []]);
  put('save/file1.rpgsave', 'one'); put('save/file2.rpgsave', 'two');
  put('save/game-files/files/logs/today.txt', 'log'); put('save/debug.log', 'log'); put('data/Map001.json', '{}'); put('Save01.rvdata2', 'ace');
  put('Save/SaveData01.sav', 'wolf'); put('UserData/Save1.rvdata2', 'deep');
  fs.symlinkSync('/etc/passwd', path.join(game, 'save/file9.rpgsave'));
  is('saves are found where each engine keeps them, without logs and links', [...listing(game).keys()].sort(),
    ['Save/SaveData01.sav', 'Save01.rvdata2', 'UserData/Save1.rvdata2', 'save/file1.rpgsave', 'save/file2.rpgsave']);
  const first = backup(game, store, 3, at(1));
  is('a copy is named after the time', path.basename(first), '20270102-030401');
  put('save/game-files/files/logs/today.txt', 'longer log');
  is('no second copy while nothing changed', [backup(game, store, 3, at(2)), list(store).length], ['', 1]);
  put('save/file1.rpgsave', 'ONE');
  const second = backup(game, store, 3, at(3));
  is('a changed save makes one', [text(first, 'save/file1.rpgsave'), text(second, 'save/file1.rpgsave')], ['one', 'ONE']);
  const inode = dir => fs.statSync(path.join(dir, 'save/file2.rpgsave')).ino;
  is('an unchanged one is shared between copies, never with the game', [inode(first) === inode(second), inode(first) === inode(game)], [true, false]);
  fs.rmSync(path.join(game, 'save/file2.rpgsave'));
  put('save/file3.rpgsave', 'three');
  restore(list(store)[1], game);
  is('a copy is put back, deleted saves too; later ones stay', ['1', '2', '3'].map(n => text(game, `save/file${n}.rpgsave`)), ['one', 'two', 'three']);
  is('and the copies are as they were', [text(first, 'save/file1.rpgsave'), text(second, 'save/file1.rpgsave')], ['one', 'ONE']);
  put('save/file1.rpgsave', 'over');
  is('also when the game writes its save again', text(first, 'save/file1.rpgsave'), 'one');
  for (let n = 4; n < 8; n++) { put('save/file1.rpgsave', 'run ' + n); backup(game, store, 3, at(n)); }
  is('only the newest are kept', list(store).map(c => c.time.slice(-2)), ['07', '06', '05']);
  put('save/file1.rpgsave', 'same second');
  is('two in one second keep both', path.basename(backup(game, store, Infinity, at(7))), '20270102-030407-2');
  is('the newest first', list(store).map(c => c.name.slice(-4)).slice(0, 2), ['07-2', '0407']);
  fs.rmSync(path.join(game, 'save'), { recursive: true });
  fs.mkdirSync(path.join(top, 'elsewhere'));
  fs.symlinkSync(path.join(top, 'elsewhere'), path.join(game, 'save'));
  let error = '';
  try { restore(list(store)[0], game); } catch (e) { error = e.message; }
  is('a link in the game folder is not written through', [/is a link/.test(error), fs.readdirSync(path.join(top, 'elsewhere'))], [true, []]);
} finally { fs.rmSync(top, { recursive: true, force: true }); }
process.exitCode = failed ? 1 : 0;
