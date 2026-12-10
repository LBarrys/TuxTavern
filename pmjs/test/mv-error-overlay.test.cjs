'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function load() {
  const text = [], layers = [], logged = [], retried = [], listeners = {}, released = [];
  const context = {
    console: { error: line => logged.push(line) },
    PMJS: { web: { input: { addEventListener(type, f) { listeners[type] = f; } } } },
    Input: { gamepadMapper: { 0: 'ok', 1: 'cancel' } },
    NativeHost: { render: { setPresentationLayers: (...args) => layers.push(args) } },
    document: {
      addEventListener(type, f) { listeners[type] = f; },
      createElement: () => ({ width: 0, height: 0,
        getContext: () => ({ clearRect() {}, fillRect() {}, measureText: s => ({ width: s.length * 10 }),
          fillText: s => text.push(s) }),
        _ensureNativeCanvas: () => ({ handle: 42 }), _releaseNativeCanvas: () => released.push(1) }),
    },
    Graphics: { width: 800, height: 600, _errorPrinter: { innerHTML: '', children: [] } },
  };
  vm.createContext(context);
  for (const file of ['js/pmjs-rpgmaker/error-overlay.js', 'js/pmjs-mv/error-overlay.js', 'js/pmjs-mv/main-loop.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  }
  // As MV's Graphics.printLoadingError and eraseLoadingError.
  const fail = url => {
    const button = { tagName: 'BUTTON', dispatchEvent: event => { if (event.type === 'mousedown') retried.push(url); } };
    Object.assign(context.Graphics._errorPrinter, { children: [button],
      innerHTML: `<font><b>Loading Error</b></font><br><font>Failed to load: ${url}</font><br><button>Retry</button>` });
  };
  const erase = () => Object.assign(context.Graphics._errorPrinter, { children: [], innerHTML: '' });
  return { context, text, layers, logged, retried, listeners, released, fail, erase, frame: () => context.__pmjsRender(0) };
}

test('MV errors are drawn over the game, as NW.js shows them', () => {
  const f = load();
  f.frame();
  assert.deepEqual(f.layers, [], 'nothing is drawn without an error');
  f.context.Graphics._errorPrinter.innerHTML = '<font><b>Error</b></font><br><font>a &lt; b &amp;amp; c</font><br>';
  f.frame();
  f.frame();
  assert.deepEqual(f.text, ['Error', 'a < b &amp; c']);
  assert.deepEqual(f.layers, [[1, 0, 0, 42, 1], [1, 0, 0, 42, 1]]);
  assert.deepEqual(f.logged, ['[pmjs] Error\na < b &amp; c']);
});

test('a failed load is retried with a click on Retry, Enter, Space or a gamepad', () => {
  const f = load();
  const key = (keyCode, repeat) => f.listeners.keydown({ keyCode, repeat, preventDefault() {} });
  const click = (pageX, pageY, button = 0) => f.listeners.mousedown({ pageX, pageY, button });
  key(13);
  assert.deepEqual(f.retried, [], 'nothing to retry');
  f.fail('img/a.png');
  f.frame();
  assert.ok(f.text.includes('Retry'));
  click(10, 10);
  click(400, 550, 2);
  key(65);
  key(13, true);
  f.listeners.snapshot({ snapshot: { windowFocused: false, gamepads: [{ buttonsPressed: [0] }] } });
  f.listeners.snapshot({ snapshot: { gamepads: [{ buttonsPressed: [1] }] } });
  assert.deepEqual(f.retried, []);
  click(400, 550);
  key(13);
  key(32);
  f.listeners.snapshot({ snapshot: { gamepads: [{ buttonsPressed: [0] }] } });
  assert.equal(f.retried.length, 4);
  f.erase();
  f.frame();
  f.frame();
  assert.deepEqual(f.layers.slice(1), [[1, 0, 0, 0, 0]], 'the game is shown again');
  assert.equal(f.released.length, 1);
  key(13);
  assert.equal(f.retried.length, 4);
});

test('both MV profiles draw errors', () => {
  for (const name of ['mv', 'mv-pixi7']) {
    const { modules } = JSON.parse(fs.readFileSync(path.join(root, `js/profiles/${name}.json`), 'utf8'));
    for (const file of ['js/pmjs-web/fallback-font.js', 'js/pmjs-rpgmaker/error-overlay.js', 'js/pmjs-mv/error-overlay.js']) {
      assert.ok(modules.includes(file), `${name}: ${file}`);
    }
  }
});
