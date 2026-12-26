'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const root = path.join(__dirname, '..');

// The adapter around guest plugins, on MV's tile classes (or none, as in MZ).
function boot({ plugin, tilemap = true }) {
  const phases = {};
  const context = vm.createContext({ console: { log() {} },
    PMJS: { phases: { on(phase, id, run) { (phases[phase] = phases[phase] || []).push(run); } } } });
  vm.runInContext(`
    function Tilemap() {} Tilemap.prototype.initialize = function() { return 'stock initialize'; };
    function ShaderTilemap() {} ShaderTilemap.prototype._paintAllTiles = function() { return 'stock paint'; };
    function RectTileLayer() {} RectTileLayer.prototype.renderWebGL = function() { return 'stock render'; };
    function TileRenderer() {} TileRenderer.prototype.getShader = function() { return 'stock shader'; };
    var PIXI = ${tilemap ? '{ tilemap: { RectTileLayer: RectTileLayer, TileRenderer: TileRenderer } }' : '{}'};
    function Game_Map() {}
    var DataManager = { extractSaveContents: function(contents) { $gameMap = contents.map; return 'extracted'; } };
    var $gameMap = null;`, context);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/pmjs-plugins/ultramode7-flat.js'), 'utf8'), context);
  const emit = phase => (phases[phase] || []).forEach(run => run());
  emit('beforePlugins');
  vm.runInContext(plugin, context);
  emit('afterGuestPlugins');
  return code => vm.runInContext(code, context);
}

// What the plugin does to MV: its own tile renderer, and a flag on the map.
const ULTRAMODE7 = `
  var UltraMode7 = { isActive: function() { return $gameMap._useUltraMode7; }, animatePitch: function() { return 'pitch'; } };
  ['initialize'].forEach(function(name) { Tilemap.prototype[name] = function() { return 'mode 7'; }; });
  ShaderTilemap.prototype._paintAllTiles = RectTileLayer.prototype.renderWebGL =
    TileRenderer.prototype.getShader = function() { return 'mode 7'; };
  Game_Map.prototype.setupUltraMode7 = function() { this._useUltraMode7 = true; return 'set up'; };`;

test('UltraMode7 stays loaded with the stock tile renderer and Mode 7 off (Blackmoon Prophecy Remake)', () => {
  const run = boot({ plugin: ULTRAMODE7 });
  assert.deepEqual([run('new Tilemap().initialize()'), run('new ShaderTilemap()._paintAllTiles()'),
    run('new RectTileLayer().renderWebGL()'), run('new TileRenderer().getShader()')],
  ['stock initialize', 'stock paint', 'stock render', 'stock shader']);
  assert.equal(run('UltraMode7.animatePitch()'), 'pitch', 'its script calls still work');
  assert.equal(run('$gameMap = new Game_Map(); $gameMap.setupUltraMode7()'), 'set up');
  assert.deepEqual([run('$gameMap._useUltraMode7'), run('UltraMode7.isActive()')], [false, false]);
  assert.equal(run('DataManager.extractSaveContents({ map: { _useUltraMode7: true } })'), 'extracted');
  assert.equal(run('$gameMap._useUltraMode7'), false, 'nor does a save from NW.js turn it on');
});

test('a disabled UltraMode7, and MZ, are left alone', () => {
  const other = `RectTileLayer.prototype.renderWebGL = function() { return 'another plugin'; };`;
  assert.equal(boot({ plugin: other })('new RectTileLayer().renderWebGL()'), 'another plugin');
  assert.equal(boot({ plugin: ULTRAMODE7, tilemap: false })('new RectTileLayer().renderWebGL()'), 'mode 7');
});

test('the adapter is loaded for UltraMode7', () => {
  const { adapters } = JSON.parse(fs.readFileSync(path.join(root, 'js/profiles/plugin-adapters.json'), 'utf8'));
  assert.deepEqual(adapters.filter(a => a.plugins.includes('UltraMode7')).flatMap(a => a.modules),
    ['js/pmjs-plugins/ultramode7-flat.js']);
});
