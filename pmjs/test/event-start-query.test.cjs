'use strict';
// Corruption of Belrand (MZ) asks isAnyEventStarting 174 times a frame.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const adapter = fs.readFileSync(require.resolve('../js/pmjs-rpgmaker/event-start-query.js'), 'utf8');

const stock = {
  MV: `Game_Map.prototype.isAnyEventStarting = function() {
    return this.events().some(function(event) {
        return event.isStarting();
    });
};
Game_Map.prototype.events = function() {
    return this._events.filter(function(event) {
        return !!event;
    });
};`,
  MZ: `Game_Map.prototype.isAnyEventStarting = function() {
    return this.events().some(event => event.isStarting());
};
Game_Map.prototype.events = function() {
    return this._events.filter(event => !!event);
};`
};

function fixture(methods, change = '') {
  let ready, refused = false;
  const context = vm.createContext({ PMJS: {
    optimizations: { register() {}, isEnabled: () => true, refuse() { refused = true; } },
    phases: { on(phase, id, callback) { assert.equal(phase, 'beforeBoot'); ready = callback; } },
    methods: {
      sourceOf: fn => Function.prototype.toString.call(fn),
      matchesText: (source, digests) => digests.includes(crypto.createHash('sha256')
        .update(source.replace(/\r\n/g, '\n')).digest('hex'))
    }
  } });
  vm.runInContext(`function Game_Map() { this._events = []; }
function Game_Event(starting) { this._starting = starting; }
${methods}
Game_Event.prototype.isStarting = function() {
    return this._starting;
};
${change}`, context);
  vm.runInContext(adapter, context);
  ready();
  return { map: vm.runInContext('new Game_Map()', context), refused: () => refused,
    event: starting => { context.starting = starting; return vm.runInContext('new Game_Event(starting)', context); } };
}

for (const engine of ['MV', 'MZ']) for (const eol of ['\n', '\r\n']) {
  test(`${engine} ${JSON.stringify(eol)}: stock event-start query builds no list and answers the same`, () => {
    const { map, event, refused } = fixture(stock[engine].replaceAll('\n', eol));
    assert.equal(refused(), false);
    map._events = [null, event(false), undefined, event(false)];
    map._events.filter = () => { throw new Error('the list was built'); };
    assert.equal(map.isAnyEventStarting(), false);
    map._events[3]._starting = true;
    assert.equal(map.isAnyEventStarting(), true);
    map._events = [];
    assert.equal(map.isAnyEventStarting(), false);
  });
}

test('changed event methods keep their own answer', () => {
  const plugin = fixture(stock.MZ, 'Game_Map.prototype.events = function() { return [{ isStarting: () => true }]; };');
  assert.equal(plugin.refused(), true);
  assert.equal(plugin.map.isAnyEventStarting(), true);
  const { map, event } = fixture(stock.MZ);
  const own = event(false);
  own.isStarting = () => true;
  map._events = [own];
  assert.equal(map.isAnyEventStarting(), true, 'an event with its own isStarting');
  map.events = () => [];
  assert.equal(map.isAnyEventStarting(), false, 'a map with its own events');
});
