'use strict';

// Needs a Wayland compositor to lose: skipped without cage, which runs headless here.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { spawn, spawnSync } = require('node:child_process');
const { temporaryDirectory } = require('./helpers/temp.cjs');

const addon = process.env.PMJS_NATIVE_ADDON || path.resolve(__dirname, '../build/pmjs_native.node');

if (process.argv[2] === 'game') {
  const native = require(addon);
  native.initialize({ gameRoot: process.argv[3], width: 64, height: 64, windowTitle: 'Compositor exit' });
  let frames = 0;
  (function tick() {
    if (!native.pollEvents()) { console.log('left the loop'); process.exit(0); }
    native.beginFrame(); native.renderFrame(); native.swapFrame();
    if (++frames === 5) console.log('pid ' + process.pid);
    setImmediate(tick);
  })();
} else {
  const cage = spawnSync('cage', ['-v']).error ? 'cage is not installed' : false;
  test('a game whose compositor dies ends instead of spinning', { skip: cage, timeout: 30000 }, async t => {
    // Short, because a socket path is limited to 107 bytes.
    const runtime = fs.mkdtempSync('/tmp/pmjs-');
    t.after(() => fs.rmSync(runtime, { recursive: true, force: true }));
    const env = { ...process.env, XDG_RUNTIME_DIR: runtime, WLR_BACKENDS: 'headless', WLR_HEADLESS_OUTPUTS: '1',
      WLR_LIBINPUT_NO_DEVICES: '1', SDL_VIDEODRIVER: 'wayland', SDL_AUDIODRIVER: 'dummy', PMJS_NATIVE_ADDON: addon };
    delete env.WAYLAND_DISPLAY; delete env.DISPLAY;
    const child = spawn('cage', ['--', process.execPath, __filename, 'game', temporaryDirectory('pmjs-compositor-')],
      { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '', pid;
    const seen = pattern => new Promise((resolve, reject) => {
      const check = () => { const match = pattern.exec(output); if (match) resolve(match); };
      child.stdout.on('data', check);
      child.stdout.on('close', () => reject(new Error(output)));
      check();
    });
    child.stdout.on('data', data => { output += data; });
    child.stderr.on('data', data => { output += data; });
    pid = Number((await seen(/pid (\d+)/))[1]);
    child.kill('SIGTERM');
    const deadline = Date.now() + 8000;
    const running = () => { try { process.kill(pid, 0); return !/^\d+ \(.*\) Z/.test(fs.readFileSync(`/proc/${pid}/stat`, 'utf8')); } catch { return false; } };
    while (running() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 100));
    const stuck = running();
    if (stuck) process.kill(pid, 'SIGKILL');
    assert.equal(stuck, false, output);
  });
}
