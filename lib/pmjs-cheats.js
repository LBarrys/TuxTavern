'use strict';
// F8 cheat menu for PMJS, which has no HTML: drawn on the game screen with the game's own
// Bitmap and Sprite, using lib/editor.js's model. TuxTavern bundles both into a PMJS adapter.

const SPEEDS = [0.5, 1, 2, 3, 4];
const ROW = 26;
const KINDS = { Items: 'items', Weapons: 'weapons', Armor: 'armors' };
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const DESIRES = ['Cock', 'Mouth', 'Boobs', 'Pussy', 'Butt'];
const KARRYN_PAGES = ['Karryn', 'Stats', 'Sex levels', 'Prison', 'Side jobs', 'Liquids', 'Titles', 'Passives', 'Edicts', 'Battle'];
const SEX_LEVELS = [['Kissing', 'kissLvl'], ['Petting', 'pettingLvl'], ['Handjob', 'handjobLvl'], ['Blowjob', 'blowjobLvl'],
  ['Tittyfuck', 'tittyFuckLvl'], ['Footjob', 'footjobLvl'], ['Rimjob', 'rimjobLvl'], ['Pussy sex', 'pussySexLvl'],
  ['Anal sex', 'analSexLvl'], ['Masturbation', 'masturbateLvl'], ['Sadism', 'sadismLvl'], ['Masochism', 'masochismLvl']];
// What each sex act needs of Karryn's desires (as RJCheatMenu's requirement override lists them).
const DESIRE_REQUIREMENTS = ['suckFingersMouth', 'kissingMouth', 'blowjobMouth', 'rimjobMouth', 'boobsPettingBoobs',
  'nipplesPettingBoobs', 'tittyFuckBoobs', 'clitPettingPussy', 'clitToyPussy', 'cunnilingusPussy', 'pussyPettingPussy',
  'pussyToyPussy', 'pussySexPussy', 'buttPettingButt', 'spankingButt', 'analPettingButt', 'analToyButt', 'analSexButt',
  'bodyBukkakeCock', 'handjobCock', 'cockPettingCock', 'blowjobCock', 'tittyFuckCock', 'footjobCock', 'pussySexCock',
  'analSexCock', 'faceBukkakeCock', 'mouthSwallowCock', 'pussyCreampieCock', 'analCreampieCock'].map(r => r + 'DesireRequirement');
const RIOT_LEVELS = ['One', 'Two', 'Three', 'Four', 'Five'];
const SIDE_JOBS = ['waitress', 'receptionist', 'stripper', 'trainer'];
const LIQUIDS = ['PussyJuice', 'Swallow', 'CreampiePussy', 'CreampieAnal', 'BukkakeFace', 'BukkakeBoobs',
  'BukkakeLeftBoob', 'BukkakeRightBoob', 'BukkakeButt', 'BukkakeButtTopRight', 'BukkakeButtTopLeft',
  'BukkakeButtBottomRight', 'BukkakeButtBottomLeft', 'BukkakeButtRight', 'BukkakeButtLeft', 'BukkakeLeftArm',
  'BukkakeRightArm', 'BukkakeLeftLeg', 'BukkakeRightLeg', 'DroolMouth', 'DroolFingers', 'DroolNipples', 'OnFloor'];
// Title armors besides the game's TITLE_LIST range.
const TITLE_EXTRA = [2, 3, 6, 7, 8, 9, 10, 11];
// The character creator's passives share two names; each is for a body area (CHARA_CREATE_*_ID).
const CREATOR_PASSIVES = {
  TWO: { BOOBS: 'boobs', NIPPLES: 'nipples', CLIT: 'clit', PUSSY: 'pussy', BUTT: 'butt', ANAL: 'anal', MOUTH: 'mouth', BODY: 'body' },
  THREE: { MOUTH: 'mouth', BOOBS: 'boobs', PUSSY: 'pussy', BUTT: 'butt', ONANI: 'masturbation', SADO: 'sadism', MAZO: 'masochism', SLUT: 'slut' },
};

// A game constant, from window or, for a top-level const, from the global scope.
function constant(w, name) {
  if (w[name] !== undefined) return w[name];
  try { return typeof w.eval === 'function' ? w.eval(`typeof ${name} === 'undefined' ? undefined : ${name}`) : undefined; } catch (_) { return undefined; }
}

// Karryn's Prison: its own stats, through the methods its scripts have (as CCMod's typings of the
// game and RJCheatMenu use them), only once a game is loaded: on the title screen Karryn exists but
// her stats throw. A row that cannot be read, or whose method is missing, is left out.
function karryn(w) {
  const id = constant(w, 'ACTOR_KARRYN_ID');
  try {
    if (typeof id !== 'number' || !w.$gameActors || !w.$gameMap || !(w.$gameMap.mapId() > 0)) return null;
    const a = w.$gameActors.actor(id);
    return a && Array.isArray(a._paramLvl) ? a : null;
  } catch (_) { return null; }
}

// Karryn's Prison cheats that last (sex level bonuses and the rule toggles), kept with the others on
// the player so they are saved with the game.
function kept(w) {
  const c = w.$gamePlayer && w.$gamePlayer._rpgmCheats;
  return (c && c.karryn) || {};
}
function keep(w, key, v) {
  const p = w.$gamePlayer;
  if (!p) return;
  const k = { ...kept(w), [key]: v };
  if (!v || (typeof v === 'object' && !Object.values(v).some(Boolean))) delete k[key];
  const c = { ...p._rpgmCheats };
  if (Object.keys(k).length) c.karryn = k; else delete c.karryn;
  if (Object.keys(c).length) p._rpgmCheats = c; else delete p._rpgmCheats;
}

// Only in Karryn's Prison (its plugins have loaded by now), and only for Karryn herself.
function karrynHooks(w) {
  const actor = w.Game_Actor && w.Game_Actor.prototype, base = w.Game_BattlerBase && w.Game_BattlerBase.prototype;
  const id = constant(w, 'ACTOR_KARRYN_ID');
  if (!actor || typeof id !== 'number') return;
  const her = b => b instanceof w.Game_Actor && b.actorId() === id;
  const on = (b, key) => her(b) && kept(w)[key];
  const wrap = (proto, name, make) => {
    if (proto && typeof proto[name] === 'function') proto[name] = make(proto[name]);
  };
  for (const [, m] of SEX_LEVELS) {
    wrap(actor, m, f => function () {
      const v = f.apply(this, arguments), bonus = on(this, 'sexLevels') && kept(w).sexLevels[m];
      return bonus ? Math.max(0, v + bonus) : v;
    });
  }
  for (const m of DESIRE_REQUIREMENTS) wrap(actor, m, f => function () { return on(this, 'noDesireRequirements') ? 0 : f.apply(this, arguments); });
  // refreshNightModeSettings strips her a stage at a time and calls itself until her clothes are
  // ruined, then ends night mode for the day: with clothes that never tear it recursed until the
  // stack ran out (after a waitress battle). Kept whole, night mode ends for the day at once.
  let night = 0;
  wrap(actor, 'refreshNightModeSettings', f => function () {
    night++;
    try { return f.apply(this, arguments); } finally { night--; }
  });
  wrap(actor, 'damageClothing', f => function (damage, selfDamage) {
    if (!on(this, 'noClothingDamage')) return f.call(this, damage, selfDamage);
    if (night) this._todayTriggeredNightMode = false;
    return f.call(this, 0, selfDamage);
  });
  wrap(base, 'setCooldown', f => function (skillId, turns) { f.call(this, skillId, on(this, 'noCooldowns') ? 0 : turns); });
  // No orgasm: her pleasure stops just short of her orgasm point, so the game's reachedOrgasmPoint
  // checks never see one; the check itself is skipped too, for when her orgasm point drops below it.
  wrap(base, 'setTp', f => function (n) {
    f.call(this, on(this, 'noOrgasm') && typeof this.orgasmPoint === 'function' ? Math.min(n, this.orgasmPoint() - 1) : n);
  });
  wrap(actor, 'checkForOrgasm', f => function () { return on(this, 'noOrgasm') ? undefined : f.apply(this, arguments); });
  // God mode keeps her willpower full too, as it keeps stamina and energy.
  wrap(base, 'setWill', f => function (will) {
    const god = her(this) && w.rpgmCheats && w.rpgmCheats.god.includes(this.actorId());
    f.call(this, god && typeof this.maxwill === 'number' ? Math.max(will, this.maxwill) : will);
  });
}

function karrynRows(w, name, { number, toggle, say }) {
  const a = karryn(w), party = w.$gameParty;
  if (!a) return [];
  const fn = (o, m) => o && typeof o[m] === 'function';
  const num = v => typeof v === 'number' && Number.isFinite(v);
  // A number row from 0 (or lo) up to max, set through the game.
  const stat = (label, get, max, step, set, lo = 0) => () => {
    const v = get(), top = max === null ? Infinity : max();
    if (!num(v) || !(num(top) || top === Infinity)) return null;
    return number(max === null ? label : `${label} (max ${top})`, v, step, n => set(clamp(n, lo, top)));
  };
  const flag = (label, on, off, wearing) => () => (fn(a, wearing) && fn(a, on) && fn(a, off) ?
    toggle(label, a[wearing](), v => (v ? a[on]() : a[off]())) : null);
  const rule = (label, key, needs) => () => (fn(a, needs) ? toggle(label, !!kept(w)[key], v => keep(w, key, v)) : null);
  let build = [];
  if (name === 'Karryn') {
    build = [
      fn(a, 'setHp') && stat('Stamina', () => a._hp, () => a.mhp, 10, n => a.setHp(n)),
      fn(a, 'setMp') && stat('Energy', () => a._mp, () => a.mmp, 10, n => a.setMp(n)),
      fn(a, 'setWill') && stat('Willpower', () => a._will, () => a.maxWill(), 10, n => a.setWill(n)),
      fn(a, 'setTp') && stat('Pleasure', () => a._tp, () => a.orgasmPoint(), 10, n => a.setTp(n)),
      fn(a, 'setFatigue') && stat('Fatigue %', () => a._fatigue, () => 100, 1, n => a.setFatigue(n)),
      stat('Sleep quality %', () => a._sleepQuality, () => 100, 1, n => { a._sleepQuality = n; }),
      fn(a, 'addCockiness') && stat('Cockiness %', () => a.cockiness, () => 100, 1, n => a.addCockiness(n - a.cockiness)),
      ...DESIRES.map(d => fn(a, `set${d}Desire`) &&
        stat(`${d} desire`, () => a[`${d.toLowerCase()}Desire`], () => a[`max${d}Desire`], 10, n => a[`set${d}Desire`](n, false))),
      // The stage follows the durability: the first stage whose minimum it is above.
      fn(a, 'getClothingMaxDurability') && fn(a, 'minimumClothingDurabilityForStage') &&
        stat('Clothing durability', () => a._clothingDurability, () => a.getClothingMaxDurability(true), 10, n => {
          for (let stage = 1; stage <= a._clothingMaxStage; stage++) {
            if (n > a.minimumClothingDurabilityForStage(stage)) { a._clothingStage = stage; a._clothingDurability = n; break; }
          }
        }),
      fn(a, 'changeClothingToStage') && stat('Clothing stage', () => a._clothingStage, () => a._clothingMaxStage, 1, n => a.changeClothingToStage(n)),
      flag('Panties', 'putOnPanties', 'takeOffPanties', 'isWearingPanties'),
      flag('Gloves and hat', 'putOnGlovesAndHat', 'takeOffGlovesAndHat', 'isWearingGlovesAndHat'),
      fn(a, 'getWardenLevelLimit') && stat('Warden level', () => a._level, () => a.getWardenLevelLimit(), 1, n => { a._level = n; }, 1),
      // Spendable points are the edict SP when Karryn has some, otherwise the stored ones.
      stat('Edict points', () => (fn(a, 'stsSp') && a.stsSp() > 0 ? a.stsSp() : fn(a, 'getStoredEdictPoints') ? a.getStoredEdictPoints() : a._storedEdictPoints),
        null, 1, n => { a._storedEdictPoints = n; if (fn(a, 'setAsp')) a.setAsp(n); }),
      rule('No clothing damage', 'noClothingDamage', 'damageClothing'),
      rule('No skill cooldowns', 'noCooldowns', 'setCooldown'),
      rule('No desire requirements', 'noDesireRequirements', DESIRE_REQUIREMENTS[0]),
      rule('No orgasm', 'noOrgasm', 'checkForOrgasm'),
    ];
  } else if (name === 'Stats') {
    // Each stat's level, the experience towards the next, and the bonus on top (the game's paramPlus).
    const label = i => (fn(w.TextManager, 'param') ? w.TextManager.param(i) : 'Param ' + i);
    build = (Array.isArray(a._paramLvl) ? a._paramLvl : []).flatMap((_, i) => [
      stat(`${label(i)} level`, () => a._paramLvl[i], null, 1, n => { a._paramLvl[i] = n; }, 1),
      Array.isArray(a._paramExp) && stat(`${label(i)} exp`, () => a._paramExp[i], null, 10, n => { a._paramExp[i] = n; }),
      Array.isArray(a._paramPlus) && fn(a, 'addParam') &&
        stat(`${label(i)} bonus`, () => a._paramPlus[i], null, 1, n => a.addParam(i, n - a._paramPlus[i]), -Infinity),
    ]);
  } else if (name === 'Sex levels') {
    // A level comes from Karryn's passives and is worked out again as she gains them, so a change is
    // kept as a bonus on top, which lasts.
    const bonus = () => kept(w).sexLevels || {};
    build = [
      fn(a, 'setSlutLvl') && stat('Slut level', () => a._slutLvl, null, 1, n => a.setSlutLvl(n)),
      ...SEX_LEVELS.map(([label, m]) => fn(a, m) && stat(`${label} level`, () => a[m](), null, 1, n => {
        keep(w, 'sexLevels', { ...bonus(), [m]: (bonus()[m] || 0) + n - a[m]() });
      })),
    ];
  } else if (name === 'Prison') {
    const max = constant(w, 'PRISON_ORDER_MAX');
    const refresh = () => { if (w.$gameScreen && fn(w.$gameScreen, 'setMapInfoRefreshNeeded')) w.$gameScreen.setMapInfoRefreshNeeded(); };
    // A riot ends as the game ends one when its last room is retaken (riotingRoomsCheck), without
    // counting it as suppressed; it starts as one breaks out.
    const riot = (l, i) => () => {
      if (!fn(party, `prisonLevel${l}IsRioting`) || !fn(party, `setPrisonLevel${l}Subjugated`)) return null;
      const rioting = party[`prisonLevel${l}IsRioting`]();
      const start = fn(party, `riotOutbreakPrisonLevel${l}`) && fn(party, `prisonLevel${l}IsSubjugated`) && party[`prisonLevel${l}IsSubjugated`]();
      if (!rioting && !start) return null;
      return toggle(`Level ${i + 1} riot`, rioting, v => {
        if (v) party[`riotOutbreakPrisonLevel${l}`]();
        else {
          for (const key of Object.keys(party)) if (key.startsWith(`_prisonLevel${l}_`) && key.endsWith('Rioting')) party[key] = false;
          party[`setPrisonLevel${l}Subjugated`]();
          party[`_prisonLevel${l}_riotingDays`] = -1;
        }
        refresh();
      });
    };
    build = [
      fn(party, 'setOrder') && stat('Order', () => party.order, () => (num(max) ? max : 100), 1, n => party.setOrder(n)),
      fn(party, 'setOrderChangePerDay') &&
        stat('Base control (order per day)', () => party._orderChangePerDay, null, 1, n => party.setOrderChangePerDay(n), -Infinity),
      fn(party, 'setCorruption') && stat('Corruption', () => party._corruption, null, 1, n => party.setCorruption(n)),
      fn(party, 'setGuardAggression') && stat('Guard aggression', () => party.guardAggression, null, 1, n => party.setGuardAggression(n)),
      ...RIOT_LEVELS.map((l, i) => {
        const key = `_prisonLevel${l}RiotBuildup`;
        return stat(`Level ${i + 1} riot build-up`, () => party[key], () => 100, 1, n => { party[key] = n; });
      }),
      ...RIOT_LEVELS.map(riot),
    ];
  } else if (name === 'Liquids') {
    build = LIQUIDS.map(l => fn(a, `increaseLiquid${l}`) && stat(l.replace(/(?!^)([A-Z])/g, ' $1'), () => a[`_liquid${l}`], null, 10, n => {
      a[`increaseLiquid${l}`](n - a[`_liquid${l}`]);
      if (fn(a, 'setCacheChanged')) a.setCacheChanged();
    }));
  } else if (name === 'Titles') {
    // Karryn has the titles; the party gains and removes them.
    if (!fn(a, 'hasThisTitle') || !fn(party, 'gainTitle') || !fn(party, 'removeTitle') || !w.$dataArmors) return [];
    const ids = new Set(TITLE_EXTRA), lo = constant(w, 'TITLE_LIST_START_ID'), hi = constant(w, 'TITLE_LIST_END_ID');
    if (num(lo) && num(hi)) for (let id = lo; id <= hi; id++) ids.add(id);
    build = [...ids].sort((x, y) => x - y).map(id => () => {
      const armor = w.$dataArmors[id];
      if (!armor || !armor.name) return null;
      return toggle(armor.name, a.hasThisTitle(id), on => {
        if (on) party.gainTitle(id);
        else if (fn(party, 'isAnyMemberEquipped') && party.isAnyMemberEquipped(armor)) say('Unequip that title first.');
        else party.removeTitle(id);
      });
    });
  } else if (name === 'Passives') {
    if (!fn(a, 'hasPassive') || !fn(a, 'learnNewPassive') || !fn(a, 'forgetPassive') || !w.$dataSkills) return [];
    // Every skill of the passive type, as the game's passive list collects them: the character
    // creator's too, and those mods add at run time (CC_Mod). Named as the game shows them.
    const type = constant(w, 'SKILLTYPE_PASSIVES_ID');
    if (!num(type)) return [];
    const area = {};
    for (const [list, areas] of Object.entries(CREATOR_PASSIVES)) {
      for (const [key, label] of Object.entries(areas)) {
        const id = constant(w, `CHARA_CREATE_${list}_${key}_ID`);
        if (num(id)) area[id] = label;
      }
    }
    // skillName gives a \REM_DESC[key] token, which the game's windows look up in its language files.
    const T = w.TextManager;
    const shown = s => String((fn(T, 'skillName') && T.skillName(s.id)) || s.name)
      .replace(/\\REM_DESC\[(\w+)\]/gi, (token, key) => (fn(T, 'remMiscDescriptionText') ? T.remMiscDescriptionText(key) : token));
    build = w.$dataSkills.filter(s => s && s.stypeId === type && s.name && !/^\s*unused\s*$/i.test(s.note || '')).map(s => () => {
      const id = s.id, label = area[id] ? `${shown(s)} (${area[id]})` : shown(s);
      // The character creator's are given as the game gives them at the start.
      const learn = area[id] && fn(a, 'setCharacterCreatorPassive') ? () => a.setCharacterCreatorPassive(id) : () => a.learnNewPassive(id);
      return toggle(label, a.hasPassive(id), on => (on ? learn() : a.forgetPassive(id)));
    });
  } else if (name === 'Edicts') {
    // Bought as the game sells them, for their cost and on its conditions.
    if (!fn(a, 'getTreeTypes') || !fn(a, 'getTreeDatas') || !fn(a, 'getPreskillId') || !fn(a, 'stsLearnSkill') ||
      !fn(a, 'isStsLearnedSkill') || !w.$dataSkills) return [];
    const ok = (m, ...args) => !fn(a, m) || a[m](...args);
    build = a.getTreeTypes().flatMap(type => {
      const tree = w.$dataWeapons && w.$dataWeapons[type] ? w.$dataWeapons[type].name : `Tree ${type}`;
      return a.getTreeDatas(type).filter(Boolean).map(node => () => {
        const id = node.id, skill = w.$dataSkills[id], label = `${tree}: ${skill ? skill.name : 'Edict ' + id}`;
        if (a.isStsLearnedSkill(id)) return { label, value: 'learned' };
        if (!a.getPreskillId(id, type).every(r => a.isStsLearnedSkill(r))) return { label, value: 'locked' };
        return { label, value: 'buy', ok: () => {
          if (!ok('isReqSkillOk', id, type) || !ok('isReqParamOk', id)) say('Its requirements are not met.');
          else if (!ok('isPayCostOk', id)) say('Not enough edict points or gold.');
          else if (!ok('isStsLearnedOk', id)) say('It cannot be bought again.');
          else { a.stsLearnSkill(id); say(a.isStsLearnedSkill(id) ? 'Bought.' : 'The game did not take it.'); }
        } };
      });
    });
  } else if (name === 'Battle') {
    if (!fn(party, 'inBattle') || !party.inBattle()) return [];
    const each = run => () => {
      for (const e of w.$gameTroop ? w.$gameTroop.members() : []) {
        try { if (!e.isDead()) run(e); } catch (_) { /* As the game allows. */ }
      }
    };
    const act = (label, run) => () => ({ label, ok: run });
    const desires = to => () => DESIRES.forEach(d => fn(a, `set${d}Desire`) && a[`set${d}Desire`](to(d), false));
    // A side job's battle runs on a clock, counted up to its time limit.
    const job = SIDE_JOBS.find(j => party[`isIn${j[0].toUpperCase()}${j.slice(1)}Battle`]);
    const alive = (w.$gameTroop ? w.$gameTroop.members() : []).filter(e => { try { return !e.isDead(); } catch (_) { return false; } });
    build = [
      act('Karryn: full stamina', () => a.setHp(a.mhp)),
      act('Karryn: stamina 0', () => a.setHp(0)),
      act('Karryn: full energy', () => a.setMp(a.mmp)),
      act('Karryn: energy 0', () => a.setMp(0)),
      fn(a, 'setWillToMax') && act('Karryn: full willpower', () => a.setWillToMax()),
      fn(a, 'setPleasureToArousalPoint') && act('Karryn: aroused', () => a.setPleasureToArousalPoint()),
      fn(a, 'setPleasureToOrgasmPoint') && act('Karryn: orgasm', () => a.setPleasureToOrgasmPoint()),
      fn(a, 'setPleasure') && act('Karryn: pleasure 0', () => a.setPleasure(0)),
      act('Karryn: desires full', desires(d => a[`max${d}Desire`])),
      act('Karryn: desires 0', desires(() => 0)),
      party.isInWaitressBattle && fn(a, 'getAlcoholRate') &&
        stat('Karryn: drunkenness', () => a._alcoholDamage || 0, () => a.maxstamina, 10, n => { a._alcoholDamage = n; }),
      job && stat('Side job time (s)', () => party[`_${job}Battle_currentTimeInSeconds`], () => party[`_${job}Battle_timeLimit`], 10,
        n => { party[`_${job}Battle_currentTimeInSeconds`] = n; }),
      act('Enemies: stamina 0', each(e => e.setHp(0))),
      act('Enemies: aroused', each(e => e.setPleasureToArousalPoint())),
      act('Enemies: orgasm', each(e => e.setPleasureToOrgasmPoint())),
      act('Enemies: horny', each(e => e.addHornyState())),
      act('Enemies: recover all', each(e => e.recoverAll())),
      ...alive.flatMap(e => [
        () => stat(`${e.name()}: stamina`, () => e.hp, () => e.mhp, 10, n => e.setHp(n))(),
        () => fn(e, 'setPleasure') && stat(`${e.name()}: pleasure`, () => e.pleasure, () => e.orgasmPoint(), 10, n => e.setPleasure(n))(),
      ]),
    ];
  } else {
    build = [['Bar reputation', 'BarReputation'], ['Receptionist fame', 'ReceptionistFame'],
      ['Receptionist notoriety', 'ReceptionistNotoriety'], ['Glory hole reputation', 'GloryReputation'],
      ['Strip club reputation', 'StripClubReputation'], ['Gym reputation', 'GymReputation'],
      ['Trainer notoriety', 'TrainerNotoriety']].map(([label, key]) =>
      fn(party, `set${key}`) && stat(label, () => party[`_${key[0].toLowerCase()}${key.slice(1)}`], null, 1, n => party[`set${key}`](n)));
  }
  const list = [];
  for (const row of build) {
    try { const r = row && row(); if (r) list.push(r); } catch (_) { /* Not readable now. */ }
  }
  return list;
}

function menu(w, editor, { translator, google } = {}) {
  const m = editor.model(w);
  const pages = [];
  const query = {};
  let sprite = null, rows = null, note = '', typing = false, skip = false, clampNext = false;
  // A number being typed into a row: { label, text, set }.
  let entering = null;
  // Where the menu was: its pages and highlighted rows, kept for the next F8 and the next start.
  const MEMORY = 'rpgm-editor-menu';
  let memory = null;

  const toggle = (label, on, set) => ({ label, value: on ? 'ON' : 'OFF', ok: () => set(!on), change: () => set(!on) });
  // L locks a value (the game cannot change it) or pins a game option; the row says so.
  const lockable = (row, on, set, word = 'locked') =>
    ({ ...row, value: on ? `${row.value} (${word})` : row.value, lock: () => set(!on), lockWord: word });
  const step = base => (w.Input.isPressed('shift') ? base * 10 : base);
  // Enter on a number row types a value; the row's own setter keeps it in range.
  const number = (label, v, base, set) => ({ label, value: String(v), change: dir => set(v + dir * step(base)),
    typeable: true, ok: () => { entering = { label, text: '', set }; note = 'Type a number. Enter: set, Esc: cancel.'; } });
  const action = (label, run) => ({ label, ok: run });
  const kp = { number, toggle, say: text => { note = text; } };
  const page = (name, title) => action(`${title || name} >`, () => { pages.push({ name, title, at: 0, top: 0 }); });

  function main() {
    const c = m.cheats();
    const list = [];
    for (const a of m.party()) {
      list.push(toggle(`God mode: ${a.name}`, c.god.includes(a.id), on => m.setGod(a.id, on)));
      list.push(number(`Level: ${a.name}`, m.actorInfo(a.id).level, 1, n => m.setActor(a.id, 'level', Math.max(1, n))));
    }
    list.push(lockable(number('Gold', m.gold(), 100, n => m.setGold(Math.max(0, n))), m.locked('gold'), on => m.setLock('gold', null, on)));
    list.push(toggle('No clip', c.noclip, on => m.setCheat('noclip', on)));
    list.push(toggle('No random battles', c.noEncounters, on => m.setCheat('noEncounters', on)));
    list.push(number('Move speed (0: normal)', c.move, 1, n => m.setCheat('move', clamp(n, 0, 8))));
    list.push({ label: 'Game speed', value: `x${c.speed}`, change: dir => {
      const i = clamp(Math.max(0, SPEEDS.indexOf(c.speed)) + dir, 0, SPEEDS.length - 1);
      m.setCheat('speed', SPEEDS[i]);
    } });
    list.push(action('Heal party', () => { m.heal(); note = 'Party healed.'; }));
    list.push(action('Win battle', () => { note = m.win() ? 'Battle won.' : 'Not in a battle.'; }));
    list.push(action('Escape battle', () => { note = m.escape() ? 'Escaped.' : 'Not in a battle.'; }));
    list.push(action('Save', () => { if (m.open('save')) close(); else note = 'Save from the map.'; }));
    list.push(action('Load', () => { m.open('load'); close(); }));
    list.push(page('Quick save'));
    for (const name of KARRYN_PAGES) if (karrynRows(w, name, kp).length) list.push(page(name));
    list.push(page('Party'));
    if (m.enemies().length) list.push(page('Enemies'));
    for (const name of [...Object.keys(KINDS), 'Switches', 'Variables', 'Recent changes', 'Teleport', 'Start a battle', 'Game options', 'Message history']) list.push(page(name));
    if (translator && m.untranslated()) list.push(action(`Translate names to English${google ? ' (Google)' : ''}`, translate));
    return list;
  }

  // lib/translate.js writes "name<tab>English" lines, then one that says how it went.
  let translating = false;
  function translate() {
    note = 'Translating...';
    if (translating) return;
    translating = true;
    const [file, ...args] = translator;
    const child = w.require('child_process').execFile(file, args, { maxBuffer: 1 << 28 }, (error, out) => {
      translating = false;
      note = error ? `Not translated: ${error.message}` : '';
      for (const line of String(out).split('\n')) {
        const [name, english] = line.split('\t');
        if (english) w.rpgmCheatsNames.set(name, english); else if (line) note = line;
      }
      console.log('tt: ' + note);
      rows = null;
      if (sprite) draw();
    });
    child.stdin.on('error', () => {});
    child.stdin.end(m.names().join('\n') + '\n');
  }

  function teleport() {
    const at = m.here();
    const go = (mapId, x, y) => () => {
      if (!m.teleport(mapId, x, y)) { note = 'No such map.'; return; }
      clampNext = true;
      close();
    };
    return [
      action(`Remember map ${at.mapId} (${at.x}, ${at.y})`, () => { m.remember(`Spot ${m.spots().length + 1}`); note = 'Remembered.'; }),
      ...m.spots().map(s => action(`${s.name}: map ${s.mapId} (${s.x}, ${s.y})`, go(s.mapId, s.x, s.y))),
      ...m.maps().map(e => action(`${String(e.id).padStart(3, '0')} ${e.name}`, go(e.id, at.x, at.y))),
    ];
  }

  const stamp = t => {
    const d = new Date(t), two = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
  };

  function quick() {
    const slots = m.quickSlots();
    return [
      ...slots.map(s => action(`Save to slot ${s.slot}`, () => {
        note = m.quickSave(s.slot) ? `Saved to slot ${s.slot}.` : 'Quick save works on the map while you can move (no event, message or map change).';
      })),
      ...slots.filter(s => s.time).map(s => action(`Load slot ${s.slot}: ${editor.english(w, s.map || 'map')}, ${stamp(s.time)}`, () => {
        if (m.quickLoad(s.slot)) close(); else note = 'Quick load works on the map while you can move (no event, message or map change).';
      })),
    ];
  }

  function actorRows(id) {
    const c = m.cheats(), info = m.actorInfo(id), classes = m.classes();
    const names = m.paramNames();
    return [
      toggle('God mode', c.god.includes(id), on => m.setGod(id, on)),
      number('Level', info.level, 1, n => m.setActor(id, 'level', Math.max(1, n))),
      number('EXP', info.exp, 100, n => m.setActor(id, 'exp', n)),
      number(`HP (max ${info.mhp})`, info.hp, 10, n => m.setActor(id, 'hp', clamp(n, 0, info.mhp))),
      number(`MP (max ${info.mmp})`, info.mp, 10, n => m.setActor(id, 'mp', clamp(n, 0, info.mmp))),
      number(`TP (max ${info.maxTp})`, info.tp, 10, n => m.setActor(id, 'tp', clamp(n, 0, info.maxTp))),
      classes.length && { label: 'Class', value: info.className, change: dir => {
        const i = classes.findIndex(e => e.id === info.classId);
        m.setActor(id, 'class', classes[(Math.max(0, i) + dir + classes.length) % classes.length].id);
      } },
      ...info.params.map((v, i) => number(names[i] || `Param ${i}`, v, 1, n => m.setActor(id, i, Math.max(0, n)))),
      action('Heal', () => { w.$gameActors.actor(id).recoverAll(); note = 'Healed.'; }),
      page(`Skills:${id}`, 'Skills'),
      page(`States:${id}`, 'States'),
    ].filter(Boolean);
  }

  function enemyRows() {
    const names = m.paramNames();
    return m.enemies().flatMap(e => [
      action(`Defeat ${e.name}`, () => { m.defeat(e.index); note = `${e.name} defeated.`; }),
      number(`${e.name}: HP (max ${e.mhp})`, e.hp, 10, n => m.setEnemy(e.index, 'hp', clamp(n, 0, e.mhp))),
      number(`${e.name}: MP (max ${e.mmp})`, e.mp, 10, n => m.setEnemy(e.index, 'mp', clamp(n, 0, e.mmp))),
      ...e.params.slice(2).map((v, k) => number(`${e.name}: ${names[k + 2] || 'Param ' + (k + 2)}`, v, 1,
        n => m.setEnemy(e.index, k + 2, Math.max(0, n)))),
    ]);
  }

  const short = v => { const text = typeof v === 'string' ? v : JSON.stringify(v) || String(v); return text.length > 24 ? text.slice(0, 23) + '…' : text; };
  const switchRow = (s, label) => lockable(toggle(label, !!s.value, on => m.setSwitch(s.id, on)),
    m.locked('switches', s.id), on => m.setLock('switches', s.id, on));
  const variableRow = (v, label) => lockable(Number.isInteger(v.value) ?
    number(label, v.value, 1, n => m.setVariable(v.id, String(n))) :
    { label, value: JSON.stringify(v.value) }, m.locked('variables', v.id), on => m.setLock('variables', v.id, on));

  // A page's rows; [] for one that does not apply now (a battle page outside battle, a gone member).
  function listed(name) {
    const [kind, arg] = name.split(':'), id = Number(arg);
    if (KINDS[name]) {
      const k = KINDS[name];
      return m.catalog(k).map(e => lockable(number(e.name, m.count(k, e.id), 1, n => m.setCount(k, e.id, clamp(n, 0, 99))),
        m.locked(k, e.id), on => m.setLock(k, e.id, on)));
    }
    if (KARRYN_PAGES.includes(name)) return karrynRows(w, name, kp);
    if (name === 'Switches') return m.switches().map(s => switchRow(s, `${s.id} ${s.name}`));
    if (name === 'Variables') return m.variables().map(v => variableRow(v, `${v.id} ${v.name}`));
    if (name === 'Recent changes') {
      return m.changes().map(c => {
        const was = c.times > 1 ? `, ${c.times} times` : '';
        if (c.kind === 'switches') return switchRow(c, `Switch ${c.id} ${c.name}${was && ` (${c.times} times)`}`);
        if (c.kind === 'variables') return variableRow(c, `Variable ${c.id} ${c.name} (was ${short(c.from)}${was})`);
        const [map, event, letter] = String(c.id).split(',');
        return toggle(`Map ${map} event ${event}: self switch ${letter}`, !!c.value, on => m.setSelfSwitch(c.id, on));
      });
    }
    if (name === 'Teleport') return teleport();
    if (name === 'Quick save') return quick();
    if (name === 'Party') return m.party().map(a => page(`Actor:${a.id}`, a.name));
    if (kind === 'Actor') return m.party().some(a => a.id === id) ? actorRows(id) : [];
    if (kind === 'Skills') return m.party().some(a => a.id === id) ? m.skills(id).map(e => toggle(e.name, e.on, on => m.setSkill(id, e.id, on))) : [];
    if (kind === 'States') return m.party().some(a => a.id === id) ? m.states(id).map(e => toggle(e.name, e.on, on => m.setState(id, e.id, on))) : [];
    if (name === 'Enemies') return enemyRows();
    if (name === 'Start a battle') {
      return m.troops().map(t => action(`${String(t.id).padStart(3, '0')} ${t.name}`, () => {
        if (m.fight(t.id)) close(); else note = 'Start a battle from the map.';
      }));
    }
    if (name === 'Game options') {
      return m.options().map(o => lockable(o.volume ?
        number(o.label, o.value, 20, n => m.setOption(o.key, clamp(n, 0, 100))) :
        toggle(o.label, !!o.value, on => m.setOption(o.key, on)), o.pinned, on => m.setPin(o.key, on), 'pinned'));
    }
    if (name === 'Message history') {
      return m.history().map(h => {
        const text = h.speaker ? `${h.speaker}: ${h.text}` : h.text;
        return action(text.length > 90 ? text.slice(0, 89) + '…' : text, () => { note = text; });
      });
    }
    return [];
  }

  // Names match anywhere; values only exactly, so "5" doesn't find 15 and 50.
  function current() {
    if (rows) return rows;
    const p = pages[pages.length - 1], { name } = p;
    if (name === 'Cheats') rows = main();
    else {
      const q = (query[name] || '').toLowerCase();
      rows = listed(name).filter(r => !q || r.label.toLowerCase().includes(q) || String(r.value || '').toLowerCase() === q);
      rows.unshift(action(`Search: ${query[name] || ''}${typing ? '_' : ''}`, () => { typing = true; note = 'Type a name or an exact value. Enter: done, Esc: clear.'; }));
    }
    // The highlight stays on its row when rows come and go (a member joins, a page opens in battle).
    if (p.label !== undefined && (rows[p.at] || {}).label !== p.label) {
      const found = rows.findIndex(r => r.label === p.label);
      if (found >= 0) p.at = found;
    }
    p.at = clamp(p.at, 0, Math.max(0, rows.length - 1));
    return rows;
  }

  function remember() {
    memory = pages.map(({ name, title, at, top, label }) => ({ name, title, at, top, label }));
    editor.store(w, MEMORY, memory);
  }

  function enterKey(e) {
    if (e.key === 'Enter') {
      const text = entering.text, n = Number(text);
      if (text !== '' && text !== '-' && Number.isFinite(n)) entering.set(n);
      note = text === '' ? '' : Number.isFinite(n) ? '' : 'Not a number.';
      entering = null;
    } else if (e.key === 'Escape') { entering = null; note = ''; }
    else if (e.key === 'Backspace') entering.text = entering.text.slice(0, -1);
    else if (e.key === '-' && !entering.text) entering.text = '-';
    else if (e.key === '.' && !entering.text.includes('.')) entering.text += '.';
    else if (/^[0-9]$/.test(e.key || '') && entering.text.replace(/[-.]/g, '').length < 15) entering.text += e.key;
    // The Enter or Esc that ended it must not also act on the menu next frame.
    if (!entering) {
      skip = true;
      if (w.$gameMap && w.$gameMap.requestRefresh) w.$gameMap.requestRefresh();
    }
    rows = null;
    draw();
  }

  function onKey(e) {
    if (entering) { enterKey(e); return; }
    if (!typing) {
      if (!sprite || (e.key !== 'l' && e.key !== 'L')) return;
      const r = current()[pages[pages.length - 1].at];
      if (r && r.lock) { r.lock(); rows = null; draw(); }
      return;
    }
    const p = pages[pages.length - 1];
    let q = query[p.name] || '';
    if (e.key === 'Enter') typing = false;
    else if (e.key === 'Escape') { typing = false; q = ''; }
    else if (e.key === 'Backspace') q = q.slice(0, -1);
    else if (e.key && e.key.length === 1) q += e.key;
    // The Enter or Esc that ended typing must not also act on the menu next frame.
    if (!typing) { note = ''; skip = true; }
    if (q !== (query[p.name] || '')) { query[p.name] = q; p.at = 0; p.top = 0; }
    rows = null;
    draw();
  }

  function draw() {
    const b = sprite.bitmap;
    const p = pages[pages.length - 1];
    const list = current();
    const fit = Math.floor(b.height / ROW) - 2;
    if (p.at < p.top) p.top = p.at;
    if (p.at >= p.top + fit) p.top = Math.max(0, p.at - fit + 1);
    const r = list[p.at];
    p.label = r ? r.label : undefined;
    b.clear();
    b.fillRect(0, 0, b.width, b.height, 'rgba(10, 10, 20, 0.86)');
    b.fontSize = 20;
    b.textColor = '#ffffff';
    b.drawText(`${p.title || p.name}  (arrows, Shift: x10, Enter, Esc: back, F8: close)`, 8, 0, b.width - 16, ROW);
    list.slice(p.top, p.top + fit).forEach((r, i) => {
      const y = ROW * (i + 1);
      if (p.top + i === p.at) b.fillRect(4, y, b.width - 8, ROW, 'rgba(255, 255, 255, 0.19)');
      b.drawText(r.label, 12, y, b.width - 24, ROW);
      const typed = entering && p.top + i === p.at && entering.label === r.label;
      if (typed) b.drawText(entering.text + '_', 12, y, b.width - 24, ROW, 'right');
      else if (r.value !== undefined) b.drawText(r.value, 12, y, b.width - 24, ROW, 'right');
    });
    const hint = [r && r.typeable ? 'Enter: type a value' : '',
      r && r.lock ? `L: ${r.value && r.value.endsWith(`(${r.lockWord})`) ? 'un' : ''}${r.lockWord === 'pinned' ? 'pin' : 'lock'} this` : '']
      .filter(Boolean).join(', ');
    b.drawText(note || hint, 8, b.height - ROW, b.width - 16, ROW);
  }

  function show() {
    const scene = w.SceneManager._scene;
    if (!scene || !m.ready()) return;
    pages.length = 0;
    const saved = editor.stored(w, MEMORY, memory);
    if (Array.isArray(saved) && saved.length && saved[0].name === 'Cheats') {
      for (const s of saved) pages.push({ name: String(s.name), title: s.title, at: s.at | 0, top: s.top | 0, label: s.label });
      // A page that does not apply now (a battle page on the map) gives way to the one under it.
      while (pages.length > 1 && !listed(pages[pages.length - 1].name).length) pages.pop();
    } else pages.push({ name: 'Cheats', at: 0, top: 0 });
    rows = null;
    note = '';
    sprite = new w.Sprite(new w.Bitmap(w.Graphics.width, w.Graphics.height));
    // MZ Bitmaps start in sans-serif; its windows use the game's own font.
    if (w.$gameSystem && w.$gameSystem.mainFontFace) sprite.bitmap.fontFace = w.$gameSystem.mainFontFace();
    scene.addChild(sprite);
    draw();
  }

  function close() {
    if (!sprite) return;
    remember();
    if (sprite.parent) sprite.parent.removeChild(sprite);
    sprite = null;
    typing = false;
    entering = null;
  }

  function update() {
    const I = w.Input;
    if (sprite.parent !== w.SceneManager._scene) { close(); return; }
    if (typing || entering) return;
    if (skip) { skip = false; return; }
    const p = pages[pages.length - 1];
    const list = current();
    const fit = Math.floor(sprite.bitmap.height / ROW) - 2;
    if (I.isTriggered('cancel')) {
      // Leaving the last page closes the menu, which opens on it again next time.
      if (pages.length === 1) { close(); return; }
      pages.pop();
      rows = null;
      note = '';
      draw();
      return;
    }
    let moved = false;
    if (list.length && I.isRepeated('down')) { p.at = (p.at + 1) % list.length; moved = true; }
    if (list.length && I.isRepeated('up')) { p.at = (p.at - 1 + list.length) % list.length; moved = true; }
    if (list.length && I.isRepeated('pagedown')) { p.at = Math.min(list.length - 1, p.at + fit); moved = true; }
    if (list.length && I.isRepeated('pageup')) { p.at = Math.max(0, p.at - fit); moved = true; }
    if (p.at < p.top) p.top = p.at;
    if (p.at >= p.top + fit) p.top = p.at - fit + 1;
    const r = list[p.at];
    let act = null;
    if (r && I.isTriggered('ok') && r.ok) act = () => r.ok();
    else if (r && I.isRepeated('right') && r.change) act = () => r.change(1);
    else if (r && I.isRepeated('left') && r.change) act = () => r.change(-1);
    if (act) {
      act();
      rows = null;
      if (w.$gameMap && w.$gameMap.requestRefresh) w.$gameMap.requestRefresh();
    }
    if (sprite && (act || moved)) draw();
  }

  return {
    get open() { return !!sprite; },
    toggle() { if (sprite) close(); else show(); },
    update, onKey,
    // A teleport keeps the current x, y; on a smaller map, pull the player inside it.
    afterTransfer(player) {
      if (!clampNext || !w.$gameMap || !w.$gameMap.width) return;
      clampNext = false;
      player.locate(clamp(player.x, 0, w.$gameMap.width() - 1), clamp(player.y, 0, w.$gameMap.height() - 1));
    },
  };
}

function install(w, editor, options = {}) {
  w.rpgmCheatsNames = new Map(options.names);
  editor.hooks(w);
  karrynHooks(w);
  const c = menu(w, editor, options);
  // F8 is read from the key events, not Input.keyMapper: key-config plugins replace the mapper with
  // the saved one (Karryn's Prison's YEP_KeyboardConfig), and that one has no F8.
  let f8 = false;
  const updateScene = w.SceneManager.updateScene;
  // A failure in the menu closes it and is logged; it must not stop the game, as MV stops on an error.
  const safely = run => {
    try { run(); } catch (error) {
      if (c.open) c.toggle();
      console.log('tt: the F8 menu closed after an error: ' + (error && error.stack || error));
    }
  };
  w.SceneManager.updateScene = function () {
    if (f8) { f8 = false; safely(() => c.toggle()); }
    if (c.open) { safely(() => c.update()); if (c.open) return; }
    updateScene.call(this);
  };
  const performTransfer = w.Game_Player.prototype.performTransfer;
  w.Game_Player.prototype.performTransfer = function () {
    const transferring = this.isTransferring();
    performTransfer.call(this);
    if (transferring) c.afterTransfer(this);
  };
  w.document.addEventListener('keydown', e => {
    if (e.keyCode === 119) { if (!e.repeat) f8 = true; return; }
    safely(() => c.onKey(e));
  });
  return c;
}

module.exports = { menu, install, karrynHooks };
