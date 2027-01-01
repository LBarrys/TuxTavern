'use strict';
// lib/sandbox.js: what tt --sandbox shows a game. Where bubblewrap works, a command is run in it.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { args, controllers, prefix } = require('../../lib/sandbox.js');

let failed = 0;
function is(desc, got, want) {
  got = JSON.stringify(got);
  want = JSON.stringify(want);
  if (got === want) { console.log('ok sandbox: ' + desc); return; }
  failed++;
  console.log('FAIL sandbox: ' + desc + ' (got ' + got + ', wanted ' + want + ')');
}

is('a controller is shown, the keyboard is not', controllers(
  'N: Name="AT Keyboard"\nH: Handlers=sysrq kbd event3 leds\n\nN: Name="Pad"\nH: Handlers=event12 js0 \n'), ['/dev/input/event12', '/dev/input/js0']);
// Not in /tmp: the sandbox has its own.
const top = fs.realpathSync(fs.mkdtempSync(path.join(fs.existsSync('/var/tmp') ? '/var/tmp' : os.tmpdir(), 'tuxtavern-sandbox-')));
const home = path.join(top, 'home'), game = path.join(home, 'Games/g'), store = path.join(home, 'data/sandbox');
try {
  for (const dir of [game, store, path.join(top, 'run')]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(home, 'secret'), 'mine');
  fs.writeFileSync(path.join(game, 'Game.ini'), 'ini');
  fs.writeFileSync(path.join(top, 'run/wayland-9'), ''); fs.writeFileSync(path.join(top, 'run/bus'), '');
  const env = { XDG_RUNTIME_DIR: path.join(top, 'run'), WAYLAND_DISPLAY: 'wayland-9' };
  for (const dir of [home, top, '/']) {
    let error = '';
    try { args({ env, home, game: dir, store }); } catch (e) { error = e.message; }
    is(`a game folder holding the home folder is refused (${dir === '/' ? dir : path.relative(top, dir) || '..'})`, /holds your home folder/.test(error), true);
  }
  fs.mkdirSync(path.join(home, 'bin')); fs.writeFileSync(path.join(home, 'bin/node'), '');
  is('a program in ~/bin shows only itself', prefix(path.join(home, 'bin/node'), home), path.join(home, 'bin/node'));
  const list = args({ env, home, game, store });
  is('no network, and it ends with tt', ['--unshare-all', '--die-with-parent', '--new-session'].every(a => list.includes(a)) && !list.includes('--share-net'), true);
  const works = spawnSync('bwrap', ['--ro-bind', '/', '/', '--unshare-all', 'true']).status === 0;
  if (works) {
    const script = 'cat "$HOME/secret" 2>&1 | grep -c mine; cat Game.ini; echo; echo save >new; echo kept >"$HOME/kept"; ls "$1"; grep -c : /proc/net/dev; echo x 2>/dev/null >/etc/tt-test || echo read-only';
    const r = spawnSync('bwrap', [...list, '/bin/sh', '-c', script, 'sh', env.XDG_RUNTIME_DIR], { encoding: 'utf8', env: { ...process.env, ...env, HOME: home } });
    is('inside: no file of yours, its own folder, the Wayland socket alone, no network card, a read-only system',
      (r.stdout + r.stderr).trim().split('\n'), ['0', 'ini', 'wayland-9', '1', 'read-only']);
    is('what it saves stays', fs.readFileSync(path.join(game, 'new'), 'utf8'), 'save\n');
    is('its home is its own', [fs.readFileSync(path.join(store, 'kept'), 'utf8'), fs.existsSync(path.join(home, 'kept'))], ['kept\n', false]);
  }
} finally { fs.rmSync(top, { recursive: true, force: true }); }
process.exitCode = failed ? 1 : 0;
