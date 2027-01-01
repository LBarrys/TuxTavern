'use strict';
// tt --sandbox: the bubblewrap command a game runs under. It has no network, sees the system
// read-only, and of the user's files only its own folder and what tt keeps for it; its home is a
// folder of its own.
const fs = require('fs');
const path = require('path');

const SYSTEM = ['/usr', '/bin', '/sbin', '/lib', '/lib32', '/lib64', '/etc', '/opt', '/nix/store', '/gnu/store',
  '/run/current-system', '/run/opengl-driver', '/run/udev', '/sys', '/var/cache/fontconfig'];

const inside = (file, dir) => file === dir || file.startsWith(dir.endsWith('/') ? dir : `${dir}/`);

// The devices of the controllers plugged in now. Not all of /dev/input: that holds the keyboard.
function controllers(devices) {
  const nodes = [];
  for (const line of devices.split('\n')) {
    const handlers = /^H: Handlers=(.*)$/.exec(line);
    if (handlers && /\bjs\d+\b/.test(handlers[1])) nodes.push(...handlers[1].split(/\s+/).filter(n => /^(event|js)\d+$/.test(n)));
  }
  return nodes.map(n => `/dev/input/${n}`);
}

// bwrap's arguments up to the game's own command. HOME, GAME, STORE (the sandbox's home), WRITE and
// READ (more folders the game's runtime needs) are real paths.
function args({ env, home, game, store, write = [], read = [], cwd }) {
  for (const dir of [game, ...write]) if (inside(home, dir)) throw new Error(`cannot sandbox a game whose folder is ${dir}: it holds your home folder`);
  const out = ['--unshare-all', '--die-with-parent', '--new-session'];
  const add = (how, file, to = file) => out.push(how, file, to);
  for (const dir of SYSTEM) add('--ro-bind-try', dir);
  out.push('--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp');
  let dev = [];
  try { dev = fs.readdirSync('/dev').filter(n => n === 'dri' || n === 'snd' || n.startsWith('nvidia')).map(n => `/dev/${n}`); } catch {}
  let inputs = '';
  try { inputs = fs.readFileSync('/proc/bus/input/devices', 'utf8'); } catch {}
  for (const node of [...dev, ...controllers(inputs)]) add('--dev-bind-try', node);
  add('--bind', store, home);
  const runtime = env.XDG_RUNTIME_DIR;
  if (runtime) out.push('--perms', '0700', '--tmpfs', runtime);
  const display = env.WAYLAND_DISPLAY;
  if (display) add('--ro-bind', path.resolve(runtime || '/', display));
  if (runtime) for (const socket of ['pipewire-0', 'pulse']) add('--ro-bind-try', `${runtime}/${socket}`);
  for (const dir of read) if (!SYSTEM.some(s => inside(dir, s))) add('--ro-bind-try', dir);
  for (const dir of [...write, game]) add('--bind', dir);
  for (const name of ['DBUS_SESSION_BUS_ADDRESS', 'SSH_AUTH_SOCK', 'DISPLAY', 'XAUTHORITY']) out.push('--unsetenv', name);
  return [...out, '--chdir', cwd || game, '--'];
}

// The folder of an installed program PREFIX/bin/NAME to show it: PREFIX, or only its bin folder's
// file when PREFIX holds the home folder (~/bin/node).
function prefix(file, home) {
  const real = fs.realpathSync(file), up = path.dirname(path.dirname(real));
  return inside(home, up) ? real : up;
}

module.exports = { args, controllers, prefix };
