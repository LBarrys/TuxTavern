'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

// Images by URL: their size, or absent to fail loading.
function page(sizes) {
  const cursors = [], loads = [];
  const context = vm.createContext({ console: { log() {}, warn() {}, error() {} }, performance: { now: () => 0 },
    PMJS: {}, __pmjsBuiltinRequire: require, CanvasContext2D: function() {},
    nativeWindowState: { focused: true, visible: true }, pmjsGameConfig: {},
    NativeHost: { runtime: { loadScript() {}, runScript() {}, setCursor(cursor) { cursors.push(cursor); return true; } } } });
  context.window = context;
  for (const name of ['scheduler', 'events', ...require('./helpers/web-element-sources.cjs').elementSources.map(file => path.basename(file, '.js'))]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/pmjs-web', name + '.js'), 'utf8'), context);
  }
  context.Image = function() {};
  Object.defineProperty(context.Image.prototype, 'src', { set(url) {
    loads.push(url);
    setImmediate(() => {
      if (!sizes[url]) return this.onerror();
      [this.naturalWidth, this.naturalHeight] = sizes[url];
      this.onload();
    });
  } });
  const createElement = context.document.createElement;
  context.document.createElement = function(name) {
    if (name !== 'canvas') return createElement.call(this, name);
    const canvas = { getContext: () => ({ drawImage() {},
      getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(7) }) }) };
    return canvas;
  };
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/pmjs-web/cursor.js'), 'utf8'), context);
  return { document: context.document, cursors, loads };
}
// The fake image loads on the next turn of the event loop; a few turns cover the whole chain.
const settle = async () => { for (let i = 0; i < 5; ++i) await new Promise(resolve => setImmediate(resolve)); };
const summary = cursor => typeof cursor === 'string' ? cursor :
  { width: cursor.width, height: cursor.height, hotX: cursor.hotX, hotY: cursor.hotY, bytes: cursor.data.length };

test('a CSS cursor image on the body becomes the window cursor (Secret Dawn Md_CursorControl)', async () => {
  const { document, cursors, loads } = page({ 'icon/cursor/default.png': [32, 32], 'icon/cursor/reticle.png': [24, 24] });
  document.body.style.cursor = "url('icon/cursor/default.png'), auto";
  await settle();
  assert.deepEqual(loads, ['icon/cursor/default.png']);
  assert.deepEqual(cursors.map(summary), [{ width: 32, height: 32, hotX: 0, hotY: 0, bytes: 32 * 32 * 4 }]);
  document.body.style.cursor = 'url(icon/cursor/reticle.png) 12 12, auto';
  await settle();
  assert.deepEqual(summary(cursors.at(-1)), { width: 24, height: 24, hotX: 12, hotY: 12, bytes: 24 * 24 * 4 });
  document.body.style.cursor = "url('icon/cursor/default.png'), auto";
  await settle();
  assert.equal(loads.length, 2, 'a cursor image is read once');
  assert.equal(cursors.length, 3);
});

test('the canvas cursor wins over the body, and unsetting it inherits the body\'s again', async () => {
  const { document, cursors } = page({});
  const canvas = document.createElement('div');
  canvas.id = 'gameCanvas';
  document.body.appendChild(canvas);
  document.body.style.cursor = 'pointer';
  canvas.style.cursor = 'none';
  await settle();
  assert.deepEqual(cursors, ['none'], 'one change per turn, for the element under the pointer');
  canvas.style.removeProperty('cursor');
  await settle();
  assert.deepEqual(cursors, ['none', 'pointer']);
  canvas.style.cursor = 'auto';
  await settle();
  assert.deepEqual(cursors, ['none', 'pointer', 'auto'], 'auto is the arrow, not inherited');
});

test('images over 128 pixels or failing to load fall back to the next cursor, as in Chromium', async () => {
  const { document, cursors } = page({ 'big.png': [200, 32] });
  document.body.style.cursor = 'url(big.png), url("missing.png") 2 2, crosshair';
  await settle();
  assert.deepEqual(cursors, ['crosshair']);
  document.body.style.cursor = 'url(missing.png)';
  await settle();
  assert.deepEqual(cursors, ['crosshair', 'auto']);
});

test('style.cursor reads back and takes part in cssText', async () => {
  const { document } = page({});
  const style = document.body.style;
  style.setProperty('cursor', 'wait');
  style.opacity = 1;
  assert.equal(style.cursor, 'wait');
  assert.equal(style.getPropertyValue('cursor'), 'wait');
  assert.equal(style.cssText, 'opacity: 1; cursor: wait;');
  style.cssText = 'cursor: text';
  assert.equal(style.cursor, 'text');
  style.cssText = 'color: red';
  assert.equal(style.cursor, '');
  assert.deepEqual(Object.keys(style), ['color']);
  await settle();
});
