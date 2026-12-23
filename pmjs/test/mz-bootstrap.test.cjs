'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const runtimeRoot = path.resolve(__dirname, '..');

function runModule(context, relative) {
  const source = fs.readFileSync(path.join(runtimeRoot, relative), 'utf8');
  vm.runInContext(source, context, { filename: relative });
}

test('MZ engine loader preserves the authored script order', () => {
  const loaded = [];
  const phases = [];
  const context = vm.createContext({
    console,
    globalThis: null,
    NativeHost: { runtime: { loadScript(script) {
      loaded.push(script);
      if (script === 'js/rmmz_core.js') context.Graphics = function() {};
      if (script === 'js/rmmz_managers.js') context.SceneManager = {};
      if (script === 'js/rmmz_scenes.js') context.Scene_Boot = function() {};
      if (script === 'js/rmmz_windows.js') context.PluginManager = {};
    } } },
    nativeBootPhase(phase) { phases.push(phase); },
  });
  context.globalThis = context;

  runModule(context, 'js/pmjs-mz/engine.js');

  assert.deepEqual(loaded, [
    'js/libs/pako.min.js',
    'js/libs/localforage.min.js',
    'js/rmmz_core.js',
    'js/rmmz_managers.js',
    'js/rmmz_objects.js',
    'js/rmmz_scenes.js',
    'js/rmmz_sprites.js',
    'js/rmmz_windows.js',
  ]);
  assert.deepEqual(phases, ['rpg-core-loaded']);

  // As LoadingSpinnerCustomize.js does: replace the spinner, then make and run a Main.
  const main = vm.runInContext(`(() => {
    Main.prototype.showLoadingSpinner = function() { this.custom = true; };
    const main = new Main();
    main.showLoadingSpinner();
    main.run();
    main.eraseLoadingSpinner();
    return main;
  })()`, context);
  assert.equal(main.custom, true);
  assert.equal(typeof context.main.run, 'function', "main.js's global main exists too");
  assert.equal(loaded.length, 8, 'a stand-in Main loads no scripts again');
  // vorbisdecoder.js, which main.js loads, declares a global key (Secret Dawn's EliMZ_ButtonCommonEvents).
  assert.equal(vm.runInContext('typeof key', context), 'undefined');
  assert.doesNotThrow(() => vm.runInContext('"key: " + key', context));
});

test('MZ plugins in a subfolder are reported loaded, under their file name', () => {
  const context = vm.createContext({
    console: { log() {}, warn() {}, error() {} }, globalThis: null,
    NativeHost: { runtime: { loadScript(script) {
      if (script === 'js/plugins.js') {
        context.$plugins = [{ name: 'MOD/Sub', status: true, parameters: {} }];
      }
    } } },
    PluginManager: { _scripts: [], setParameters() {} },
    Utils: { extractFileName(name) { return name.split('/').pop(); } },
    nativeBootPhase() {}, PMJS_RUNTIME_ENGINE: 'mz',
  });
  context.globalThis = context;
  for (const module of ['js/pmjs-rpgmaker/lifecycle.js', 'js/pmjs-core/methods.js',
    'js/pmjs-rpgmaker/plugins.js', 'js/pmjs-core/config.js', 'js/pmjs-core/optimizations.js',
    'js/pmjs-rpgmaker/bootstrap.js', 'js/pmjs-mz/plugin-loader.js']) runModule(context, module);
  let adapter = false;
  context.PMJS.plugins.onLoaded('Sub', () => { adapter = true; });
  context.pmjsMzLoadPluginManifest();
  context.pmjsMzInitializePlugins();
  const dump = context.PMJS.plugins.dump();
  assert.deepEqual([dump.counts.loaded, dump.counts.unloaded], [1, 0]);
  assert.equal(adapter, true, 'an adapter for Sub finds it in MOD/');
});

test('MZ plugin and boot lifecycle runs synchronously without main.js or Effekseer', () => {
  const events = [];
  const context = vm.createContext({
    console,
    globalThis: null,

    NativeHost: { runtime: { loadScript(script) {
      events.push(['script', script]);
      if (script === 'js/plugins.js') {
        context.$plugins = [{ name: 'Example', status: true, parameters: {} }];
      }
    } } },
    PluginManager: {
      _scripts: [],
      setParameters() {},
    },
    Utils: { extractFileName(name) { return name; } },
    SceneManager: { run(scene) { events.push(['scene', scene.name]); } },
    Scene_Boot: function Scene_Boot() {},
    nativeBootPhase(phase) { events.push(['phase', phase]); },
  });
  context.globalThis = context;

  runModule(context, 'js/pmjs-rpgmaker/lifecycle.js');
  runModule(context, 'js/pmjs-core/methods.js');
  runModule(context, 'js/pmjs-rpgmaker/plugins.js');
  runModule(context, 'js/pmjs-core/config.js');
  runModule(context, 'js/pmjs-core/optimizations.js');
  runModule(context, 'js/pmjs-rpgmaker/bootstrap.js');
  context.PMJS.phases.on('beforePlugins', () => events.push(['hook', 'beforePlugins']));
  context.PMJS.plugins.onLoaded('Example', () => events.push(['hook', 'pluginLoaded']));
  context.PMJS.phases.on('afterPlugins', () => events.push(['hook', 'afterPlugins']));
  context.PMJS.phases.on('beforeBoot', () => events.push(['hook', 'beforeBoot']));
  runModule(context, 'js/pmjs-mz/plugin-loader.js');
  runModule(context, 'js/pmjs-mz/boot.js');
  context.pmjsMzLoadPluginManifest();
  context.pmjsMzInitializePlugins();
  context.pmjsMzStart();

  assert.deepEqual(context.PluginManager._scripts, ['Example']);
  assert.deepEqual(events, [
    ['script', 'js/plugins.js'],
    ['hook', 'beforePlugins'],
    ['script', 'js/plugins/Example.js'],
    ['hook', 'pluginLoaded'],
    ['hook', 'afterPlugins'],
    ['phase', 'plugins-loaded'],
    ['hook', 'beforeBoot'],
    ['scene', 'Scene_Boot'],
    ['phase', 'scene-boot-started'],
  ]);
});

test('MZ runs window.onload and load listeners after the plugins, before Scene_Boot (Secret Dawn Md_Core, Md_CursorControl)', () => {
  const events = [];
  const listeners = [];
  const window = {
    onload: null,
    addEventListener(type, listener) { if (type === 'load') listeners.push(listener); },
    dispatchEvent(event) { listeners.forEach(listener => listener(event)); return true; },
  };
  const context = vm.createContext({
    console: { log() {}, warn() {}, error() {} }, globalThis: null, window,
    NativeHost: { runtime: { loadScript(script) {
      if (script === 'js/plugins.js') context.$plugins = [{ name: 'Md_Core', status: true, parameters: {} }];
      if (script === 'js/plugins/Md_Core.js') {
        window.onload = function() { events.push('onload'); };
        window.addEventListener('load', event => events.push('listener ' + event.type));
      }
    } } },
    PluginManager: { _scripts: [], setParameters() {} },
    Utils: { extractFileName: name => name },
    SceneManager: { run(scene) { events.push(scene.name); } },
    Scene_Boot: function Scene_Boot() {},
    nativeBootPhase() {},
  });
  context.globalThis = context;
  for (const module of ['js/pmjs-rpgmaker/lifecycle.js', 'js/pmjs-core/methods.js',
    'js/pmjs-rpgmaker/plugins.js', 'js/pmjs-core/config.js', 'js/pmjs-core/optimizations.js',
    'js/pmjs-rpgmaker/bootstrap.js', 'js/pmjs-mz/plugin-loader.js', 'js/pmjs-mz/boot.js']) runModule(context, module);
  context.pmjsMzLoadPluginManifest();
  context.pmjsMzInitializePlugins();
  context.pmjsMzStart();
  assert.deepEqual(events, ['onload', 'listener load', 'Scene_Boot']);
});

for (const failure of ['loaded', 'afterGuestPlugins', 'method', 'beforeBoot']) {
  test('MZ boot propagates an unexpected ' + failure + ' installer failure', () => {
    const events = [], target = { run() { return 'authored'; } };
    const context = vm.createContext({ console: { log() {}, error() {} }, target,

      NativeHost: { runtime: { loadScript(script) {
        if (script === 'js/plugins.js') context.$plugins = [{ name: 'Example', status: true, parameters: {} }];
      } } },
      PluginManager: { _scripts: [], setParameters() {} },
      Utils: { extractFileName: name => name },
      SceneManager: { run() { events.push('scene'); } }, Scene_Boot: function Scene_Boot() {},
      nativeBootPhase(phase) { events.push(phase); } });
    for (const module of ['js/pmjs-rpgmaker/lifecycle.js', 'js/pmjs-core/methods.js',
      'js/pmjs-rpgmaker/plugins.js', 'js/pmjs-core/config.js', 'js/pmjs-core/optimizations.js',
      'js/pmjs-rpgmaker/bootstrap.js', 'js/pmjs-mz/plugin-loader.js', 'js/pmjs-mz/boot.js']) runModule(context, module);
    const fail = () => { target.mutated = true; throw new Error('installer failed: ' + failure); };
    if (failure === 'loaded') context.PMJS.plugins.onLoaded('Example', 'fixture', fail);
    else if (failure === 'method') context.PMJS.methods.wrap({ key: 'fixture.run', id: 'fixture',
      getTarget: () => target, method: 'run', wrap: fail });
    else {
      context.PMJS.plugins.registerOptimization('Example', { id: 'fixture', owner: 'fixture', fallback: 'authored operation' });
      context.PMJS.phases.on(failure, 'fixture', fail);
    }
    context.pmjsMzLoadPluginManifest();
    assert.throws(() => { context.pmjsMzInitializePlugins(); context.pmjsMzStart(); }, /installer failed/);
    assert.equal(target.mutated, true, 'partial installer mutations are not mistaken for a safe refusal');
    assert.ok(!events.includes('scene'));
    assert.throws(() => { if (failure !== 'beforeBoot') context.pmjsMzInitializePlugins(); context.pmjsMzStart(); }, /installer failed/,
      'repeating boot cannot bypass an earlier partial installation failure');
    if (failure !== 'beforeBoot') assert.ok(!events.includes('plugins-loaded'));
    if (failure === 'method') {
      assert.equal(context.PMJS.methods.dump()[0].state, 'failed');
      assert.match(context.PMJS.methods.dump()[0].reason, /installer failed/);
      assert.equal(target.run(), 'authored');
    }
  });
}

test('MZ loader accepts older Utils without extractFileName and preserves subdirectory parameters', () => {
  const loads = [], parameters = [];
  const c = vm.createContext({ Utils: {}, PluginManager: { _scripts: [],
    setParameters(name, values) { parameters.push([name, values]); } },
    NativeHost: { runtime: { loadScript(name) { loads.push(name); } } },
    PMJS: { plugins: { execute(name, load) { load(); }, loadScript(name, path, load) { return load(); } } },
    pmjsInitializeRpgMakerPlugins(install) { install(); } });
  runModule(c, 'js/pmjs-mz/plugin-loader.js'); c.pmjsMzInitializePlugins();
  const values = { setting: 'on' };
  c.PluginManager.setup([{ name: 'Disabled', status: false },
    { name: 'folder/Example', status: true, parameters: values },
    { name: 'folder/Example', status: true, parameters: values }]);
  assert.deepEqual(loads, ['js/plugins/folder/Example.js']);
  assert.deepEqual(parameters, [['Example', values]]);
});
