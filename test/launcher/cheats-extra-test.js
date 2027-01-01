'use strict';
// The F8 menu's locks, party and enemy editing, battles, quick saves, pinned options, message log,
// and the highlight it keeps between openings.
const editor = require('../../lib/editor.js');
const { install } = require('../../lib/pmjs-cheats.js');

let failed = 0;
function is(desc, got, want) {
  got = JSON.stringify(got);
  want = JSON.stringify(want);
  if (got === want) { console.log('ok cheats: ' + desc); return; }
  failed++;
  console.log('FAIL cheats: ' + desc + ' (got ' + got + ', wanted ' + want + ')');
}

// Just enough of MV/MZ, with its classes, for the hooks to wrap.
class Game_Party {
  constructor() { this._gold = 100; this.items = new Map(); this.battle = false; }
  gold() { return this._gold; }
  gainGold(n) { this._gold = Math.max(0, this._gold + n); }
  numItems(item) { return this.items.get(item.id) || 0; }
  gainItem(item, n) { this.items.set(item.id, Math.max(0, this.numItems(item) + n)); }
  members() { return [hero]; }
  inBattle() { return this.battle; }
}
class Store {
  constructor() { this._data = []; }
  value(id) { return this._data[id] ?? 0; }
  setValue(id, v) { this._data[id] = v; }
}
class Game_Switches extends Store { value(id) { return !!this._data[id]; } }
class Game_Variables extends Store {}
class Game_SelfSwitches extends Store { constructor() { super(); this._data = {}; } value(key) { return !!this._data[key]; } }
class Game_BattlerBase {}
class Game_Battler extends Game_BattlerBase {}
class Game_Actor extends Game_Battler {
  constructor(id, name) {
    super();
    Object.assign(this, { id, _name: name, level: 1, hp: 50, mp: 10, tp: 0, mhp: 200, mmp: 50, _classId: 1, exp: 0,
      plus: [0, 0, 0, 0, 0, 0, 0, 0], skills: [], states: [] });
  }
  name() { return this._name; }
  actorId() { return this.id; }
  param(i) { return 10 + this.plus[i]; }
  addParam(i, d) { this.plus[i] += d; }
  changeLevel(n) { this.level = n; }
  setHp(n) { this.hp = n; }
  setMp(n) { this.mp = n; }
  setTp(n) { this.tp = n; }
  maxTp() { return 100; }
  currentExp() { return this.exp; }
  changeExp(n) { this.exp = n; }
  changeClass(id, keep) { this._classId = id; this.keptExp = keep; }
  isLearnedSkill(id) { return this.skills.includes(id); }
  learnSkill(id) { this.skills.push(id); }
  forgetSkill(id) { this.skills = this.skills.filter(x => x !== id); }
  isStateAffected(id) { return this.states.includes(id); }
  addState(id) { this.states.push(id); }
  removeState(id) { this.states = this.states.filter(x => x !== id); }
  refresh() {}
  recoverAll() { this.hp = this.mhp; }
  deathStateId() { return 1; }
}
class Enemy {
  constructor(name) { Object.assign(this, { _name: name, hp: 80, mhp: 80, mp: 5, mmp: 5, plus: [0, 0, 0, 0, 0, 0, 0, 0], dead: false }); }
  name() { return this._name; }
  param(i) { return 20 + this.plus[i]; }
  addParam(i, d) { this.plus[i] += d; }
  setHp(n) { this.hp = n; }
  setMp(n) { this.mp = n; }
  isAlive() { return !this.dead; }
  deathStateId() { return 1; }
  addNewState() { this.dead = true; }
  performCollapse() { this.collapsed = true; }
}
class Game_Player {
  constructor() { Object.assign(this, { x: 3, y: 4 }); }
  isThrough() { return false; }
  canEncounter() { return true; }
  realMoveSpeed() { return 4; }
  isDashing() { return false; }
  isTransferring() { return false; }
  performTransfer() {}
  reserveTransfer(...a) { this.reserved = a; }
  requestMapReload() { this.reload = true; }
  direction() { return 2; }
  makeEncounterCount() { this.encounter = true; }
}
class Window_Message { startMessage() { this.started = true; } }
class Bitmap {
  constructor(width, height) { Object.assign(this, { width, height, texts: [], rows: [] }); }
  clear() { this.texts = []; this.rows = []; }
  fillRect(x, y) { if (x === 4) this.at = y; }
  drawText(text, x, y, width, height, align) {
    this.texts.push(align === 'right' ? '> ' + text : text);
    if (align !== 'right') this.rows.push([y, text]);
  }
}
class Sprite { constructor(bitmap) { this.bitmap = bitmap; this.parent = null; } }
class Scene {
  constructor() { this.children = []; }
  addChild(c) { this.children.push(c); c.parent = this; }
  removeChild(c) { this.children = this.children.filter(x => x !== c); c.parent = null; }
}
class Scene_Map extends Scene {}
class Scene_Battle extends Scene {}

const hero = new Game_Actor(1, 'Hero');
const storage = new Map();
const config = { alwaysDash: false, bgmVolume: 100, saved: 0, applyData(data) { Object.assign(this, data); }, save() { this.saved++; } };
const w = {
  Game_Party, Game_Switches, Game_Variables, Game_SelfSwitches, Game_BattlerBase, Game_Battler, Game_Actor, Game_Player, Window_Message,
  Bitmap, Sprite, Scene_Map, Scene_Battle, Scene_Save: 'save', Scene_Load: 'load', Graphics: { width: 816, height: 2000 },
  ConfigManager: config,
  TextManager: { alwaysDash: 'Always Dash', currencyUnit: 'G' },
  localStorage: { getItem: k => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k) },
  DataManager: {
    isItem: o => o.kind === 'item', isWeapon: o => o.kind === 'weapon', isArmor: o => o.kind === 'armor',
    makeSaveContents: () => ({ gold: w.$gameParty.gold(), map: w.$gameMap.mapId() }),
    createGameObjects() { w.$gameParty = new Game_Party(); this.created = true; },
    extractSaveContents(c) { w.$gameParty._gold = c.gold; this.extracted = c; },
  },
  JsonEx: { stringify: JSON.stringify, parse: JSON.parse },
  SoundManager: { playLoad() {} },
  BattleManager: { setup(...a) { this.started = a; } },
  Input: { keyMapper: {}, isTriggered: k => pressed.has(k), isRepeated: k => pressed.has(k), isPressed: () => false },
  SceneManager: { _scene: new Scene_Map(), updateScene() {}, push(s) { this.pushed = s; }, goto(s) { this.went = s; } },
  document: { addEventListener: (type, f) => keys.push(f) },
  $gameParty: new Game_Party(),
  $gameActors: { actor: id => (id === 1 ? hero : null) },
  $gameSwitches: new Game_Switches(),
  $gameVariables: new Game_Variables(),
  $gameSelfSwitches: new Game_SelfSwitches(),
  $gameMap: { mapId: () => 2, displayName: () => 'Cave', requestRefresh() {} },
  $gameSystem: { onBeforeSave() { this.before = true; }, onAfterLoad() { this.after = true; } },
  $gamePlayer: new Game_Player(),
  $gameTroop: { members: () => troop },
  $gameMessage: { allText: () => 'Hi \\N[1], you have \\V[3] \\G.\n\\C[2]Bye\\C[0]', speakerName: () => 'Guard' },
  $dataActors: [null, { id: 1, name: 'Hero' }],
  $dataItems: [null, { id: 1, name: 'Potion', kind: 'item' }],
  $dataWeapons: [null, { id: 1, name: 'Sword', kind: 'weapon' }],
  $dataArmors: [null],
  $dataClasses: [null, { id: 1, name: 'Knight' }, { id: 2, name: 'Mage' }],
  $dataSkills: [null, { id: 1, name: 'Fire' }, { id: 2, name: 'Heal' }],
  $dataStates: [null, { id: 1, name: 'Dead' }, { id: 2, name: 'Poison' }],
  $dataTroops: [null, { id: 1, name: 'Slimes' }],
  $dataMapInfos: [null, { id: 1, name: 'Town' }, { id: 2, name: 'Cave' }],
  $dataSystem: { switches: ['', 'Door'], variables: ['', 'Coins', 'Name', 'Keys'], terms: { params: ['Max HP', 'Max MP', 'Attack', 'Defense'] } },
};
let troop = [];
let pressed = new Set();
const keys = [];
const potion = w.$dataItems[1];

const menu = install(w, editor);
const m = editor.model(w);

// Locks.
m.setLock('gold', null, true);
w.$gameParty.gainGold(-50);
is('a locked gold amount ignores the game\'s changes', w.$gameParty.gold(), 100);
m.setGold(300);
is('the menu still changes it, and the lock follows', [w.$gameParty.gold(), m.cheats().locks.gold], [300, 300]);
w.$gameParty._gold = 7;
w.SceneManager.updateScene();
is('a plugin writing it directly is put back next frame', w.$gameParty.gold(), 300);
m.setCount('items', 1, 5);
m.setLock('items', 1, true);
w.$gameParty.gainItem(potion, -1);
is('a locked item count stays', w.$gameParty.numItems(potion), 5);
m.setLock('switches', 1, true);
w.$gameSwitches.setValue(1, true);
m.setVariable(1, '4');
m.setLock('variables', 1, true);
w.$gameVariables.setValue(1, 9);
is('locked switches and variables keep their values', [w.$gameSwitches.value(1), w.$gameVariables.value(1)], [false, 4]);
is('locks are kept with the cheats, in the save', Object.keys(w.$gamePlayer._rpgmCheats.locks), ['gold', 'items', 'switches', 'variables']);
for (const [g, id] of [['gold', null], ['items', 1], ['switches', 1], ['variables', 1]]) m.setLock(g, id, false);
w.$gameParty.gainGold(-50);
is('unlocked, the game changes them again', [w.$gameParty.gold(), '_rpgmCheats' in w.$gamePlayer], [250, false]);

// Party editing.
m.setActor(1, 'exp', 1234);
m.setActor(1, 'tp', 40);
m.setActor(1, 'class', 2);
m.setSkill(1, 2, true);
m.setState(1, 2, true);
const info = m.actorInfo(1);
is('EXP, TP and class are set', [info.exp, info.tp, info.className, hero.keptExp], [1234, 40, 'Mage', true]);
is('skills and states are learned and added', [m.skills(1).filter(s => s.on).map(s => s.name), m.states(1).filter(s => s.on).map(s => s.name)], [['Heal'], ['Poison']]);
m.setSkill(1, 2, false);
m.setState(1, 2, false);
is('and forgotten and removed', [hero.skills, hero.states], [[], []]);

// Enemies and battles.
is('no enemies outside battle', m.enemies(), []);
troop = [new Enemy('Slime'), new Enemy('Bat')];
w.SceneManager._scene = new Scene_Battle();
w.BattleManager._phase = 'turn';
is('enemies in battle, by name', m.enemies().map(e => e.name), ['Slime', 'Bat']);
m.setEnemy(0, 2, 50);
m.setEnemy(1, 'hp', 0);
is('an enemy\'s stats are set; HP 0 defeats it', [troop[0].param(2), troop[1].dead, troop[1].collapsed], [50, true, true]);
m.defeat(0);
is('and one is defeated outright', m.enemies().length, 0);
is('a battle is not started from a battle', m.fight(1), false);
w.SceneManager._scene = new Scene_Map();
is('from the map it starts as the Battle Processing command does', [m.fight(1), w.BattleManager.started, w.SceneManager.pushed === Scene_Battle, w.$gamePlayer.encounter], [true, [1, true, true], true, true]);

// Quick saves.
w.$gameParty._gold = 777;
is('quick save works on the map', m.quickSave(2), true);
is('it saves as the game does, under its map\'s name', [w.$gameSystem.before, m.quickSlots()[1].map], [true, 'Cave']);
w.$gameParty._gold = 1;
w.SceneManager._scene = new Scene_Battle();
is('not in battle', [m.quickSave(1), m.quickLoad(2)], [false, false]);
w.SceneManager._scene = new Scene_Map();
is('quick load restores it and reloads the map', [m.quickLoad(2), w.$gameParty.gold(), w.DataManager.created, w.$gamePlayer.reload, w.$gameSystem.after, w.SceneManager.went === Scene_Map], [true, 777, true, true, true, true]);
is('an empty slot does not load', m.quickLoad(5), false);
for (const [what, set, unset] of [
  ['an event runs', () => { w.$gameMap.isEventRunning = () => true; }, () => { delete w.$gameMap.isEventRunning; }],
  ['a message shows', () => { w.$gameMessage.isBusy = () => true; }, () => { delete w.$gameMessage.isBusy; }],
  ['the player is changing maps', () => { w.$gamePlayer.isTransferring = () => true; }, () => { w.$gamePlayer.isTransferring = () => false; }],
  ['the scene is changing', () => { w.SceneManager.isSceneChanging = () => true; }, () => { delete w.SceneManager.isSceneChanging; }],
]) {
  set();
  is(`no quick save or load while ${what} (as quixjs found)`, [m.quickSave(3), m.quickLoad(2)], [false, false]);
  unset();
}
is('and both work again once the player has control', m.quickSave(3), true);

// Pinned game options.
m.setOption('alwaysDash', true);
m.setPin('alwaysDash', true);
config.applyData({ alwaysDash: false });
is('a pinned option comes back when the game loads its options', config.alwaysDash, true);
is('options are listed with the game\'s names', m.options().map(o => [o.label, o.pinned]), [['Always Dash', true], ['BGM volume', false]]);
m.setPin('alwaysDash', false);
config.applyData({ alwaysDash: false });
is('unpinned, the game\'s value stays', [config.alwaysDash, storage.has('rpgm-editor-pins')], [false, false]);

// The message log.
w.$gameVariables._data[3] = 12;
new Window_Message().startMessage();
is('messages are logged as shown, codes worked out', m.history(), [{ speaker: 'Guard', text: 'Hi Hero, you have 12 G. / Bye' }]);

// The menu: its new pages, L to lock, and the highlight kept between openings.
const sprite = () => w.SceneManager._scene.children[0];
const texts = () => (sprite() ? sprite().bitmap.texts : []);
const current = () => (sprite().bitmap.rows.find(([y]) => y === sprite().bitmap.at) || [])[1];
const frame = (...k) => { pressed = new Set(k); w.SceneManager.updateScene(); pressed = new Set(); };
const to = label => { for (let i = 0; i < 80 && current() !== label; i++) frame('down'); };
const f8 = () => { keys.forEach(f => f({ key: 'F8', keyCode: 119 })); frame(); };
const key = k => keys.forEach(f => f({ key: k }));
f8();
is('the menu has the new pages', ['Quick save >', 'Party >', 'Start a battle >', 'Game options >', 'Message history >'].every(t => texts().includes(t)), true);
is('the battle-only Enemies page is left out on the map', texts().includes('Enemies >'), false);
to('Gold');
key('l');
is('L locks the highlighted value', [m.locked('gold'), texts()[texts().indexOf('Gold') + 1]], [true, '> 777 (locked)']);
key('l');
to('Party >');
frame('ok');
frame('down');
frame('ok');
is('a party member\'s page', ['EXP', 'TP (max 100)', 'Class', 'Skills >', 'States >'].every(t => texts().includes(t)), true);
to('Class');
frame('right');
is('the class changes from the menu', hero._classId, 1);
f8();
is('F8 closes it', menu.open, false);
f8();
is('it opens again on the same page and row', [texts()[0].startsWith('Hero'), current()], [true, 'Class']);
frame('cancel');
frame('cancel');
is('Esc goes back to the main page, on the row it was left at', current(), 'Party >');
frame('cancel');
is('Esc on the main page closes the menu', menu.open, false);
f8();
is('which opens on that row again', current(), 'Party >');
is('the place is kept in local storage too, for the next start', JSON.parse(storage.get('rpgm-editor-menu')).map(p => p.label), ['Party >']);

// Recent changes: what the game changed, with the value from before.
f8();
w.DataManager.createGameObjects();
w.$gameVariables.setValue(1, 9);
for (let n = 1; n <= 40; n++) w.$gameVariables.setValue(3, n);
w.$gameVariables.setValue(1, 9);
w.$gameSwitches.setValue(1, false);
w.$gameSwitches.setValue(1, true);
w.$gameSelfSwitches.setValue([2, 7, 'A'], true);
m.setVariable(2, '5');
is('the game\'s changes are kept, newest first, one that never rests last', m.changes().map(c => [c.kind, c.from, c.value, c.times]),
  [['self', false, true, 1], ['switches', false, true, 1], ['variables', 4, 9, 1], ['variables', 39, 40, 40]]);
f8();
to('Recent changes >');
frame('ok');
is('and listed by name', texts().filter(t => /^(Map|Switch|Variable) /.test(t)),
  ['Map 2 event 7: self switch A', 'Switch 1 Door', 'Variable 1 Coins (was 4)', 'Variable 3 Keys (was 39, 40 times)']);
to('Variable 1 Coins (was 4)');
frame('left');
is('where they can be changed back', w.$gameVariables.value(1), 8);
w.DataManager.createGameObjects();
is('loading a save starts the list again', m.changes(), []);
w.$gameSwitches.setValue(1, false);
w.$gameVariables.setValue(3, 12);
w.$gameParty._gold = 777;
frame('cancel');

// Typing a value into a number row.
const typeIn = (...ks) => ks.forEach(k => key(k));
const shown = label => texts()[texts().indexOf(label) + 1];
to('Gold');
is('a number row says Enter types a value', texts().includes('Enter: type a value, L: lock this'), true);
frame('ok');
typeIn('1', '2', '3', '4', '5');
is('the typed digits show on the row', shown('Gold'), '> 12345_');
frame('right');
is('arrows do nothing while typing', w.$gameParty.gold(), 777);
typeIn('Backspace', 'Enter');
is('Enter sets the typed value, Backspace included', w.$gameParty.gold(), 1234);
frame('ok');
is('the Enter that set it does not start typing again', shown('Gold'), '> 1234');
frame('ok');
typeIn('-', '5', 'Enter');
is('the row keeps its range: gold is not below 0', w.$gameParty.gold(), 0);
frame();
frame('ok');
typeIn('9', 'Escape');
frame();
is('Esc leaves the value as it was', w.$gameParty.gold(), 0);
frame('ok');
typeIn('-', 'Enter');
frame();
is('a lone minus is not a number, and changes nothing', w.$gameParty.gold(), 0);
to('Game options >');
frame('ok');
to('BGM volume');
frame('ok');
typeIn('4', '5', '0', 'Enter');
is('a typed volume is held to 100', config.bgmVolume, 100);
frame();
frame('cancel');
to('Switches >');
frame('ok');
frame('down');
frame('ok');
is('Enter on a switch still toggles it', w.$gameSwitches.value(1), true);
f8();

process.exit(failed ? 1 : 0);
