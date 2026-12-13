'use strict';

// KNS_HnLight (Nymphomania Priestess): its canvas light layer becomes GPU sprites.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const digest = fn => createHash('sha256').update(Function.prototype.toString.call(fn)).digest('hex');

// Independent stand-ins for the plugin's methods: the adapter's fingerprints are swapped for theirs.
const fixtureUpdateBitmap = function() {
  const ctx = this.bitmap._context;
  ctx.fillStyle = KNS_HnLight.param.DARK_COLOR; // eslint-disable-line no-undef
  ctx.fillRect(0, 0, this.bitmap.width, this.bitmap.height);
  this.drawLight($gamePlayer); // eslint-disable-line no-undef
};
const fixtureDrawLight = function(ev) {
  const light = ev.knsGetLightData();
  if (light) this.bitmap._context.drawImage(light.bitmap._canvas, 0, 0, 1, 1, 0, 0, 1, 1);
};

function load({ known = true } = {}) {
  const drawn = [];
  const context = vm.createContext({
    console: { log() {}, warn() {}, error() {} }, __pmjsBuiltinRequire: require,
    PIXI: { BLEND_MODES: { NORMAL: 0, MULTIPLY: 2, SCREEN: 3 },
      filters: { VoidFilter: class { constructor() { this.blendMode = 0; } } },
      Rectangle: class { constructor(x, y, width, height) { Object.assign(this, { x, y, width, height }); } } },
    Graphics: { frameCount: 9, BLEND_MULTIPLY: 2 },
  });
  for (const file of ['js/pmjs-core/config.js', 'js/pmjs-core/optimizations.js', 'js/pmjs-rpgmaker/lifecycle.js',
    'js/pmjs-core/methods.js', 'js/pmjs-rpgmaker/plugins.js']) vm.runInContext(read(file), context, { filename: file });
  let adapter = read('js/pmjs-plugins/kns-hn-light.js');
  if (known) {
    adapter = adapter.replace('eea6a01bab466a20e84547cc1c933f3d5b55c76c2d02369c351375afad6040ac', digest(fixtureUpdateBitmap))
      .replace('ddc5fab12461aa91e05ee29e72ef154486a242536421f8678243c49ab7b084c8', digest(fixtureDrawLight));
  }
  vm.runInContext(adapter, context, { filename: 'kns-hn-light.js' });
  context.drawn = drawn;
  vm.runInContext(`
    class Bitmap {
      constructor(width, height) { this.width = width; this.height = height; this.smooth = false;
        this._context = { fillRect() { drawn.push('fill'); }, drawImage() { drawn.push('drawImage'); } }; }
      fillAll(color) { drawn.push('fillAll ' + color); }
    }
    class Sprite {
      constructor(bitmap) { this.bitmap = bitmap; this.children = []; this.scale = { x: 1, y: 1 }; this.visible = true; this.blendMode = 0; }
      addChild(child) { this.children.push(child); }
      setFrame(x, y, width, height) { this._frame = [x, y, width, height]; }
      move(x, y) { this.x = x; this.y = y; }
    }
    var lightBitmap = new Bitmap(100, 100);
    var KNS_HnLight = { param: { DARK_COLOR: '#000000', LIGHTS: [{ bitmap: lightBitmap, cells: 1, zoom: 7, offset_y: 0 }] } };
    function character(x, y, lit) { return { screenX: () => x, screenY: () => y, knsGetLightData: () => lit ? KNS_HnLight.param.LIGHTS[0] : null }; }
    var $gamePlayer = Object.assign(character(408, 312, true), { followers: () => [character(380, 312, true)] });
    var $gameMap = { events: () => [character(100, 100, false), character(5000, 100, true), character(600, 500, true)] };
  `, context);
  // Made in the context from their own source text, so they see its globals and keep their fingerprints.
  context.fixtureUpdateBitmap = vm.runInContext('(' + fixtureUpdateBitmap + ')', context);
  context.fixtureDrawLight = vm.runInContext('(' + fixtureDrawLight + ')', context);
  context.PMJS.plugins.execute('KNS_HnLight', () => vm.runInContext(`
    class Spriteset_KnsLight extends Sprite {
      constructor() { super(new Bitmap(816, 624)); this.blendMode = Graphics.BLEND_MULTIPLY; this.updateBitmap(); }
    }
    Spriteset_KnsLight.prototype.updateBitmap = fixtureUpdateBitmap;
    Spriteset_KnsLight.prototype.drawLight = fixtureDrawLight;
    globalThis.Spriteset_KnsLight = Spriteset_KnsLight;
  `, context));
  return context;
}

test('KNS_HnLight lights are sprites screen-blended over the dark fill, the layer multiplied on the map', () => {
  const c = load(), layer = vm.runInContext('new Spriteset_KnsLight()', c);
  assert.equal(JSON.stringify(c.drawn), JSON.stringify(['fillAll #000000']), 'the canvas is filled once and never drawn on');
  assert.equal(layer.blendMode, 0);
  assert.equal(layer.filters.length, 1);
  assert.equal(layer.filters[0].blendMode, 2, 'the layer multiplies, as the plugin\'s canvas sprite did');
  const shown = layer.children.filter(sprite => sprite.visible);
  assert.equal(shown.length, 3, 'player, follower and the lit on-screen event; the unlit and off-screen ones are not');
  assert.ok(shown.every(sprite => sprite.blendMode === 3));
  // The canvas drew a 100 px light at 7x centred on the character: 700 px from (58, -38).
  assert.equal(JSON.stringify([shown[0].x, shown[0].y, shown[0].scale.x, shown[0].scale.y, shown[0]._frame]),
    JSON.stringify([58, -38, 7, 7, [0, 0, 100, 100]]));
  assert.equal(vm.runInContext('lightBitmap.smooth', c), true, 'smoothed, as canvas drawImage is');
  vm.runInContext('$gamePlayer.followers = () => []', c);
  layer.updateBitmap();
  assert.equal(layer.children.filter(sprite => sprite.visible).length, 2, 'a light no longer drawn is hidden');
  assert.equal(layer.children.length, 3, 'sprites are reused');
  assert.equal(JSON.stringify(c.drawn), JSON.stringify(['fillAll #000000']));
});

test('an unrecognized KNS_HnLight keeps its canvas', () => {
  const c = load({ known: false });
  vm.runInContext('new Spriteset_KnsLight()', c);
  assert.equal(JSON.stringify(c.drawn), JSON.stringify(['fill', 'drawImage']));
});
