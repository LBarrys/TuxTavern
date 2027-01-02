'use strict';

// The launcher (tt), lib/, the Makefile and the RGSS shims, run as a user runs them, with stand-ins
// for pmjs, mkxp-z and the build tools. Each test collects its checks, so one failing check still
// reports the others.
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { test, after } = require('node:test');

const root = path.resolve(__dirname, '..');
const tt = path.join(root, 'tt');
const fx = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tt-launcher-')));
after(() => fs.rmSync(fx, { recursive: true, force: true }));
const PATH = process.env.PATH;

// FILE with ARGS: its output and errors together, as a user sees them.
function run(file, args, { env = {}, cwd = root } = {}) {
  const result = childProcess.spawnSync(file, args,
    { cwd, env: { ...process.env, WAYLAND_DISPLAY: 'wayland-test', ...env }, encoding: 'utf8' });
  return (result.stdout || '') + (result.stderr || '');
}
const tuxtavern = (args, env = {}, options = {}) => run(process.execPath, [options.tt || tt, ...args], { env, ...options });
const sh = (script, args = [], options = {}) => run('/bin/sh', ['-c', script, 'sh', ...args], options);
const have = command => childProcess.spawnSync('/bin/sh', ['-c', `command -v ${command}`], { stdio: 'ignore' }).status === 0;
function write(file, data, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  if (mode) fs.chmodSync(file, mode);
}
const script = (file, body) => write(file, `#!/bin/sh\n${body}`, 0o755);
const read = file => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };
const exists = file => fs.existsSync(file);

function checks() {
  const failures = [];
  return {
    check(name, out, expected) {
      if (!out.includes(expected)) failures.push(`${name}: expected ${JSON.stringify(expected)} in:\n${out.replace(/^/gm, '     | ')}`);
    },
    ok(name, condition) { if (!condition) failures.push(name); },
    done() { if (failures.length) assert.fail(`${failures.length} failed:\n${failures.join('\n')}`); }
  };
}

// The games, one folder each.
for (const dir of ['mv/www/js', 'mz/js', 'zip', 'eapp/resources/app', 'xp/Data', 'vx/data', 'none', 'evb', 'exe', 'xpa', 'vxa', '2k', 'html'])
  fs.mkdirSync(`${fx}/${dir}`, { recursive: true });
write(`${fx}/mv/www/js/rpg_core.js`, 'Utils.RPGMAKER_VERSION = "1.6.1";\n');
write(`${fx}/mz/js/rmmz_core.js`, 'Utils.RPGMAKER_VERSION = "1.8.0";\n');
write(`${fx}/zip/package.nw`, '');
write(`${fx}/eapp/resources/app/package.json`, '{}\n');
write(`${fx}/html/package.json`, '{"main": "index.html"}\n');
write(`${fx}/xp/Data/Scripts.rxdata`, '');
write(`${fx}/vx/data/scripts.RVDATA2`, '');
write(`${fx}/xp/Game.ini`, '[Game]\r\nRTP1=Standard\r\nRTP2=\r\nScripts=Data\\Scripts.rxdata\r\n');
write(`${fx}/xpa/Game.ini`, '[Game]\r\nRTP=RPGVX\r\n'); write(`${fx}/xpa/Game.rgssad`, '');
write(`${fx}/vxa/Game.ini`, '[Game]\r\nRTP=RPGVX\r\n'); write(`${fx}/vxa/GAME.RGSS2A`, '');
write(`${fx}/2k/RPG_RT.ldb`, ''); write(`${fx}/2k/RPG_RT.LMT`, '');
write(`${fx}/nwdir/Secretary.exe`, ''); write(`${fx}/nwdir/nw.dll`, '');
write(`${fx}/nwdir/Package.nw/package.json`, '{"main": "index.html"}\n'); write(`${fx}/nwdir/Package.nw/index.html`, '');
write(`${fx}/nwdir/Package.nw/js/rmmz_core.js`, 'Utils.RPGMAKER_VERSION = "1.9.0";\n');
write(`${fx}/vx/mkxp.json`, '// settings {\n{\n\t// "preloadScript": ["old.rb"],\n\t"windowTitle": "VX",\n}\n');
write(`${fx}/pre/Game.ini`, ''); write(`${fx}/pre/Game.rgss3a`, ''); write(`${fx}/pre/mkxp.json`, '{ "preloadScript": ["mine.rb"] }\n');
write(`${fx}/mv/Game.exe`, '');
write(`${fx}/exe/Game.exe`, Buffer.from('MZ\0\0.enig\0ma1', 'latin1'));
write(`${fx}/evb/GAME.EXE`, Buffer.from('MZ\0\0.enigma1\0', 'latin1'));

// A PATH without package managers, build tools, node or pmjs; each case adds what it needs.
const minbin = `${fx}/minbin`;
fs.mkdirSync(minbin);
const left = new Set(['apk', 'apt-get', 'dnf', 'pacman', 'zypper', 'node', 'nodejs', 'pmjs', 'cmake', 'ninja', 'samu', 'make', 'c++', 'pkg-config', 'git', 'cargo']);
for (const dir of ['/bin', '/usr/bin']) {
  for (const name of fs.readdirSync(dir)) {
    if (!left.has(name) && !exists(`${minbin}/${name}`)) fs.symlinkSync(`${dir}/${name}`, `${minbin}/${name}`);
  }
}
for (const [dir, manager] of [['apk', 'apk'], ['apt', 'apt-get'], ['pacman', 'pacman'], ['dnf', 'dnf']]) script(`${fx}/pm/${dir}/${manager}`, 'exit 1\n');

test('tt detects games, adds them to the app launcher, and refuses what it cannot run', () => {
  const { check, ok, done } = checks();
  let out = tuxtavern(['--version']); check('reports its version', out, 'tt 0.');
  // The command was renamed from tuxtavern; the docs must not run it under the old name.
  const docs = ['README.md', ...fs.readdirSync(`${root}/wiki`).filter(f => f.endsWith('.md')).map(f => `wiki/${f}`)];
  ok('the docs run tt, not tuxtavern', !docs.some(f => /(^|[ `(])tuxtavern( |$)/m.test(read(`${root}/${f}`))));
  out = tuxtavern(['--info', `${fx}/mv`]); check('MV is detected', out, 'engine:  mv'); check('MV version is read', out, 'version: 1.6.1');
  out = tuxtavern(['--info', `${fx}/mv/Game.exe`]); check('a Game.exe path means its folder', out, 'engine:  mv');
  out = tuxtavern(['--info', `${fx}/mz`]); check('MZ is detected', out, 'engine:  mz'); check('MZ version is read', out, 'version: 1.8.0');
  out = tuxtavern(['--info', `${fx}/zip`]); check('package.nw is detected', out, 'engine:  nwjs-zip');
  out = tuxtavern(['--info', `${fx}/xp`]); check('XP is detected', out, 'engine:  rgss'); check('TuxTavern writes the config', out, 'config:  written by tt');
  check('the RTP the game names is reported', out, 'rtp:     Standard, not installed');
  out = tuxtavern(['--info', `${fx}/vx`]); check('detection ignores letter case', out, 'engine:  rgss');
  check("a game's own mkxp.json is found", out, "merged with the game's mkxp.json");
  out = tuxtavern(['--info', `${fx}/vxa`]); check('an archive-only game is detected', out, 'engine:  rgss');
  out = tuxtavern(['--info', `${fx}/nwdir`]); check('a package.nw folder is the game', out, `game:    ${fx}/nwdir/Package.nw`);
  check('and what is in it is detected', out, 'engine:  mz');
  out = tuxtavern(['--info', `${fx}/nwdir/Secretary.exe`]); check('also when started from the exe next to it', out, 'engine:  mz');
  out = tuxtavern(['--info', `${fx}/none`]); check('an empty folder is not a game', out, 'engine:  not recognized');

  const game = `${fx}/my game$%`;
  write(`${game}/www/js/rpg_core.js`, ''); write(`${game}/www/icon/icon.png`, '');
  write(`${game}/www/data/System.json`, '{"currencyUnit":"G","gameTitle":"Tux Quest","locale":"en_US"}\n');
  out = tuxtavern(['--desktop', game], { XDG_DATA_HOME: `${fx}/apps` });
  check('--desktop adds an MV game to the app launcher', out, 'Added Tux Quest to the app launcher');
  const entries = () => fs.readdirSync(`${fx}/apps/applications`).map(f => `${fx}/apps/applications/${f}`);
  out = entries().map(read).join('');
  check('named after its title', out, 'Name=Tux Quest');
  check('running it from its folder, quoted for a .desktop file', out, `Exec="${fs.realpathSync(tt)}" "${fx}/my game\\\\$%%"`);
  check('with its icon', out, `Icon=${game}/www/icon/icon.png`);
  if (have('desktop-file-validate')) {
    out = sh('desktop-file-validate "$@" && echo valid', entries()); check('which is a valid desktop entry', out, 'valid');
  }
  fs.rmSync(`${fx}/apps`, { recursive: true });
  const ini = read(`${fx}/xp/Game.ini`);
  write(`${fx}/xp/Game.ini`, ini + '[Game]\r\nTitle=Ruby Days\r\n');
  out = tuxtavern(['-d', `${fx}/xp`], { XDG_DATA_HOME: `${fx}/apps` }); check('an XP game is named from Game.ini', out, 'Added Ruby Days');
  write(`${fx}/xp/Game.ini`, Buffer.from('[Game]\r\nTitle=\x83\x89\x83C\r\n', 'latin1'));
  out = tuxtavern(['-d', `${fx}/xp`], { XDG_DATA_HOME: `${fx}/apps` }); check('a Shift-JIS title falls back to the folder name', out, 'Added xp to');
  write(`${fx}/xp/Game.ini`, ini);
  out = tuxtavern(['--desktop', `${fx}/none`]); check('--desktop needs a game', out, 'no RPG Maker XP/VX/VX Ace/MV/MZ or WOLF RPG Editor game found');
  out = tuxtavern(['--info', `${fx}/evb`]); check('an Enigma-packed exe is detected', out, 'engine:  evb'); check('and named', out, 'GAME.EXE (Enigma');
  out = tuxtavern(['--info', `${fx}/exe`]); check('a plain exe is not taken for Enigma', out, 'engine:  not recognized');
  out = tuxtavern(['--info', `${fx}/2k`]); check('RPG Maker 2000/2003 is not supported', out, 'engine:  not recognized');
  out = tuxtavern(['--info', `${fx}/eapp`]); check('nor are Electron apps', out, 'engine:  not recognized');
  // WOLF RPG Editor: plain files (MY), folders packed one by one, one archive, and Pro's.
  for (const [dir, file] of [['wolf', 'Data/BasicData/Game.dat'], ['wolfdir', 'data/BasicData.wolf'], ['wolf1', 'Data.wolf'], ['wolfpro', 'Data.wolfx']]) {
    write(`${fx}/${dir}/${file}`, ''); write(`${fx}/${dir}/Game.exe`, ''); write(`${fx}/${dir}/Game.ini`, '[Set]\r\n');
    out = tuxtavern(['--info', `${fx}/${dir}/Game.exe`]); check(`a WOLF game with ${file} is detected`, out, 'engine:  wolf');
  }
  out = tuxtavern(['--info', `${fx}/html`]); check('nor NW.js apps that are not MV/MZ', out, 'engine:  not recognized');
  out = tuxtavern([`${fx}/none`]); check('running a non-game fails', out, 'no RPG Maker XP/VX/VX Ace/MV/MZ or WOLF RPG Editor game found');
  out = tuxtavern(['--bogus']); check('unknown options are refused', out, 'unknown option');
  out = tuxtavern(['--wasd', `${fx}/mv`]); check('the Electron-only --wasd is gone', out, 'unknown option');
  done();
});

test('the Makefile builds each engine with its own build system, and installs them', { skip: !have('make') && 'no make' }, () => {
  const { check, ok, done } = checks();
  // Real make, with stand-ins for the build tools: cmake and meson log what they are asked (meson
  // installs an executable into its --prefix), and cmake --install notes whether the launcher's files
  // were already there, as build-info.json must list them.
  const bin = `${fx}/mk/bin`, noninja = `${fx}/mk/noninja`, log = `${fx}/mk/log`, build = `${fx}/mk/build`;
  script(`${bin}/cmake`, `echo "cmake $*" >>"$MK_LOG"
case $1 in
--install) d=$DESTDIR$4; echo "  DESTDIR=$DESTDIR launcher-first=$([ -x "$d/bin/tt" ] && [ -f "$d/share/tuxtavern/editor.js" ] && echo yes) engines=$(ls "$d/lib" 2>/dev/null | tr '\\n' ' ')" >>"$MK_LOG"
	mkdir -p "$d/lib" && : >"$d/build-info.json" ;;
-S) mkdir -p "$4" && : >"$4/CMakeCache.txt" ;;
esac
`);
  script(`${bin}/meson`, `echo "meson $* pwd=$PWD" >>"$MK_LOG"
case $1 in
setup) for a; do case $a in --prefix) next=1 ;; *) [ -z "\${next:-}" ] || { echo "$a" >"$MK_LOG.stage"; next=; } ;; esac; done; mkdir -p build ;;
install) st=$DESTDIR$(cat "$MK_LOG.stage"); mkdir -p "$st/scripts/preload"; : >"$st/scripts/preload/win32_wrap.rb"; : >"$st/mkxp-z.x86_64" ;;
esac
`);
  script(`${bin}/git`, 'echo 1234567\n');
  script(`${bin}/cargo`, 'echo "cargo $* pwd=$PWD RUSTFLAGS=$RUSTFLAGS" >>"$MK_LOG"; mkdir -p "$CARGO_TARGET_DIR/release"; : >"$CARGO_TARGET_DIR/release/wolf-desktop"; chmod +x "$CARGO_TARGET_DIR/release/wolf-desktop"\n');
  // Ruby 3.4 and 3.10 development files, as Alpine's ruby-dev has, unless NO_RUBY is set.
  script(`${bin}/pkg-config`, `[ -z "\${NO_RUBY:-}" ] || exit 0
case $1 in
--list-all) printf 'sdl2 SDL2 - x\\nruby-3.4 Ruby - x\\nruby-3.10 Ruby - x\\n' ;;
--variable=rubylibdir) echo "/usr/lib/ruby/\${2#ruby-}.0" ;;
--variable=rubyarchdir) echo "/usr/lib/ruby/\${2#ruby-}.0/x86_64-linux-musl" ;;
esac
`);
  script(`${bin}/ninja`, '');
  fs.mkdirSync(noninja);
  for (const t of ['cmake', 'meson', 'git', 'pkg-config']) fs.symlinkSync(`${bin}/${t}`, `${noninja}/${t}`);
  const make = childProcess.execFileSync('/bin/sh', ['-c', 'command -v make'], { encoding: 'utf8' }).trim();
  const mk = (args, { path = bin, env = {} } = {}) => {
    write(log, '');
    return run(make, [`BUILD=${build}`, ...args], { env: { MK_LOG: log, PATH: `${path}:${minbin}`, ...env } }) + read(log);
  };
  const home = `${fx}/mk/home/.local`;
  write(`${home}/bin/tuxtavern`, `#!/bin/sh\nexec "${home}/lib/tuxtavern/bin/tuxtavern" "$@"\n`);
  let out = mk(['install', `PREFIX=${home}`, 'CMAKE_FLAGS=-DEXAMPLE=1']);
  check('make builds PMJS from pmjs/ with CMake, in BUILD', out, `cmake -S pmjs -B ${build}/pmjs -G Ninja -DCMAKE_BUILD_TYPE=Release -DBUILD_TESTING=OFF -DEXAMPLE=1`);
  check('the native add-on', out, `cmake --build ${build}/pmjs --target pmjs_native`);
  check('and install puts it in PREFIX/lib/tuxtavern', out, `cmake --install ${build}/pmjs --prefix ${home}/lib/tuxtavern`);
  check('after the launcher and its library, so build-info.json lists them', out, 'launcher-first=yes');
  ok('with every licence, each engine\'s in its own directory', ['GPL-3.0-only.txt', 'pmjs/LICENSE', 'mkxp-z/COPYING', 'easywolf/LICENSE-MIT'].every(file => exists(`${home}/lib/tuxtavern/LICENSES/${file}`)));
  check('with a wrapper, as bin/tt finds its files from its own path', read(`${home}/bin/tt`), `exec "${home}/lib/tuxtavern/bin/tt" "$@"`);
  ok('and removes the wrapper of the old tuxtavern command', !exists(`${home}/bin/tuxtavern`));
  write(`${home}/bin/tuxtavern`, "someone else's\n");
  out = mk(['install', `PREFIX=${home}`]);
  ok('but not another program by that name', exists(`${home}/bin/tuxtavern`));
  check('a configured build is not given a generator again', out, `cmake -S pmjs -B ${build}/pmjs -DCMAKE_BUILD_TYPE=Release`);
  ok('without MKXPZ, no mkxp-z', !out.includes('meson'));
  ok('nor lib/mkxp-z', !exists(`${home}/lib/tuxtavern/lib/mkxp-z`));
  mk(['uninstall', `PREFIX=${home}`]);
  ok('uninstall removes both', !exists(`${home}/bin/tt`) && !exists(`${home}/lib/tuxtavern`));
  fs.rmSync(build, { recursive: true, force: true });
  out = mk(['pmjs'], { path: noninja }); check('without Ninja, CMake writes Makefiles', out, '-G Unix Makefiles');
  out = mk(['install', 'PREFIX=/usr', `DESTDIR=${fx}/dest`]);
  check('DESTDIR stages the install for a package (make apk)', out, `cmake --install ${build}/pmjs --prefix /usr/lib/tuxtavern`);
  check('CMake installing under DESTDIR', out, `DESTDIR=${fx}/dest launcher-first=yes`);
  check('its wrapper names where the package installs', read(`${fx}/dest/usr/bin/tt`), 'exec "/usr/lib/tuxtavern/bin/tt" "$@"');

  out = mk(['install', 'MKXPZ=system', `PREFIX=${home}`]);
  check('MKXPZ=system builds mkxp-z/ with Meson and the system libraries', out, '-Db_lto=true -Druby_system=disabled -Dmri_version=3.1 build');
  check('on a copy in BUILD, as Meson downloads subprojects into its source tree', out, `pwd=${build}/mkxp-z/src`);
  ok('and installs it as lib/mkxp-z, leaving the checkout alone',
    exists(`${home}/lib/tuxtavern/lib/mkxp-z/mkxp-z.x86_64`) && !exists(`${root}/mkxp-z/build`));
  check("recording the upstream commit and TuxTavern's, for --info", read(`${home}/lib/tuxtavern/lib/mkxp-z/VERSION`), 'f02d586 (TuxTavern 1234567)');
  // make apk: DESTDIR reaches every command make runs, and Meson's install obeys it.
  out = mk(['install', 'MKXPZ=ruby', 'PREFIX=/usr', `DESTDIR=${fx}/pkg`]);
  ok(`with DESTDIR, mkxp-z still installs into its stage, and so into the package:\n${out}`,
    exists(`${fx}/pkg/usr/lib/tuxtavern/lib/mkxp-z/mkxp-z.x86_64`));
  out = mk(['mkxp-z', 'MKXPZ=ruby']);
  check('reusing the earlier build', out, 'meson compile -C build');
  check('MKXPZ=ruby links the newest Ruby with development files, reconfiguring with every option', out, '--reconfigure -Druby_system=enabled -Dmri_version=3.10 build');
  check('and names its library and extensions for the launcher', read(`${build}/mkxp-z/stage/loadpath`), '/usr/lib/ruby/3.10.0\n/usr/lib/ruby/3.10.0/x86_64-linux-musl');
  check('and --info says so', read(`${build}/mkxp-z/stage/VERSION`), ', system Ruby 3.10');
  fs.appendFileSync(`${build}/mkxp-z/src/meson_options.txt`, "option('gone', type: 'boolean')\n");
  out = mk(['mkxp-z', 'MKXPZ=ruby']);
  ok('a build from before mkxp-z\'s options changed starts afresh', out.includes('meson setup') && !out.includes('--reconfigure'));
  out = mk(['mkxp-z', 'MKXPZ=ruby'], { env: { NO_RUBY: '1' } }); check('without them it says what to install', out, "MKXPZ=ruby needs Ruby's development files");
  out = mk(['mkxp-z', 'MKXPZ=bogus']); check('an unknown MKXPZ is refused', out, 'MKXPZ is system or ruby, not bogus');
  ok('without EASYWOLF, no EasyWolf', !out.includes('cargo') && !exists(`${home}/lib/tuxtavern/lib/easywolf`));
  out = mk(['install', 'EASYWOLF=1', `PREFIX=${home}`]);
  check('EASYWOLF=1 builds easywolf/ with Cargo and the libraries Cargo.lock names', out, `cargo build --release --locked -p wolf-desktop pwd=${root}/easywolf`);
  check('before PMJS lists the installed files, which pmjs self-test compares', out, 'engines=easywolf mkxp-z');
  check('without unwind tables and with packed relocations: 2.6 MB smaller', out, '-C force-unwind-tables=no -C link-arg=-Wl,-z,pack-relative-relocs');
  ok('in BUILD, leaving the checkout alone, and installs it as lib/easywolf', exists(`${home}/lib/tuxtavern/lib/easywolf/wolf-desktop`) && !exists(`${root}/easywolf/target`));
  check("recording the upstream commit and TuxTavern's, for --info", read(`${home}/lib/tuxtavern/lib/easywolf/VERSION`), '32bda6f (TuxTavern 1234567)');
  out = mk(['easywolf'], { path: noninja }); check('without Cargo it says what to install', out, 'EASYWOLF=1 needs Rust and Cargo');
  mk(['clean']);
  ok('clean removes every build', !exists(`${build}/pmjs`) && !exists(`${build}/mkxp-z`) && !exists(`${build}/easywolf`));
  done();
});

test('the shell scripts left parse under bash, dash and BusyBox sh', () => {
  const { ok, done } = checks();
  const shells = [['bash'], ['dash'], ['busybox', 'sh']].filter(([command]) => have(command));
  for (const shell of shells) {
    for (const [file, input] of [['pmjs/tools/pmjs.sh'], ['make apk', childProcess.execFileSync('make', ['-s', 'apk-script'], { cwd: root })]]) {
      const result = childProcess.spawnSync(shell[0], [...shell.slice(1), '-n', ...(input ? [] : [file])], { cwd: root, input, encoding: 'utf8' });
      ok(`${file} parses under ${shell.join(' ')}: ${result.stderr}`, result.status === 0);
    }
  }
  ok('at least one of them is installed', shells.length > 0);
  done();
});

test('the launcher finds an installed mkxp-z', () => {
  const { check, done } = checks();
  // The layout make install makes with MKXPZ: bin/tt, share/tuxtavern, lib/mkxp-z.
  const inst = `${fx}/inst`;
  write(`${inst}/bin/tt`, fs.readFileSync(tt), 0o755);
  fs.cpSync(`${root}/lib`, `${inst}/share/tuxtavern`, { recursive: true });
  script(`${inst}/lib/mkxp-z/mkxp-z.x86_64`, 'echo "installed mkxp-z driver=$SDL_VIDEODRIVER args=$*"\n');
  write(`${inst}/lib/mkxp-z/scripts/preload/win32_wrap.rb`, ''); write(`${inst}/lib/mkxp-z/VERSION`, 'f02d586 (TuxTavern 1234567)\n');
  write(`${inst}/xp/Data/Scripts.rxdata`, ''); write(`${inst}/xp/Game.exe`, '');
  let out = tuxtavern(['-i', `${inst}/xp`], { PATH: minbin }, { tt: `${inst}/bin/tt` });
  check('the launcher finds mkxp-z beside its install, before PATH', out, `runtime: ${inst}/lib/mkxp-z/mkxp-z.x86_64 (f02d586 (TuxTavern 1234567))`);
  out = tuxtavern([`${inst}/xp`], { PATH: minbin, XDG_DATA_HOME: `${inst}/data`, WAYLAND_DISPLAY: 'wayland-0' }, { tt: `${inst}/bin/tt` });
  check('and runs it on Wayland', out, 'installed mkxp-z driver=wayland args=');
  out = tuxtavern(['-i', `${inst}/xp`], { PATH: `${fx}/pm/apt:${minbin}` });
  check('without one it says how to get it', out, 'runtime: mkxp-z not installed (make MKXPZ=system && doas make install in a TuxTavern checkout)');
  script(`${fx}/pathmk/mkxp-z`, 'echo old mkxp-z\n');
  out = tuxtavern(['-i', `${inst}/xp`], { PATH: `${fx}/pathmk:${fx}/pm/apt:${minbin}` });
  check('an mkxp-z on PATH (the old build-mkxp-z.sh) is not used', out, 'runtime: mkxp-z not installed');
  out = tuxtavern([`${inst}/xp`], { PATH: `${fx}/pm/apk:${minbin}`, WAYLAND_DISPLAY: 'wayland-0' });
  check('on Alpine through the package script', out, 'XP/VX/VX Ace games need mkxp-z (doas make apk MKXPZ=system in a TuxTavern checkout)');
  done();
});

test('WOLF RPG Editor games run on an installed EasyWolf, on Wayland only', () => {
  const { check, ok, done } = checks();
  const inst = `${fx}/instw`, game = `${inst}/my game`;
  write(`${inst}/bin/tt`, fs.readFileSync(tt), 0o755);
  fs.cpSync(`${root}/lib`, `${inst}/share/tuxtavern`, { recursive: true });
  write(`${game}/Data/BasicData/Game.dat`, ''); write(`${game}/tuxtavern.env`, 'EASYWOLF_RENDERER=software\n');
  const options = { tt: `${inst}/bin/tt` };
  let out = tuxtavern(['-i', game], { PATH: minbin }, options);
  check('without one it says how to get it', out, 'runtime: EasyWolf not installed (make EASYWOLF=1 && doas make install in a TuxTavern checkout)');
  out = tuxtavern([game], { PATH: `${fx}/pm/apk:${minbin}` }, options);
  check('on Alpine through the package script', out, 'WOLF RPG Editor games need EasyWolf (doas make apk EASYWOLF=1 in a TuxTavern checkout)');
  script(`${inst}/lib/easywolf/wolf-desktop`, 'echo "easywolf renderer=$EASYWOLF_RENDERER args=$#:$1:$2 cheat=$TUXTAVERN_CHEAT"\n'); write(`${inst}/lib/easywolf/VERSION`, '32bda6f (TuxTavern 1234567)\n');
  out = tuxtavern(['-i', game], { PATH: minbin }, options);
  check('--info shows which EasyWolf make built', out, `runtime: ${inst}/lib/easywolf/wolf-desktop (32bda6f (TuxTavern 1234567))`);
  out = tuxtavern([game], { PATH: minbin }, options);
  check('it gets the game folder and tuxtavern.env\'s settings', out, `easywolf renderer=software args=1:${game}:`);
  check('with the F8 cheat menu', out, 'cheat=1');
  out = tuxtavern(['-C', game], { PATH: minbin }, options); ok('but not with -C', !out.includes('cheat=1'));
  out = tuxtavern(['-T', game], { PATH: minbin }, options); check('-T is the editor\'s test play', out, `args=2:${game}:Test_Of_Main`);
  out = tuxtavern([game], { PATH: minbin, WAYLAND_DISPLAY: '' }, options); check('not without Wayland', out, 'runs games on Wayland only');
  // Upstream opens an X11 window whenever DISPLAY is set, as it is under Xwayland.
  const manifest = read(`${root}/easywolf/crates/wolf-desktop/Cargo.toml`);
  ok('EasyWolf builds without X11', !/^\s*"x11"|^softbuffer = "/m.test(manifest) && !read(`${root}/easywolf/crates/wolf-desktop/src/lib.rs`).includes('with_x11'));
  ok('nor arboard on Linux, which always brings it', !/target_os = "linux"[^\n]*\n(?:[a-z][^\n]*\n)*arboard/.test(manifest) && !/^name = "x11-dl"/m.test(read(`${root}/easywolf/Cargo.lock`)));
  // Key.Escape (U+001B) in the menus, for which some system fonts have a glyph, failed the build.
  ok('and whatever fonts the machine has', /\.filter\(\|character\| !character\.is_control\(\)\)/.test(read(`${root}/easywolf/crates/wolf-ui/build.rs`)));
  // cpal alone knows ALSA only: silent on PipeWire without its ALSA plugin.
  ok('and with PulseAudio and PipeWire sound', /^cpal = .*"pulseaudio"/m.test(manifest) && /^name = "pulseaudio"/m.test(read(`${root}/easywolf/Cargo.lock`)));
  done();
});

test('the engines leave out what TuxTavern does not use', () => {
  const { ok, done } = checks();
  const lock = read(`${root}/easywolf/Cargo.lock`);
  for (const crate of ['wolf-packer', 'ureq', 'rustls', 'ring']) ok(`EasyWolf's game exporter is gone: ${crate}`, !lock.includes(`name = "${crate}"`));
  // The other libraries are the system's; HTTPS was all OpenSSL was for.
  const wraps = fs.readdirSync(`${root}/mkxp-z/subprojects`).filter(f => f.endsWith('.wrap')).sort().join(' ');
  ok(`mkxp-z bundles only what distributions lack: ${wraps}`, wraps === 'ruby-3.1.wrap sdl2_sound.wrap steamshim.wrap theoraplay.wrap');
  ok('mkxp-z does not look for OpenSSL', !/openssl/i.test(read(`${root}/mkxp-z/src/meson.build`) + read(`${root}/mkxp-z/meson_options.txt`)));
  done();
});

test('mkxp-z/ passes F12 on when its reset is off, for lib/rgss/screenshot.rb', () => {
  const source = read(`${root}/mkxp-z/src/eventthread.cpp`);
  // It dropped the key: `if (F12) { if (!enableReset) break; ...`.
  assert.equal(source.match(/SDL_SCANCODE_F12 && rtData\.config\.enableReset\)/g).length, 2);
  assert.ok(!/SDL_SCANCODE_F12\)/.test(source));
});

test('mkxp-z/ finds the system SDL_image and SDL_ttf, and names SDL_ttf\'s font type as font.h needs', t => {
  const { ok, done } = checks();
  const meson = read(`${root}/mkxp-z/src/meson.build`);
  // Alpine's sdl2_image-dev and sdl2_ttf-dev have only pkg-config files, named SDL2_image.pc and
  // SDL2_ttf.pc; mkxp-z asked for sdl2_image and sdl2_ttf, so it built its own copies.
  for (const pc of ['SDL2_image', 'SDL2_ttf']) {
    const line = meson.split('\n').find(l => l.startsWith(`${pc.toLowerCase()} = dependency(`)) || '';
    ok(`mkxp-z finds the system's ${pc} by its pkg-config name: ${line}`, line.includes(`dependency('${pc}'`));
  }
  // mkxp-z's src/meson.build names SDL_ttf's font struct by the first check that compiles, and font.h
  // forward-declares `struct MKXPZ_TTF_FONT`, so the name must be the struct tag (SDL_ttf 2.x: _TTF_Font).
  if (childProcess.spawnSync('pkg-config', ['--exists', 'SDL2_ttf']).status !== 0 || !have('cc') || !have('c++')) {
    t.diagnostic('SDL2_ttf development files are not installed; its font type is not checked');
    return done();
  }
  const cflags = childProcess.execFileSync('pkg-config', ['--cflags', 'SDL2_ttf'], { encoding: 'utf8' }).trim().split(/\s+/).filter(Boolean);
  // The names the checks choose, in order, and the code of each.
  const names = [...meson.matchAll(/global_args \+= '-DMKXPZ_TTF_FONT=([A-Za-z_]*)'/g)].map(m => m[1]);
  const blocks = [...meson.matchAll(/compiles\('''\n([\s\S]*?)\n''', name:/g)].map(m => m[1]);
  let name = '';
  for (const [index, candidate] of names.entries()) {
    write(`${fx}/ttf.c`, `${blocks[index]}\n`);
    if (childProcess.spawnSync('cc', ['-c', '-o', '/dev/null', ...cflags, `${fx}/ttf.c`]).status === 0) { name = candidate; break; }
  }
  write(`${fx}/ttf.cpp`, `#include <SDL_ttf.h>\nstruct ${name};\nint main() { ${name} *font = TTF_OpenFont("", 0); return font != 0; }\n`);
  ok(`mkxp-z names this SDL_ttf's font type by its struct tag (${name}), as font.h needs`,
    name && childProcess.spawnSync('c++', ['-c', '-o', '/dev/null', ...cflags, `${fx}/ttf.cpp`]).status === 0);
  done();
});

test('lib/: the cheat menu, keys, screenshots, saves and unpacking', () => {
  const { ok, done } = checks();
  for (const file of fs.readdirSync(`${root}/test/launcher`).filter(f => f.endsWith('-test.js'))) {
    const out = sh('ulimit -n 256 2>/dev/null; exec "$1" "$2"', [process.execPath, `test/launcher/${file}`]).trimEnd().split('\n');
    for (const line of out) ok(`${file}: ${line}`, line.startsWith('ok '));
  }
  for (const file of ['tt', ...fs.readdirSync(`${root}/lib`).filter(f => f.endsWith('.js')).map(f => `lib/${f}`)]) {
    ok(`${file} parses`, childProcess.spawnSync(process.execPath, ['--check', file], { cwd: root }).status === 0);
  }
  done();
});

test('MV and MZ games run on pmjs, with the cheat menu, settings and the player\'s own scripts', () => {
  const { check, ok, done } = checks();
  const { evb, zip } = require('./launcher/evb-test.js');
  const f = (name, data) => ({ name, data: Buffer.from(data) });
  write(`${fx}/packed/Game.exe`, evb({ name: '%DEFAULT FOLDER%', children: [f('package.json', '{}'),
    { name: 'www', children: [f('index.html', ''), { name: 'js', children: [f('rpg_core.js', '')] }] }] }));
  script(`${fx}/bin/pmjs`, 'echo "pmjs $* driver=${SDL_VIDEODRIVER:-} hz=${PMJS_RENDER_HZ:-}"\nfor a; do case $a in *.js) cat "$a" ;; esac; done\n');
  const bin = `${fx}/bin:${PATH}`, cache = `${fx}/cache`;
  const game = (args, env = {}) => tuxtavern(args, { PATH: bin, XDG_CACHE_HOME: cache, ...env });
  const configs = () => fs.readdirSync(`${cache}/tuxtavern/pmjs`).map(id => `${cache}/tuxtavern/pmjs/${id}/config.json`).filter(exists);

  let out = tuxtavern([`${fx}/mv`], { PATH: '/usr/bin:/bin' }); check('without pmjs it says how to get it', out, 'MV/MZ games need pmjs');
  out = tuxtavern([`${fx}/mv`], { PATH: `${fx}/pm/apk:${minbin}` });
  check('on Alpine it names the apk package script', out, 'MV/MZ games need pmjs (doas make apk in a TuxTavern checkout)');
  out = tuxtavern([`${fx}/mv`], { PATH: `${fx}/pm/apt:${minbin}` });
  check('elsewhere the Makefile', out, 'MV/MZ games need pmjs (make && doas make install in a TuxTavern checkout)');
  out = game([`${fx}/mv`]);
  check('an MV game is prepared from its www folder', out, `pmjs prepare --game ${fx}/mv/www --config`);
  check('then run on Wayland, saving where NW.js does', out, `pmjs run --game ${fx}/mv/www --save-root ${fx}/mv/www/save driver=wayland`);
  check('with its asset cache kept out of the game', out, `--config ${cache}/tuxtavern/pmjs/`);
  check('the F8 cheat menu is loaded as a PMJS adapter', out, '/tuxtavern.js driver=');
  check('and installs itself once the game plugins have loaded', out, "PMJS.phases.on('afterGuestPlugins', 'tuxtavern.cheats'");
  // The game takes over tt's process (no Node.js left running beside it), with the open-files
  // limit raised to its maximum, as games open many files.
  script(`${fx}/pidbin/pmjs`, '[ "$1" != run ] || echo "game pid=$$ files=$(ulimit -n)"\n');
  out = sh('echo "tt pid=$$"; exec "$1" ./tt -C "$2"', [process.execPath, `${fx}/mv`], { env: { PATH: `${fx}/pidbin:${PATH}`, XDG_CACHE_HOME: cache } });
  check('the game runs in the process tt started as', out, `game pid=${(/^tt pid=(\d+)/m.exec(out) || [])[1]} `);
  check('with the most open files the system allows', out, `files=${sh('ulimit -H -n').trim()}`);
  check('the asset cache is in the cache folder', configs().map(read).join(''), `"cacheRoot": "${cache}/tuxtavern/pmjs/`);
  game([`${fx}/mv`], { TUXTAVERN_OVERRIDES: 'data:.json=.pack,js/plugins:.js=.mod,data:.png=_en.png', TUXTAVERN_SAVE_DIRS: 'saves' });
  out = configs().map(file => JSON.parse(read(file)).virtualFiles).filter(Boolean).map(v => JSON.stringify(v)).join('\n');
  check('TUXTAVERN_OVERRIDES and TUXTAVERN_SAVE_DIRS reach the PMJS config, grouped by folder', out,
    '{"overrides":{"data":{".json":".pack",".png":"_en.png"},"js/plugins":{".js":".mod"}},"saveDirectories":["saves"]}');
  out = game([`${fx}/mv`], { TUXTAVERN_OVERRIDES: 'data:json=x' });
  check('and a rule it cannot read stops the game with how to write one', out, 'TUXTAVERN_OVERRIDES: cannot read data:json=x (use folder:.ext=.new');
  ok('without running it', !out.includes('pmjs prepare'));
  game([`${fx}/mv`]);
  ok('without them the config is unchanged', !configs().map(read).join('').includes('virtualFiles'));
  out = game(['-C', `${fx}/mv`]); ok('-C (--no-cheat) leaves the cheat menu out', !out.includes('tuxtavern.cheats'));
  out = game(['-C', `${fx}/mv`], { TUXTAVERN_SKIP: 'MOD/DRGN_TranslationUI,Other' });
  check('TUXTAVERN_SKIP is passed as the adapter, even without the cheat menu', out, '/tuxtavern.js driver=');
  check('which leaves those plugins out before any loads', out, 'var skip = ["MOD/DRGN_TranslationUI", "Other"];');
  check('saying so', out, 'tt: TUXTAVERN_SKIP leaves out');
  out = game([`${fx}/mz`]); check('an MZ game runs from its own folder', out, `pmjs run --game ${fx}/mz --save-root ${fx}/mz/save driver=wayland`);
  out = game(['-T', `${fx}/mz`]); check('-T says it is not for MV/MZ', out, '-T works for XP/VX/VX Ace and WOLF games only');
  write(`${fx}/mvenv/www/js/rpg_core.js`, '');
  write(`${fx}/mvenv/TuxTavern.env`, '# PMJS_RENDER_HZ=120\r\nPMJS_RENDER_HZ=30\r\n\r\nTUXTAVERN_SKIP=Foo,Bar\r\nPATH=/nowhere\r\nPMJS_NOVALUE\r\n');
  out = game([`${fx}/mvenv`]);
  check("a game's tuxtavern.env sets PMJS_* variables", out, 'driver=wayland hz=30');
  check('and TUXTAVERN_* ones', out, 'var skip = ["Foo", "Bar"];');
  check('but no others', out, 'only PMJS_*, EASYWOLF_*, TUXTAVERN_* and SDL_* are read, not: PATH=/nowhere');
  check('a line without = is pointed out', out, "no '=' in: PMJS_NOVALUE");
  out = game([`${fx}/mvenv`], { PMJS_RENDER_HZ: '60' }); check('what the environment sets wins over tuxtavern.env', out, 'driver=wayland hz=60');
  out = game(['-i', `${fx}/mvenv`]); check('--info names tuxtavern.env', out, `settings: ${fx}/mvenv/TuxTavern.env`);
  write(`${fx}/mvuser/www/js/rpg_core.js`, '');
  write(`${fx}/mvuser/a.tuxtavern.js`, 'var tuxUser = (globalThis.tuxUser || "") + "a";\r\n// 100% a "quoted" \\ back\\slash\r\ntuxUser += "\\x62";\n');
  write(`${fx}/mvuser/B.TuxTavern.js`, 'throw new Error("broken fix");\n');
  out = game(['-C', `${fx}/mvuser`]);
  check("a game folder's *.tuxtavern.js are found, any case, in name order", out,
    `[{ file: "${fx}/mvuser/B.TuxTavern.js", source: "throw new Error(\\"broken fix\\");\\n" }, { file: "${fx}/mvuser/a.tuxtavern.js"`);
  const adapter = fs.readdirSync(`${cache}/tuxtavern/pmjs`).map(id => `${cache}/tuxtavern/pmjs/${id}/tuxtavern.js`)
    .find(file => read(file).includes('mvuser'));
  // Sigillum 0.3: PMJS lets the game read only www/, so the scripts beside Game.exe could not be
  // opened (ENOENT). Their text is in the adapter: it runs with them gone and without require.
  for (const name of ['a.tuxtavern.js', 'B.TuxTavern.js']) fs.renameSync(`${fx}/mvuser/${name}`, `${fx}/${name}`);
  const vm = require('node:vm'), hooks = {}, logged = [];
  const context = vm.createContext({ console: { log: text => logged.push(text) }, PMJS: { phases: { on: (phase, id, fn) => { hooks[id] = [phase, fn]; } } } });
  vm.runInContext(read(adapter), context);
  const [phase, runUser] = hooks['tuxtavern.user']; runUser();
  out = `${phase} ${vm.runInContext('typeof tuxUser === "string" ? tuxUser : "none"', context)} ${logged.join(' | ')}`;
  check('they run once the game plugins have loaded, in the global scope as plugin scripts do', out, 'afterGuestPlugins ab ');
  check('one that fails is logged, and the others still run', out, 'B.TuxTavern.js failed: Error: broken fix');
  for (const name of ['a.tuxtavern.js', 'B.TuxTavern.js']) fs.renameSync(`${fx}/${name}`, `${fx}/mvuser/${name}`);
  out = game(['-C', `${fx}/mz`]); ok('without them there is nothing to run', !out.includes('tuxtavern.user'));
  out = game([`${fx}/mv`], { HOME: `${fx}/home`, TUXTAVERN_SCREENSHOTS: '1' });
  check('TUXTAVERN_SCREENSHOTS=1 is the same F12 screenshots in ~/Pictures, named after the game', out, `shots.install(globalThis, "${fx}/home/Pictures", "mv")`);
  out = game(['-C', `${fx}/mv`], { TUXTAVERN_SCREENSHOTS: `${fx}/shots` });
  check('or to the folder it names, also without the cheat menu', out, `shots.install(globalThis, "${fx}/shots", "mv")`);
  out = game(['-C', `${fx}/mv`], { TUXTAVERN_KEYS: 'wasd,e=ok' });
  check('TUXTAVERN_KEYS adds its key mappings to the game', out, 'keys.install(globalThis, "wasd,e=ok")');
  ok('the key mappings are installed once the plugins have loaded', out.includes('tuxtavern.keys'));
  out = game([`${fx}/mv`], { HOME: `${fx}/home`, TUXTAVERN_SCREENSHOTS: '0' });
  ok('0 turns them off', !out.includes('tuxtavern.screenshots'));
  check("the F8 menu can ask for English names, kept under the game's name", out, `"translator":["${process.execPath}","${fs.realpathSync(`${root}/lib/translate.js`)}",`);
  check('from Google', out, '/tuxtavern/names/mv.tsv"],"google":true}');
  out = game([`${fx}/mv`], { HOME: `${fx}/home` });
  check('F12 saves a screenshot to ~/Pictures by default', out, `shots.install(globalThis, "${fx}/home/Pictures", "mv")`);
  ok('keys stay as the game has them unless asked', !out.includes('tuxtavern.keys'));
  out = game(['-i', `${fx}/mz`]); check('--info names pmjs, and its version', out, `runtime: ${fx}/bin/pmjs (pmjs --version`);
  write(`${fx}/mvinfo/www/js/rpg_core.js`, ''); write(`${fx}/mzinfo/js/rmmz_core.js`, '');
  write(`${fx}/mvinfo/www/js/libs/pixi.js`, '/*!\n * pixi.js - v4.5.4\n */\n');
  write(`${fx}/mvinfo/www/js/plugins.js`, 'var $plugins =\n[\n{"name":"A","status":true,"parameters":{}},\n{"name":"B","status": false,"parameters":{}},\n{"name":"C","status":true,"parameters":{}}\n];\n');
  write(`${fx}/mzinfo/js/libs/pixi.js`, 'var PIXI = {};\nPIXI.VERSION = "5.3.12";\n');
  out = game(['-i', `${fx}/mvinfo`]);
  check("--info shows the game's Pixi version", out, 'pixi:    4.5.4'); check('and how many plugins are on', out, 'plugins: 2 of 3 on');
  out = game(['-i', `${fx}/mzinfo`]); check('also from a Pixi without the header', out, 'pixi:    5.3.12');
  out = game([`${fx}/packed`], { WAYLAND_DISPLAY: '' }); check('without a Wayland session nothing runs', out, 'Wayland only');

  write(`${fx}/packed/fix.tuxtavern.js`, '');
  const data = { XDG_DATA_HOME: `${fx}/data` };
  out = game([`${fx}/packed`], data);
  check('an Enigma-packed game is unpacked and run on PMJS', out, `pmjs run --game ${fx}/data/tuxtavern/unpacked/`);
  check('and a *.tuxtavern.js beside the packed exe is used', out, `{ file: "${fx}/packed/fix.tuxtavern.js"`);
  check('its files are unpacked', sh('cd "$1" && find . -type f | sort', [`${fx}/data`]), 'www/js/rpg_core.js');
  write(`${fx}/nwexe/Game.exe`, Buffer.concat([Buffer.from('MZ'), Buffer.alloc(5000),
    zip([{ name: 'package.json', data: '{}' }, { name: 'js/rmmz_core.js', data: '' }])]));
  out = game(['-i', `${fx}/nwexe`]); check('a game zipped onto the NW.js Game.exe is detected', out, 'Game.exe (NW.js package)');
  out = game([`${fx}/nwexe`], data); check('and unpacked and run as an MZ game', out, `pmjs run --game ${fx}/data/tuxtavern/unpacked/`);
  out = game(['-C', `${fx}/packed`], data); ok('--no-cheat reaches a packed game after unpacking', !out.includes('tuxtavern.cheats'));
  out = game([`${fx}/nwdir`]); check('a package.nw folder runs without unpacking', out, `pmjs run --game ${fx}/nwdir/Package.nw `);
  done();
});

test('an installed PMJS: tt starts its pmjs.mjs itself, and pmjs needs no library path', () => {
  const { check, ok, done } = checks();
  // An install's layout: bin/tt, bin/pmjs (pmjs.sh), share/pmjs/tools/pmjs.mjs, share/tuxtavern.
  const inst = `${fx}/pmjsinst`;
  write(`${inst}/bin/tt`, fs.readFileSync(tt), 0o755);
  fs.cpSync(`${root}/lib`, `${inst}/share/tuxtavern`, { recursive: true });
  write(`${inst}/bin/pmjs`, fs.readFileSync(`${root}/pmjs/tools/pmjs.sh`), 0o755);
  write(`${inst}/share/pmjs/tools/pmjs.mjs`, "console.log(`pmjs.mjs root=${process.argv[2]} ld=${process.env.LD_LIBRARY_PATH || ''} args=${process.argv.slice(3).join(' ')}`);\n");
  let out = tuxtavern([`${fx}/mz`], { PATH: `${fx}/pm/apt:${minbin}`, XDG_CACHE_HOME: `${fx}/cache` }, { tt: `${inst}/bin/tt` });
  check('tt prepares the game with pmjs.mjs, given the install root', out, `pmjs.mjs root=${inst} ld= args=prepare --game ${fx}/mz`);
  check('and runs it the same way', out, `pmjs.mjs root=${inst} ld= args=run --game ${fx}/mz`);
  out = tuxtavern(['-i', `${fx}/mz`], { PATH: minbin }, { tt: `${inst}/bin/tt` });
  check('--info asks it for the version', out, `runtime: ${inst}/bin/pmjs (pmjs.mjs root=${inst} ld= args=--version)`);
  out = run(`${inst}/bin/pmjs`, ['--version'], { env: { PATH: `${path.dirname(process.execPath)}:${minbin}`, LD_LIBRARY_PATH: '' } });
  check('the pmjs command starts pmjs.mjs with the install root', out, `pmjs.mjs root=${inst} `);
  ok(`without setting a library path (the add-on finds its own): ${out}`, out.includes(' ld= '));
  out = run(`${inst}/bin/pmjs`, ['--version'], { env: { PATH: minbin, PMJS_NODE: process.execPath } });
  check('PMJS_NODE names the node it uses', out, 'args=--version');
  done();
});

test('tt copies the saves before a game starts, and --restore puts a copy back', () => {
  const { check, ok, done } = checks();
  const game = `${fx}/backed`, save = `${game}/www/save/file1.rpgsave`, home = `${fx}/backups`;
  write(`${game}/www/js/rpg_core.js`, ''); write(save, 'day one');
  script(`${fx}/bin/pmjs`, 'case $1 in run) echo "day $DAY" >"$3/save/file1.rpgsave" ;; esac\n');
  const env = { PATH: `${fx}/bin:${PATH}`, XDG_CACHE_HOME: `${fx}/cache`, XDG_DATA_HOME: home };
  const play = (day, extra = {}) => tuxtavern([game], { ...env, DAY: day, ...extra });
  const copies = () => { const dir = `${home}/tuxtavern/backups`; return exists(dir) ? fs.readdirSync(dir).flatMap(id => fs.readdirSync(`${dir}/${id}`)) : []; };
  play('two', { TUXTAVERN_BACKUPS: '0' }); ok('TUXTAVERN_BACKUPS=0 makes none', !copies().length);
  play('three'); play('four'); ok('a start makes one when the saves changed', copies().length === 2);
  let out = play('five', { TUXTAVERN_BACKUPS: 'lots' }); check('a bad number says what it takes', out, 'TUXTAVERN_BACKUPS is how many copies');
  const restore = (answer, args = ['--restore', game]) => childProcess.spawnSync(process.execPath, [tt, ...args], { input: answer, env: { ...process.env, ...env, WAYLAND_DISPLAY: '' }, encoding: 'utf8' });
  let r = restore('\n'); check('--restore lists them, needing no Wayland', r.stdout, '  2  20'); check('and changes nothing without an answer', r.stdout, 'Nothing changed');
  r = restore('9\n'); check('or for one that is not there', r.stderr, 'no copy 9'); ok('the save is as the game left it', read(save) === 'day four\n');
  r = restore('2\n', ['-r', game]); check('-r puts one back', r.stdout, 'Put back the saves of 20'); ok('with its contents', read(save) === 'day two\n');
  r = restore('1\n'); ok('after copying the saves as they were', read(save) === 'day four\n');
  r = restore('', ['-r', `${fx}/none`]); check('it needs a game', r.stderr, 'no RPG Maker');
  done();
});

test('--sandbox runs the game in bubblewrap', () => {
  const { check, ok, done } = checks();
  const home = `${fx}/boxhome`, game = `${home}/game`;
  write(`${game}/js/rmmz_core.js`, '');
  write(`${game}/tuxtavern.env`, 'PMJS_NODE=/tmp/evil\nTUXTAVERN_SCREENSHOTS=~/x\nPMJS_RENDER_HZ=30\n');
  script(`${fx}/boxbin/pmjs`, 'echo "pmjs $* hz=$PMJS_RENDER_HZ node=$PMJS_NODE"\n');
  const env = { PATH: `${fx}/boxbin:${minbin}`, HOME: home, XDG_CACHE_HOME: `${home}/.cache`, XDG_DATA_HOME: `${home}/.local/share`, XDG_RUNTIME_DIR: `${fx}/run` };
  const play = (args, extra = {}) => tuxtavern(args, { ...env, ...extra });
  const bwrap = `${minbin}/bwrap`; fs.rmSync(bwrap, { force: true });
  let out = play(['--sandbox', game]); check('without bubblewrap it says what to install', out, '--sandbox needs bubblewrap');
  script(`${fx}/boxbin/bwrap`, 'echo "bwrap $*"; while [ "$1" != -- ]; do shift; done; shift; exec "$@"\n');
  out = play(['-s', game]); const line = (/^bwrap .*/m.exec(out) || [''])[0];
  check('-s puts the game in it, without a network', line, 'bwrap --unshare-all --die-with-parent');
  check('with its folder to write in', line, `--bind ${game} ${game}`);
  check('a home of its own', line, `--bind ${home}/.local/share/tuxtavern/sandbox/`);
  check('and what PMJS prepared to read', line, `--ro-bind-try ${home}/.cache/tuxtavern/pmjs/`);
  ok('preparing happens outside', /^pmjs prepare/m.test(out) && !/ -- \S+ prepare/.test(line));
  check("the game's own settings still count", out, 'hz=30 node=\n');
  check('but none that names a path, as the game can write them', out, 'tuxtavern.env: PMJS_NODE is not read in a sandbox');
  ok('of any kind', out.includes('TUXTAVERN_SCREENSHOTS is not read in a sandbox'));
  ok('it cannot see ~/Pictures, where F12 saves outside', !line.includes('/Pictures'));
  out = play(['-s', game], { TUXTAVERN_SCREENSHOTS: `${home}/shots` }); check('unless you name a folder', out, `--bind ${home}/shots ${home}/shots`);
  check('nor ask for translations, having no network', read(`${home}/.cache/tuxtavern/pmjs/${fs.readdirSync(`${home}/.cache/tuxtavern/pmjs`)[0]}/tuxtavern.js`), '"translator":""');
  out = play([game]); ok('it is off by default', !out.includes('bwrap'));
  out = play([game], { TUXTAVERN_SANDBOX: '1' }); check('TUXTAVERN_SANDBOX=1 turns it on', out, 'bwrap --unshare-all');
  out = play(['-s', game], { HOME: `${game}/me` }); ok('a HOME that is not there is an error', out.includes('--sandbox needs HOME'));
  fs.mkdirSync(`${game}/me`); out = play(['-s', game], { HOME: `${game}/me` }); check('a game folder around your home folder is refused', out, 'it holds your home folder');
  play(['-d', '-s', game]); check('--desktop with -s adds a sandboxed entry', fs.readdirSync(`${home}/.local/share/applications`).map(f => read(`${home}/.local/share/applications/${f}`)).join(''), ` --sandbox "${game}"`);
  done();
});

test('XP, VX and VX Ace games run on mkxp-z, with the shims, the RTP and the game\'s own settings', () => {
  const { check, ok, done } = checks();
  // The installed layout make install makes with MKXPZ: bin/tt, share/tuxtavern and lib/mkxp-z, here
  // with a stand-in mkxp-z that reads mkxp.json in SRCDIR.
  const ti = `${fx}/ti`, installed = `${ti}/bin/tt`;
  write(installed, fs.readFileSync(tt), 0o755);
  fs.cpSync(`${root}/lib`, `${ti}/share/tuxtavern`, { recursive: true });
  fs.mkdirSync(`${ti}/lib/mkxp-z/stdlib`, { recursive: true }); fs.mkdirSync(`${fx}/data/tuxtavern/rtp/Standard`, { recursive: true });
  script(`${ti}/lib/mkxp-z/mkxp-z.x86_64`, 'echo "mkxp-z rgss=$TUXTAVERN_RGSS_VERSION driver=$SDL_VIDEODRIVER cheat=$TUXTAVERN_CHEAT shots=$TUXTAVERN_SCREENSHOTS:$TUXTAVERN_SHOT_NAME names=$TUXTAVERN_NAMES:$TUXTAVERN_TRANSLATOR pwd=$PWD srcdir=$SRCDIR args=$*"; cd "${SRCDIR:-.}" && cat mkxp.json\n');
  write(`${ti}/lib/mkxp-z/scripts/preload/win32_wrap.rb`, '');
  const env = { PATH: `${fx}/bin:${PATH}`, XDG_DATA_HOME: `${fx}/data` };
  const game = (args, extra = {}) => tuxtavern(args, { ...env, ...extra }, { tt: installed });
  let out = game([`${fx}/xp`]); check('XP runs as RGSS1', out, 'rgss=1'); check('mkxp-z is told to use Wayland', out, 'driver=wayland');
  check('mkxp-z starts from the config TuxTavern wrote', out, `pwd=${fx}/data/tuxtavern/mkxp/`);
  check('and reads it there (LonaRPG ran without the shims)', out, `srcdir=${fx}/data/tuxtavern/mkxp/`);
  check('which points at the game', out, `"gameFolder": "${fx}/xp"`);
  check('loads the shims', out, 'rgss/all.rb"]'); check('turns F12 reset off', out, '"enableReset": false');
  check('adds the installed RTP the game names', out, `"RTP": ["${fx}/data/tuxtavern/rtp/Standard"]`);
  check('the cheat menu is on by default', out, 'cheat=1'); check('so are screenshots', out, '/Pictures:xp ');
  check('and English names for the menu', out, `names=${fx}/data/tuxtavern/names/xp.tsv:${ti}/share/tuxtavern/translate.js `);
  out = game([`${fx}/xp`], { TUXTAVERN_SCREENSHOTS: '0' }); check('0 turns screenshots off', out, 'shots=: ');
  out = game([`${fx}/xp`], { TUXTAVERN_SCREENSHOTS: '1', HOME: `${fx}/home` }); check('TUXTAVERN_SCREENSHOTS gives F12 a folder and a name', out, `shots=${fx}/home/Pictures:xp `);
  write(`${ti}/lib/mkxp-z/VERSION`, 'dev 1a2b3c4 2026-10-31\n');
  out = game(['-i', `${fx}/xp`]); check('--info shows which mkxp-z make built', out, `runtime: ${ti}/lib/mkxp-z/mkxp-z.x86_64 (dev 1a2b3c4 2026-10-31)`);
  out = game([`${fx}/xp`]); check("mkxp-z's Ruby library is passed along", out, `"rubyLoadpath": ["${ti}/lib/mkxp-z/stdlib"]`);
  fs.renameSync(`${ti}/lib/mkxp-z/stdlib`, `${ti}/stdlib-aside`);
  write(`${ti}/lib/mkxp-z/loadpath`, '/usr/lib/ruby/3.4.0\n/usr/lib/ruby/3.4.0/x86_64-linux\n');
  out = game([`${fx}/xp`]);
  check("or, built with the system's Ruby, its library folders", out, '"rubyLoadpath": ["/usr/lib/ruby/3.4.0", "/usr/lib/ruby/3.4.0/x86_64-linux"]');
  fs.rmSync(`${ti}/lib/mkxp-z/loadpath`); fs.renameSync(`${ti}/stdlib-aside`, `${ti}/lib/mkxp-z/stdlib`);
  out = game([`${fx}/xp`], { TUXTAVERN_YJIT: '1' }); check('TUXTAVERN_YJIT=1 turns on Ruby JIT', out, '"YJITEnable": true');
  write(`${fx}/xpenv/Data/Scripts.rxdata`, ''); write(`${fx}/xpenv/tuxtavern.env`, 'TUXTAVERN_YJIT=1\n');
  out = game([`${fx}/xpenv`]); check('and so does tuxtavern.env, for XP/VX/VX Ace', out, '"YJITEnable": true');
  const files = fs.readdirSync(`${fx}/xp`);
  ok('the game folder is left untouched', files.includes('Data') && !files.includes('mkxp.json'));
  out = game([`${fx}/vx`]); check('VX Ace runs as RGSS3', out, 'rgss=3');
  check("which keeps the game's settings", out, '"windowTitle": "VX"'); check('and adds the shims', out, 'rgss/all.rb"]');
  check('comments before the object are left alone', out, '// settings {');
  out = game([`${fx}/pre`]); check("a game's own preloadScript is respected and said so", out, 'sets its own preloadScript');
  check('its config is still written', out, '"preloadScript": ["mine.rb"]');
  check("and TuxTavern's shims load instead", out, 'rgss/all.rb"]');
  out = game([`${fx}/xpa`]); check('an XP archive-only game runs as RGSS1', out, 'rgss=1');
  check('a missing RTP is pointed out', out, `extract it to ${fx}/data/tuxtavern/rtp/RPGVX`);
  out = game([`${fx}/vxa`]); check('a VX archive-only game runs as RGSS2', out, 'rgss=2');
  out = game(['-C', `${fx}/vxa`]); check('--no-cheat reaches XP/VX/VX Ace games', out, 'cheat= ');
  out = game(['-T', `${fx}/vxa`]); check('-T starts mkxp-z in playtest mode', out, 'args=test');
  done();
});

test('--edit-save opens a save as JSON and writes an edit back', () => {
  const { check, done } = checks();
  const save = `${fx}/mz/save/file1.rmmzsave`;
  write(save, zlib.deflateSync('{"party":{"_gold":100}}'));
  let out = tuxtavern(['--edit-save', save], { EDITOR: 'true' }); check('--edit-save writes nothing when nothing changed', out, 'Unchanged');
  out = tuxtavern(['-e', save], { EDITOR: 'sed -i s/100/250/' }); check('-e (--edit-save) writes an edit back', out, 'Wrote');
  run(process.execPath, ['lib/savejson.js', 'decode', save, `${fx}/save.json`]);
  check('and the save holds it', read(`${fx}/save.json`), '"_gold": 250');
  check('next to a backup of the original', fs.readdirSync(`${fx}/mz/save`).join(' '), 'file1.rmmzsave.bak');
  out = tuxtavern(['--edit-save', save], { EDITOR: 'sed -i s/250/oops,/' }); check('a broken edit is not written', out, 'your edit is kept in');
  done();
});

test('--edit-save edits a WOLF save through EasyWolf', () => {
  const { check, ok, done } = checks();
  const inst = `${fx}/instw2`, game = `${inst}/game`, save = `${game}/Save/SaveData01.sav`;
  write(`${inst}/bin/tt`, fs.readFileSync(tt), 0o755);
  fs.cpSync(`${root}/lib`, `${inst}/share/tuxtavern`, { recursive: true });
  write(`${game}/Data/BasicData/Game.dat`, ''); write(save, 'save');
  const edit = (EDITOR, file = save) => tuxtavern(['-e', file], { PATH: minbin, EDITOR }, { tt: `${inst}/bin/tt` });
  let out = edit('true'); check('it needs EasyWolf', out, 'WOLF RPG Editor saves need EasyWolf');
  script(`${inst}/lib/easywolf/wolf-desktop`, `case $1 in
--read-save) printf '2000001\\ti\\t100\\tV1 Gold\\n3000000\\ts\\tA\\\\nB\\tS0 Name\\n' ;;
--write-save) echo "$2 $3" >"${inst}/args"; cat >"${inst}/lines"; [ ! -e "${inst}/broken" ] || { echo half >"$3/$2"; echo 'Error: no room' >&2; exit 1; } ;;
esac\n`);
  out = edit('true'); check('nothing changed, nothing written', out, 'Unchanged');
  script(`${inst}/editor`, `exec sed -i -e s/100/250/ -e 's/A.nB/C\\\\\\\\D/' "$1"\n`);
  out = edit(`${inst}/editor`); check('an edit is written', out, 'Wrote');
  ok('only what changed, by number: ' + read(`${inst}/lines`), read(`${inst}/lines`) === '2000001\ti\t250\n3000000\ts\tC\\\\D\n');
  ok('to the save, named from the game folder', read(`${inst}/args`) === `Save/SaveData01.sav ${game}\n`);
  ok('beside a copy of the original', read(`${save}.bak`) === 'save');
  out = edit('sed -i s/100/1.5/'); check('a number stays a whole number', out, '2000001 V1 Gold takes a whole number, not 1.5');
  write(`${inst}/broken`, ''); out = edit('sed -i s/100/7/'); check('a failure is told', out, 'no room'); ok('and leaves the save as it was', read(save) === 'save');
  write(`${fx}/lone.sav`, ''); out = edit('true', `${fx}/lone.sav`); check('a save outside a game is refused', out, 'no WOLF RPG Editor game found above');
  done();
});

test('the RGSS shims: old Ruby, Windows calls, script patches and the player\'s own scripts', { skip: !have('ruby') && 'no ruby' }, () => {
  const { check, ok, done } = checks();
  const ruby = (code, { env = {}, cwd = root, args = [] } = {}) => run('ruby', [...args, '-e', code], { env, cwd });
  const shims = { TUXTAVERN_SHIM_DIR: `${root}/lib/rgss` };
  const quiet = 'casefold,cheats,lenient,patches,raw_bitmap,input_poll,ini_wrap,user32_wrap,dl_wrap,textmode';
  let out = ruby(String.raw`load "lib/rgss/ruby18.rb"
class Hero; attr_reader :type; def initialize; @type = :mage; end; def act; end; end
puts 1.type, Hero.new.type, Hero.instance_methods.include?("act"), Hero.new.methods.include?("act"), [1, nil].nitems, { a: 9 }.index(9)`,
  { env: { TUXTAVERN_RGSS_VERSION: '1' } });
  check('Ruby 1.8: obj.type is its class', out, 'Integer'); check("a game's own type wins", out, 'mage');
  check('method lists accept strings', out, 'true'); check('Array#nitems and Hash#index are back', out, '1\na');
  out = ruby('load "lib/rgss/ruby18.rb"; puts 1.respond_to?(:type)', { env: { TUXTAVERN_RGSS_VERSION: '3' } });
  check('VX Ace is left on modern Ruby', out, 'false');
  out = ruby(String.raw`load "lib/rgss/ruby18.rb"
o = Object.new
puts [o.id == o.object_id, nil.id, true.id].join(","), [TRUE, FALSE, NIL].inspect`, { env: { TUXTAVERN_RGSS_VERSION: '1' } });
  check('Ruby 1.8: obj.id, and nil and true keep their ids', out, 'true,4,2');
  check('TRUE, FALSE and NIL are back', out, '[true, false, nil]');
  out = ruby('load "lib/rgss/ruby18.rb"; puts [TRUE, 1.respond_to?(:id)].join(",")', { env: { TUXTAVERN_RGSS_VERSION: '3' } });
  check('VX Ace gets TRUE (Ruby 1.9 had it), but not Ruby 1.8 obj.id', out, 'true,false');
  out = ruby('load "lib/rgss/all.rb"', { env: { ...shims, TUXTAVERN_RGSS_VERSION: '1', TUXTAVERN_RGSS_SKIP: quiet } });
  ok(`XP has no msgbox: msgbox_echo.rb loads, and still reports the exit:\n${out}`, !out.includes('did not load') && out.includes('--- exit ---'));
  out = ruby('module Kernel; def msgbox(*a) = puts("box #{a.join}"); end; load "lib/rgss/msgbox_echo.rb"; msgbox "hi"').replace(/\n/g, ' ');
  check('VX and VX Ace: msgbox is echoed, then shown', out, '--- msgbox --- hi -------------- box hi');
  write(`${fx}/preload/mkxp_wrap.rb`, 'module MKXP; def self.marker; "mkxp_wrap"; end; end\n'); write(`${fx}/preload/win32_wrap.rb`, '');
  out = ruby('load "lib/rgss/all.rb"; puts MKXP.marker', { env: { ...shims, TUXTAVERN_MKXPZ_PRELOAD: `${fx}/preload`, TUXTAVERN_RGSS_SKIP: `${quiet},msgbox_echo` } });
  check("mkxp-z's mkxp_wrap.rb is loaded, for mkxp's old MKXP names", out, 'mkxp_wrap');
  out = ruby('load "lib/rgss/all.rb"; puts [1.is_a?(Fixnum), File.exists?("tt")].join(",")', { env: { ...shims, TUXTAVERN_RGSS_SKIP: `${quiet},msgbox_echo` } });
  check("ruby32.rb gives a newer Ruby back what games' scripts call (Fixnum, File.exists?)", out, 'true,true');
  fs.cpSync(`${fx}/preload`, `${fx}/cwdpre/scripts/preload`, { recursive: true });
  out = ruby(`load '${root}/lib/rgss/all.rb'; puts defined?(MKXP) ? 'found' : 'none'`, { cwd: `${fx}/cwdpre`, env: { ...shims, TUXTAVERN_RGSS_SKIP: `${quiet},msgbox_echo` } });
  check('without TUXTAVERN_MKXPZ_PRELOAD the shims guess no folder, and say how to fix it', out, 'install mkxp-z again (make MKXPZ=system && doas make install)');
  for (const file of fs.readdirSync(`${root}/test/launcher`).filter(f => f.endsWith('-test.rb'))) {
    for (const line of run('ruby', [`test/launcher/${file}`]).trimEnd().split('\n')) ok(`${file}: ${line}`, line.startsWith('ok '));
  }
  out = ruby('load "lib/rgss/ruby18.rb"; puts({ a: 9 }.index(9))', { env: { TUXTAVERN_RGSS_VERSION: '3' } });
  check('VX Ace gets Hash#index back, as Ruby 1.9 had it', out, 'a');
  fs.mkdirSync(`${fx}/ace`);
  run('ruby', ['test/launcher/rgss-save.rb', 'make', `${fx}/ace`]);
  out = tuxtavern(['-e', `${fx}/ace/Save01.rvdata2`], { EDITOR: 'sed -i -e s/1234567/7654321/ -e s/ラルフ/Ralf/' });
  check('--edit-save edits a VX Ace save', out, 'Wrote');
  out = run('ruby', ['test/launcher/rgss-save.rb', 'read', `${fx}/ace/Save01.rvdata2`]);
  check('which Ruby reads back, edited, with shared objects still shared', out, 'gold=7654321 hp=450 name=Ralf shared=true');
  out = tuxtavern(['-e', `${fx}/ace/Save1.rxdata`], { EDITOR: 'true' }); check('and an XP save, unchanged', out, 'Unchanged');

  // mkxp-z runs the shims in the game folder.
  write(`${fx}/rgss/B.tuxtavern.rb`, '$order << "B"\n'); write(`${fx}/rgss/a.tuxtavern.rb`, '$order << "a"\n');
  const patches = { PATCHES: `${root}/lib/rgss/patches.rb` };
  out = ruby(String.raw`$RGSS_SCRIPTS = [
  [1, "Fonts", "", "# ** Auto Font Install\nraise \"font\"\n"],
  [2, "Steam", "", "x = 1\nexit if steam.is_subscribed != true\nputs \"steam ok\"\n"],
  [3, "Text", "", "t = nil.to_s.clone\nt << \"k\"\nputs \"text \" + t\n"],
  [4, "KGC", "", "# ビットマップ拡張 - KGC_BitmapExtension ◆ XP/VX\nraise \"kgc\"\n"],
  [5, "Broken", "", "# \xff\nx.to_s.clone\n".dup.force_encoding("UTF-8")],
  [6, "Main", "", "$order << \"main\"\n"],
]
$order = []
load ENV["PATCHES"]
puts "broken kept" if $RGSS_SCRIPTS[4][3].end_with?("x.to_s.clone\n")
$RGSS_SCRIPTS.each { |s| eval(s[3], binding, s[1]) unless s[1] == "Broken" }
puts "order: " + $order.join(",")`, { cwd: `${fx}/rgss`, env: patches, args: ['-Ku'] });
  check('Auto Font Install is removed', out, 'Fonts: Auto Font Install removed');
  check('the Steam check is cut and the rest runs', out, 'steam ok');
  check('frozen text is copied unfrozen', out, 'text k');
  check('a Japanese-marked Windows-only plugin is removed', out, 'KGC: KGC_BitmapExtension removed');
  check('user scripts (*.tuxtavern.rb) run in name order before Main', out, 'order: B,a,main');
  check('and each is announced', out, 'B.tuxtavern.rb runs before Main');
  check('a script with invalid UTF-8 is left alone', out, 'broken kept');
  fs.mkdirSync(`${fx}/skip`);
  out = ruby(String.raw`$RGSS_SCRIPTS = [
  [1, "Fonts", "", "# ** Auto Font Install\nraise \"font\"\n"],
  [2, " Mouse ", "", "raise \"mouse\"\n"],
  [3, "Steam API", "", "raise \"steam\"\n"],
  [4, "Battle/Core", "", "$ran = true\n"],
]
load ENV["PATCHES"]
$RGSS_SCRIPTS.each { |s| eval(s[3], binding, s[1]) }
puts "ran" if $ran`, { cwd: `${fx}/skip`, env: { ...patches, TUXTAVERN_SKIP: 'mouse, Steam API', TUXTAVERN_DUMP_SCRIPTS: `${fx}/dump` } });
  check('TUXTAVERN_SKIP leaves out XP/VX/VX Ace scripts by name', out, 'TUXTAVERN_SKIP leaves out  Mouse');
  check('any case, and the rest runs', out, 'ran');
  out = read(`${fx}/dump/before/001 Mouse.rb`) + (exists(`${fx}/dump/after`) ? fs.readdirSync(`${fx}/dump/after`).join('\n') : '');
  check('TUXTAVERN_DUMP_SCRIPTS keeps the scripts as written', out, 'raise "mouse"');
  check('and as they run, one file each, / made _', out, 'Battle_Core.rb');
  const fonts = exists(`${fx}/dump/after/000 Fonts.rb`) ? read(`${fx}/dump/after/000 Fonts.rb`) : null;
  ok('the scripts after patching are the patched ones', fonts !== null && !fonts.includes('font'));
  out = ruby(String.raw`$RGSS_SCRIPTS = [[1, "Input", "", "module Input; def self.update; $u = \"updated\"; end; def self.raw_key_states; $u.to_s + \" keys\"; end; end\n"],
  [2, "Essentials", "", "module Input; end\ndef pbSameThread(w); end\nputs Input.raw_key_states\n"]]
load "lib/rgss/patches.rb"
$RGSS_SCRIPTS.each { |s| eval(s[3], binding, s[1]) }
puts "lines: #{$RGSS_SCRIPTS[1][3].lines.size}"`);
  check('Pokemon Essentials refreshes input before raw_key_states', out, 'updated keys');
  check('without moving its line numbers', out, 'lines: 3');
  done();
});
