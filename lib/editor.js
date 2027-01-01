'use strict';

const KINDS = { items: '$dataItems', weapons: '$dataWeapons', armors: '$dataArmors' };

function value(text) {
  try { return JSON.parse(text); } catch { return text; }
}

const LOG_SIZE = 300;
const QUICK_SLOTS = 5;
// A value changed more often than this (a clock, a position) is listed after the others.
const BUSY = 30;
const OPTIONS = [['alwaysDash', 'Always dash'], ['commandRemember', 'Command remember'], ['touchUI', 'Touch UI'],
  ['bgmVolume', 'BGM volume'], ['bgsVolume', 'BGS volume'], ['meVolume', 'ME volume'], ['seVolume', 'SE volume']];

// The menu's own changes pass locked values.
const unlocked = { on: false };
function unlock(run) {
  const was = unlocked.on;
  unlocked.on = true;
  try { return run(); } finally { unlocked.on = was; }
}

function stored(w, key, none) {
  try { const v = JSON.parse(w.localStorage.getItem(key)); return v === null || v === undefined ? none : v; } catch { return none; }
}
function store(w, key, v) {
  try { if (v === undefined) w.localStorage.removeItem(key); else w.localStorage.setItem(key, JSON.stringify(v)); } catch {}
}

function applyPins(w) {
  const pins = stored(w, 'rpgm-editor-pins', {});
  if (!w.ConfigManager) return;
  for (const [key, v] of Object.entries(pins)) if (key in w.ConfigManager) w.ConfigManager[key] = v;
}

// Message text as shown: names, variables and the currency filled in, other codes left out.
function clean(w, text) {
  const actor = n => { const a = w.$gameActors && w.$gameActors.actor(n); return a ? a.name() : ''; };
  const member = n => { const a = w.$gameParty && w.$gameParty.members()[n - 1]; return a ? a.name() : ''; };
  let t = String(text || '').replace(/\\/g, '\x1b');
  for (let k = 0; k < 3; k++) t = t.replace(/\x1bV\[(\d+)\]/gi, (_, n) => (w.$gameVariables ? w.$gameVariables.value(+n) : ''));
  t = t.replace(/\x1bN\[(\d+)\]/gi, (_, n) => actor(+n)).replace(/\x1bP\[(\d+)\]/gi, (_, n) => member(+n))
    .replace(/\x1bG/gi, () => (w.TextManager && w.TextManager.currencyUnit) || '')
    .replace(/\x1b[A-Za-z]+(\[[^\]]*\]|<[^>]*>)?|\x1b./g, '');
  return t.replace(/\s*\n\s*/g, ' / ').trim();
}

// English for names, where the player had them translated (lib/translate.js): for the menu only.
const english = (w, name) => (w.rpgmCheatsNames && w.rpgmCheatsNames.get(String(name).trim())) || name;
const foreign = name => /(?![A-Za-z])\p{L}/u.test(name);

function hooks(w) {
  if (w.rpgmCheats) return w.rpgmCheats;
  // Kept on the player, so the cheats are saved with the game.
  const saved = () => (w.$gamePlayer && w.$gamePlayer._rpgmCheats) || {};
  const c = {};
  for (const [key, none] of [['god', []], ['noclip', false], ['noEncounters', false], ['move', 0], ['speed', 1], ['locks', {}]]) {
    Object.defineProperty(c, key, {
      enumerable: true,
      get: () => saved()[key] ?? none,
      set: v => {
        const p = w.$gamePlayer;
        if (!p) return;
        const s = { ...saved(), [key]: v };
        if (v === none || (typeof v === 'object' && !Object.keys(v).length)) delete s[key];
        if (Object.keys(s).length) p._rpgmCheats = s; else delete p._rpgmCheats;
      },
    });
  }
  w.rpgmCheats = c;
  const wrap = (proto, name, make) => {
    if (proto && typeof proto[name] === 'function') proto[name] = make(proto[name]);
  };
  const god = b => w.Game_Actor && b instanceof w.Game_Actor && c.god.includes(b.actorId());
  const base = w.Game_BattlerBase && w.Game_BattlerBase.prototype;
  wrap(base, 'setHp', f => function (n) { f.call(this, god(this) ? Math.max(n, this.mhp) : n); });
  wrap(base, 'setMp', f => function (n) { f.call(this, god(this) ? Math.max(n, this.mmp) : n); });
  // In Karryn's Prison TP is pleasure (up to orgasmPoint): god mode must not fill it.
  wrap(base, 'setTp', f => function (n) {
    f.call(this, god(this) && typeof this.orgasmPoint !== 'function' ? Math.max(n, this.maxTp()) : n);
  });
  wrap(base, 'paySkillCost', f => function (skill) { if (!god(this)) f.call(this, skill); });
  wrap(w.Game_Battler && w.Game_Battler.prototype, 'addState', f => function (id) {
    if (!(god(this) && id === this.deathStateId())) f.call(this, id);
  });
  const player = w.Game_Player && w.Game_Player.prototype;
  wrap(player, 'isThrough', f => function () { return c.noclip || f.call(this); });
  wrap(player, 'canEncounter', f => function () { return !c.noEncounters && f.call(this); });
  wrap(player, 'realMoveSpeed', f => function () {
    return c.move ? c.move + (this.isDashing() ? 1 : 0) : f.call(this);
  });
  // Locks: a locked value ignores the game's changes; the menu's own go through (unlocked).
  // A plugin writing the value directly is put back once a frame.
  const lockKind = item => (!w.DataManager || !item ? null : w.DataManager.isItem(item) ? 'items' :
    w.DataManager.isWeapon(item) ? 'weapons' : w.DataManager.isArmor(item) ? 'armors' : null);
  const lockOf = (group, id) => {
    const g = c.locks[group];
    return g && typeof g === 'object' && Object.prototype.hasOwnProperty.call(g, id) ? g[id] : undefined;
  };
  const partyProto = w.Game_Party && w.Game_Party.prototype;
  wrap(partyProto, 'gainGold', f => function (n) { if (unlocked.on || !('gold' in c.locks)) f.call(this, n); });
  wrap(partyProto, 'gainItem', f => function (item, n, equip) {
    const kind = lockKind(item);
    if (unlocked.on || !kind || lockOf(kind, item.id) === undefined) f.call(this, item, n, equip);
  });
  // The changes the game makes, for the Recent changes page: one entry a value, newest last.
  const changes = (w.rpgmCheatsChanges = new Map());
  const noted = (kind, store, id, set) => {
    if (unlocked.on) { set(); return; }
    const from = store.value(id);
    set();
    const now = store.value(id);
    if (now === from) return;
    const key = `${kind}:${id}`, last = changes.get(key);
    changes.delete(key);
    changes.set(key, { kind, id, from, times: last ? last.times + 1 : 1 });
  };
  wrap(w.Game_Switches && w.Game_Switches.prototype, 'setValue', f => function (id, v) {
    if (unlocked.on || lockOf('switches', id) === undefined) noted('switches', this, id, () => f.call(this, id, v));
  });
  wrap(w.Game_Variables && w.Game_Variables.prototype, 'setValue', f => function (id, v) {
    if (unlocked.on || lockOf('variables', id) === undefined) noted('variables', this, id, () => f.call(this, id, v));
  });
  wrap(w.Game_SelfSwitches && w.Game_SelfSwitches.prototype, 'setValue', f => function (key, v) {
    noted('self', this, key, () => f.call(this, key, v));
  });
  // A new game or a loaded save: what changed before it is another game's.
  wrap(w.DataManager, 'createGameObjects', f => function () { changes.clear(); return f.apply(this, arguments); });
  const enforce = () => {
    const l = c.locks, party = w.$gameParty;
    if (!party || !Object.keys(l).length) return;
    unlock(() => {
      if ('gold' in l && party.gold() !== l.gold) party.gainGold(l.gold - party.gold());
      for (const kind of ['items', 'weapons', 'armors']) {
        for (const [id, n] of Object.entries(l[kind] || {})) {
          const item = (w[KINDS[kind]] || [])[id];
          if (item && party.numItems(item) !== n) party.gainItem(item, n - party.numItems(item), false);
        }
      }
      for (const [id, v] of Object.entries(l.switches || {})) if (w.$gameSwitches.value(+id) !== v) w.$gameSwitches.setValue(+id, v);
      for (const [id, v] of Object.entries(l.variables || {})) {
        const now = w.$gameVariables.value(+id);
        if (now !== v && JSON.stringify(now) !== JSON.stringify(v)) w.$gameVariables.setValue(+id, v);
      }
    });
  };
  // Pinned game options come back each time the game loads its options.
  wrap(w.ConfigManager, 'applyData', f => function () { f.apply(this, arguments); applyPins(w); });
  applyPins(w);
  // The message log: each message as it starts, with its speaker (MZ) and its codes worked out.
  wrap(w.Window_Message && w.Window_Message.prototype, 'startMessage', f => function () {
    try {
      const msg = w.$gameMessage, text = clean(w, msg.allText());
      if (text) {
        const log = (w.rpgmCheatsLog = w.rpgmCheatsLog || []);
        log.push({ speaker: typeof msg.speakerName === 'function' ? clean(w, msg.speakerName()) : '', text });
        if (log.length > LOG_SIZE) log.splice(0, log.length - LOG_SIZE);
      }
    } catch { /* The log never stops a message. */ }
    return f.apply(this, arguments);
  });
  let carry = 0;
  wrap(w.SceneManager, 'updateScene', f => function () {
    enforce();
    if (c.speed === 1) { f.call(this); return; }
    carry += c.speed;
    const steps = Math.floor(carry);
    carry -= steps;
    for (let k = 0; k < steps; k++) {
      if (k) { this.updateInputData(); this.changeScene(); }
      f.call(this);
    }
  });
  return c;
}

function model(w) {
  const party = () => w.$gameParty;
  const scene = () => w.SceneManager && w.SceneManager._scene;
  const inBattle = () => !!(w.Scene_Battle && scene() instanceof w.Scene_Battle && w.BattleManager._phase !== 'battleEnd');
  const here = () => ({ mapId: w.$gameMap.mapId(), x: w.$gamePlayer.x, y: w.$gamePlayer.y });
  // Quick saves only while the player has control: no event, message, map or scene change under way.
  // (quixjs's savestates found that loading one made on the way back from a battle hung the game.)
  const fn = (o, m) => !!o && typeof o[m] === 'function';
  const quickOk = () => scene() instanceof w.Scene_Map && !inBattle() &&
    !(fn(w.SceneManager, 'isSceneChanging') && w.SceneManager.isSceneChanging()) &&
    !(fn(w.$gameMessage, 'isBusy') && w.$gameMessage.isBusy()) &&
    !(fn(w.$gamePlayer, 'isTransferring') && w.$gamePlayer.isTransferring()) &&
    !(fn(w.$gameMap, 'isEventRunning') && w.$gameMap.isEventRunning());
  let kept = [];
  const spots = {
    get: () => { try { return JSON.parse(w.localStorage.getItem('rpgm-editor-spots')) || kept; } catch { return kept; } },
    set: list => { kept = list; try { w.localStorage.setItem('rpgm-editor-spots', JSON.stringify(list)); } catch {} },
  };
  const tr = name => english(w, name);
  const named = list => (list || []).filter(x => x && x.name).map(x => ({ id: x.id, name: tr(x.name) }));
  // An enemy's name, and the letter that tells it from others of its kind.
  const enemyName = e => {
    const name = e.name(), own = fn(e, 'originalName') ? e.originalName() : name;
    return own && name.startsWith(own) ? tr(own) + name.slice(own.length) : tr(name);
  };
  const actor = id => w.$gameActors.actor(id);
  const listed = (names, values) => (names || []).map((name, id) => ({ id, name: tr(name), value: values.value(id) })).slice(1);
  // A locked value follows the menu's change.
  const relock = (group, id, v) => {
    const l = hooks(w).locks;
    if (group === 'gold') { if ('gold' in l) hooks(w).locks = { ...l, gold: v }; return; }
    if (l[group] && Object.prototype.hasOwnProperty.call(l[group], id)) hooks(w).locks = { ...l, [group]: { ...l[group], [id]: v } };
  };
  return {
    ready: () => !!(w.$gameParty && w.$gameActors && w.$gameSwitches && w.$gameVariables && w.$dataSystem),
    gold: () => party().gold(),
    setGold: n => { unlock(() => party().gainGold(n - party().gold())); relock('gold', null, party().gold()); },
    catalog: kind => named(w[KINDS[kind]]),
    count: (kind, id) => party().numItems(w[KINDS[kind]][id]),
    owned: kind => named(w[KINDS[kind]])
      .map(e => ({ ...e, count: party().numItems(w[KINDS[kind]][e.id]) }))
      .filter(e => e.count > 0),
    setCount: (kind, id, n) => {
      const item = w[KINDS[kind]][id];
      unlock(() => party().gainItem(item, n - party().numItems(item), false));
      relock(kind, id, party().numItems(item));
    },
    paramNames: () => (w.$dataSystem.terms.params || []).slice(0, 8).map(tr),
    roster: () => {
      const members = party().members();
      return named(w.$dataActors).map(e => {
        const a = actor(e.id);
        return { id: e.id, name: tr(a.name()) || e.name, inParty: members.includes(a) };
      }).sort((x, y) => y.inParty - x.inParty);
    },
    party: () => party().members().map(a => ({ id: a.actorId(), name: tr(a.name()) })),
    actorInfo: id => {
      const a = actor(id), cls = (w.$dataClasses || [])[a._classId];
      return { level: a.level, hp: a.hp, mp: a.mp, params: [0, 1, 2, 3, 4, 5, 6, 7].map(i => a.param(i)),
        mhp: a.mhp, mmp: a.mmp, tp: a.tp, maxTp: typeof a.maxTp === 'function' ? a.maxTp() : 100,
        exp: typeof a.currentExp === 'function' ? a.currentExp() : 0, classId: a._classId, className: cls ? tr(cls.name) : '' };
    },
    setActor: (id, key, n) => {
      const a = actor(id);
      if (key === 'level') a.changeLevel(n, false);
      else if (key === 'hp') a.setHp(n);
      else if (key === 'mp') a.setMp(n);
      else if (key === 'tp') a.setTp(n);
      else if (key === 'exp') a.changeExp(Math.max(0, n), false);
      else if (key === 'class') a.changeClass(n, true);
      else a.addParam(key, n - a.param(key));
    },
    classes: () => named(w.$dataClasses),
    skills: id => named(w.$dataSkills).map(e => ({ ...e, on: actor(id).isLearnedSkill(e.id) })),
    setSkill: (id, skillId, on) => (on ? actor(id).learnSkill(skillId) : actor(id).forgetSkill(skillId)),
    states: id => named(w.$dataStates).map(e => ({ ...e, on: actor(id).isStateAffected(e.id) })),
    setState: (id, stateId, on) => {
      const a = actor(id);
      if (on) a.addState(stateId); else a.removeState(stateId);
      a.refresh();
    },
    // Locks: a value the game cannot change. group is gold, items, weapons, armors, switches or variables.
    locked: (group, id) => (group === 'gold' ? 'gold' in hooks(w).locks :
      Object.prototype.hasOwnProperty.call(hooks(w).locks[group] || {}, id)),
    setLock: (group, id, on) => {
      const l = { ...hooks(w).locks };
      if (group === 'gold') { if (on) l.gold = party().gold(); else delete l.gold; }
      else {
        const g = { ...l[group] };
        if (on) g[id] = group === 'switches' ? w.$gameSwitches.value(id) : group === 'variables' ? w.$gameVariables.value(id) :
          party().numItems(w[KINDS[group]][id]);
        else delete g[id];
        if (Object.keys(g).length) l[group] = g; else delete l[group];
      }
      hooks(w).locks = l;
    },
    // Enemies in the current battle, by their index in the troop.
    enemies: () => (inBattle() ? w.$gameTroop.members().map((e, index) => ({ index, e })).filter(x => x.e.isAlive())
      .map(({ index, e }) => ({ index, name: enemyName(e), hp: e.hp, mhp: e.mhp, mp: e.mp, mmp: e.mmp,
        params: [0, 1, 2, 3, 4, 5, 6, 7].map(i => e.param(i)) })) : []),
    setEnemy: (index, key, n) => {
      const e = w.$gameTroop.members()[index];
      if (!e) return;
      if (key === 'hp') e.setHp(n);
      else if (key === 'mp') e.setMp(n);
      else e.addParam(key, n - e.param(key));
      if (key === 'hp' && e.hp <= 0) { e.addNewState(e.deathStateId()); e.performCollapse(); }
    },
    defeat: index => {
      const e = w.$gameTroop.members()[index];
      if (e && e.isAlive()) { e.addNewState(e.deathStateId()); e.performCollapse(); }
    },
    troops: () => named(w.$dataTroops),
    // As the Battle Processing command starts one, escape and defeat allowed.
    fight: troopId => {
      if (!(scene() instanceof w.Scene_Map) || party().inBattle() || !(w.$dataTroops || [])[troopId]) return false;
      w.BattleManager.setup(troopId, true, true);
      w.$gamePlayer.makeEncounterCount();
      w.SceneManager.push(w.Scene_Battle);
      return true;
    },
    // Quick saves: the game's own save contents, kept in the game's local storage, apart from its slots.
    quickSlots: () => {
      const meta = stored(w, 'rpgm-editor-quick', {});
      return Array.from({ length: QUICK_SLOTS }, (_, i) => ({ slot: i + 1, ...(meta[i + 1] || {}) }));
    },
    quickSave: slot => {
      if (!quickOk()) return false;
      w.$gameSystem.onBeforeSave();
      const json = w.JsonEx.stringify(w.DataManager.makeSaveContents());
      w.localStorage.setItem('rpgm-editor-quick-' + slot, w.LZString ? 'lz:' + w.LZString.compressToBase64(json) : json);
      const info = (w.$dataMapInfos || [])[w.$gameMap.mapId()];
      store(w, 'rpgm-editor-quick', { ...stored(w, 'rpgm-editor-quick', {}),
        [slot]: { time: Date.now(), map: (w.$gameMap.displayName && w.$gameMap.displayName()) || (info ? info.name : '') } });
      return true;
    },
    // As loading a save does: new game objects, the saved contents, then the map reloaded.
    quickLoad: slot => {
      let text;
      try { text = w.localStorage.getItem('rpgm-editor-quick-' + slot); } catch { text = null; }
      if (!text || !quickOk()) return false;
      const json = text.startsWith('lz:') ? w.LZString.decompressFromBase64(text.slice(3)) : text;
      const contents = w.JsonEx.parse(json);
      w.DataManager.createGameObjects();
      w.DataManager.extractSaveContents(contents);
      if (typeof w.DataManager.correctDataErrors === 'function') w.DataManager.correctDataErrors();
      if (w.SoundManager && w.SoundManager.playLoad) w.SoundManager.playLoad();
      w.$gamePlayer.reserveTransfer(w.$gameMap.mapId(), w.$gamePlayer.x, w.$gamePlayer.y, w.$gamePlayer.direction(), 0);
      w.$gamePlayer.requestMapReload();
      w.$gameSystem.onAfterLoad();
      w.SceneManager.goto(w.Scene_Map);
      return true;
    },
    // Game options, pinned ones put back each time the game starts.
    options: () => {
      const pins = stored(w, 'rpgm-editor-pins', {}), C = w.ConfigManager;
      return OPTIONS.filter(([key]) => C && key in C).map(([key, label]) => ({ key,
        label: tr((w.TextManager && typeof w.TextManager[key] === 'string' && w.TextManager[key]) || label),
        value: C[key], volume: typeof C[key] === 'number', pinned: key in pins }));
    },
    setOption: (key, v) => {
      w.ConfigManager[key] = v;
      const pins = stored(w, 'rpgm-editor-pins', {});
      if (key in pins) store(w, 'rpgm-editor-pins', { ...pins, [key]: v });
      w.ConfigManager.save();
    },
    setPin: (key, on) => {
      const pins = { ...stored(w, 'rpgm-editor-pins', {}) };
      if (on) pins[key] = w.ConfigManager[key]; else delete pins[key];
      store(w, 'rpgm-editor-pins', Object.keys(pins).length ? pins : undefined);
    },
    history: () => (w.rpgmCheatsLog || []).slice().reverse(),
    changes: () => {
      const all = [...(w.rpgmCheatsChanges || new Map()).values()].reverse();
      return [...all.filter(c => c.times <= BUSY), ...all.filter(c => c.times > BUSY)].map(c => ({ ...c,
        name: c.kind === 'self' ? '' : tr((w.$dataSystem[c.kind] || [])[c.id] || ''),
        value: (c.kind === 'self' ? w.$gameSelfSwitches : c.kind === 'switches' ? w.$gameSwitches : w.$gameVariables).value(c.id) }));
    },
    setSelfSwitch: (key, on) => unlock(() => w.$gameSelfSwitches.setValue(key, !!on)),
    switches: () => listed(w.$dataSystem.switches, w.$gameSwitches),
    setSwitch: (id, on) => { unlock(() => w.$gameSwitches.setValue(id, !!on)); relock('switches', id, !!on); },
    variables: () => listed(w.$dataSystem.variables, w.$gameVariables),
    setVariable: (id, text) => {
      unlock(() => w.$gameVariables.setValue(id, value(text)));
      relock('variables', id, w.$gameVariables.value(id));
    },
    cheats: () => hooks(w),
    setGod: (id, on) => {
      const c = hooks(w);
      c.god = on ? [...new Set([...c.god, id])] : c.god.filter(x => x !== id);
      if (on) actor(id).recoverAll();
    },
    setCheat: (key, v) => { hooks(w)[key] = v; },
    heal: () => party().members().forEach(a => a.recoverAll()),
    win: () => {
      if (!inBattle()) return false;
      w.$gameTroop.members().forEach(e => { e.addNewState(e.deathStateId()); e.performCollapse(); });
      w.BattleManager.processVictory();
      return true;
    },
    escape: () => {
      if (!inBattle()) return false;
      party().performEscape();
      w.SoundManager.playEscape();
      w.BattleManager._escaped = true;
      w.BattleManager.processAbort();
      return true;
    },
    open: kind => {
      if (kind === 'save' && !(scene() instanceof w.Scene_Map)) return false;
      w.SceneManager.push(kind === 'save' ? w.Scene_Save : w.Scene_Load);
      return true;
    },
    maps: () => named(w.$dataMapInfos),
    // The names the menu lists, as the game's files have them (not one the player typed); and whether some are neither in English
    // letters nor translated.
    names: () => {
      const s = w.$dataSystem, lists = ['Actors', 'Classes', 'Items', 'Weapons', 'Armors', 'Skills', 'States', 'Enemies', 'Troops', 'MapInfos'];
      const all = [...lists.flatMap(l => (w['$data' + l] || []).map(x => x && x.name)), ...(s.switches || []), ...(s.variables || []),
        ...((s.terms && s.terms.params) || []), ...OPTIONS.map(([key]) => w.TextManager && w.TextManager[key])];
      return [...new Set(all.filter(x => typeof x === 'string').map(x => x.trim()).filter(Boolean))];
    },
    untranslated() { return this.names().some(name => foreign(name) && !(w.rpgmCheatsNames && w.rpgmCheatsNames.has(name))); },
    here,
    teleport: (mapId, x, y) => {
      if (!(w.$dataMapInfos || [])[mapId]) return false;
      w.$gamePlayer.reserveTransfer(mapId, x, y, w.$gamePlayer.direction(), 0);
      return true;
    },
    spots: () => spots.get(),
    remember: name => spots.set([...spots.get(), { name, ...here() }]),
    forget: k => spots.set(spots.get().filter((_, i) => i !== k)),
  };
}

module.exports = { model, value, hooks, clean, stored, store, english };
