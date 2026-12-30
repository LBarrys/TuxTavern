'use strict';

// tools/apk.sh builds the checkout into BusyLinux's local repository and installs it. It runs
// here in a private mount namespace, over empty /etc/apk, /root, /var/lib and /var/tmp, with
// apk, cmake and openssl stand-ins that record what they were asked (make is the real one).
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const script = path.join(__dirname, '../tools/apk.sh');
// The build packages apk.sh installs for these flags: its own lines that choose them, run alone.
const packages = (...flags) => {
  const text = fs.readFileSync(script, 'utf8');
  const lines = text.slice(text.indexOf('pc() {'), text.indexOf('makedepends="$makedepends openssl"'));
  const mkxpz = flags.includes('-M') ? 'bundled' : flags.includes('-r') ? 'ruby' : flags.includes('-m') ? 'system' : '';
  const ruby = flags.includes('-r') ? 1 : '', easywolf = flags.includes('-w') ? 1 : '';
  return ` ${execFileSync('sh', ['-c', `mkxpz=${mkxpz} ruby=${ruby} easywolf=${easywolf} depends=\n${lines}\necho "$makedepends"`], { encoding: 'utf8' })
    .replace(/\s+/g, ' ')} `;
};
// Alpine only: /etc/apk is a mount point here, and creating it elsewhere would touch the host.
const usable = process.getuid?.() === 0 && fs.existsSync('/etc/apk') &&
  spawnSync('unshare', ['-m', 'true']).status === 0;

const stubs = {
  apk: `echo "apk $*" >> "$LOG"
case $1 in
--print-arch) echo x86_64 ;;
list) [ ! -f /var/lib/installed ] || echo "tuxtavern-$(cat /var/lib/installed) x86_64 {tuxtavern} (MIT) [installed]" ;;
# An installed TuxTavern built against older libraries (Ruby 3.4) keeps the newer build packages
# (ruby-dev 4.0) out until it is removed.
add) case "$*" in *"--virtual .tuxtavern-build"*)
    [ ! -f /var/lib/pinned ] || [ ! -f /var/lib/installed ] || { echo "ERROR: unable to select packages" >&2; exit 1; } ;;
  esac ;;
del) [ "$*" != "del -q tuxtavern" ] || rm -f /var/lib/installed ;;
mkpkg) while [ $# -gt 0 ]; do
    case $1 in --files) cp "$2/usr/bin/tt" /var/lib/wrapper ;; --output) : > "$2" ;; esac
    shift
  done ;;
esac`,
  cmake: `echo "cmake $*" >> "$LOG"
[ "$1" != --install ] || { mkdir -p "$DESTDIR$4/bin"; echo '{}' > "$DESTDIR$4/build-info.json"; }`,
  openssl: `echo "openssl $1" >> "$LOG"
while [ $# -gt 1 ]; do [ "$1" != -out ] || echo key > "$2"; shift; done`
};

function run(root, installed, pinned = false, status = 0) {
  const log = path.join(root, 'log');
  fs.writeFileSync(log, '');
  const setup = ['/etc/apk', '/root', '/var/lib', '/var/tmp']
    .map(dir => `mount -t tmpfs none ${dir}`).join(' && ');
  const state = path.join(root, 'state');
  const result = spawnSync('unshare', ['-m', 'sh', '-c', `mount --make-rprivate / && ${setup} &&
    mkdir -p /etc/apk/keys && cp -a ${state}/. / 2>/dev/null; ${installed ? `echo ${installed} > /var/lib/installed;` : ''}
    ${pinned ? 'touch /var/lib/pinned;' : ''}
    sh ${script}; status=$?; rm -rf ${state}; mkdir -p ${state}/etc ${state}/root ${state}/var;
    cp -a /etc/apk ${state}/etc/; cp -a /root/. ${state}/root/; cp -a /var/lib /var/tmp ${state}/var/; exit $status`],
  { env: { ...process.env, LOG: log, PATH: `${root}/bin:${process.env.PATH}` }, encoding: 'utf8' });
  assert.equal(result.status, status, result.stderr);
  return { calls: fs.readFileSync(log, 'utf8').trim().split('\n'), state, stderr: result.stderr };
}

test('apk.sh puts the installed TuxTavern back when the build packages cannot be installed', () => {
  assert.match(fs.readFileSync(script, 'utf8'), /apk del -q tuxtavern [\s\S]*?then\n\s*\[ -z "\$installed" \] \|\| apk add -q tuxtavern@busylinux \|\| :\n\s*die "could not install/);
});

test('apk.sh asks for SDL2 build files by what they provide, so sdl2-compat systems can build', () => {
  assert.match(packages(), / build-base cmake samurai pkgconf git nodejs-dev linux-headers mesa-dev pc:sdl2 /);
  assert.doesNotMatch(packages(), /\bsdl2-dev\b/);
});

test('apk.sh builds and stages through the Makefile, outside the checkout', () => {
  const text = fs.readFileSync(script, 'utf8');
  assert.match(text, /CARGO_HOME="\$WORK\/cargo" make -C "\$src" install MKXPZ="\$mkxpz" EASYWOLF="\$easywolf" PREFIX=\/usr DESTDIR="\$WORK\/pkg" BUILD="\$WORK\/build"/);
  assert.doesNotMatch(text, /cmake (-S|--build|--install)|meson (setup|compile|install)|cargo build/, 'the build is the Makefile\'s alone');
});

test('apk.sh packages the checkout and installs it from the local repository', { skip: !usable && 'needs Alpine, root and unshare' }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tuxtavern-apk-'));
  fs.mkdirSync(path.join(root, 'bin'));
  fs.mkdirSync(path.join(root, 'state', 'etc', 'apk'), { recursive: true });
  fs.writeFileSync(path.join(root, 'state', 'etc', 'apk', 'repositories'), 'https://alpine/edge/main\n');
  for (const [name, body] of Object.entries(stubs))
    fs.writeFileSync(path.join(root, 'bin', name), '#!/bin/sh\n' + body + '\n', { mode: 0o755 });
  const day = execFileSync('git', ['-c', 'safe.directory=*', '-C', path.dirname(script), 'log', '-1',
    '--format=%cd', '--date=format:%Y%m%d'], { encoding: 'utf8' }).trim();
  const version = `0.1.0_git${day}`;
  const repo = path.join(root, 'state', 'var', 'lib', 'busylinux', 'repo', 'x86_64');

  const first = run(root, `0.1.0_git20000101-r7`);
  const mkpkg = first.calls.find(call => call.startsWith('apk mkpkg'));
  assert.match(mkpkg, new RegExp(`version:${version}-r0 `), 'a newer day starts at r0');
  assert.match(mkpkg, /depends:nodejs so:libSDL2-2\.0\.so\.0 .* ffmpeg-libswscale --sign-key \/root\/keys\/local\.rsa/);
  const build = first.calls.find(call => call.startsWith('apk add -q --virtual .tuxtavern-build'));
  assert.match(build, / pc:sdl2 /, 'SDL2 headers come from sdl2 or sdl2-compat, whichever fits');
  assert.deepEqual(first.calls.slice(-2), ['apk add -u tuxtavern@busylinux', 'apk del -q .tuxtavern-build'],
    'build tools stay until TuxTavern is installed');
  assert.ok(first.calls.includes('openssl genrsa'), 'a missing signing key is created');
  assert.equal(fs.readFileSync(path.join(root, 'state', 'var', 'lib', 'wrapper'), 'utf8'),
    '#!/bin/sh\nexec "/usr/lib/tuxtavern/bin/tt" "$@"\n', 'the wrapper names where the package installs');
  assert.ok(fs.existsSync(path.join(root, 'state', 'etc', 'apk', 'keys', 'local.rsa.pub')));
  assert.deepEqual(fs.readdirSync(repo), [`tuxtavern-${version}-r0.apk`]);

  const second = run(root, `${version}-r0`);
  assert.ok(second.calls.some(call => call.includes(`version:${version}-r1 `)), 'the same day goes one past');
  assert.ok(!second.calls.some(call => call.startsWith('openssl')), 'the key is kept');
  assert.deepEqual(fs.readdirSync(repo), [`tuxtavern-${version}-r1.apk`], 'the old package goes');
  assert.equal(fs.readFileSync(path.join(root, 'state', 'etc', 'apk', 'repositories'), 'utf8'),
    'https://alpine/edge/main\nv3 @busylinux /var/lib/busylinux/repo\n', 'the repository is added once');
  assert.deepEqual(fs.readdirSync(path.join(root, 'state', 'var', 'tmp')), [], 'build files go');
  fs.rmSync(root, { recursive: true });
});

test('apk.sh -m builds mkxp-z with Alpine libraries and depends on what it links to', () => {
  const text = fs.readFileSync(script, 'utf8');
  for (const pkg of ['meson', 'ruby', 'bison', 'pc:SDL2_image', 'pc:SDL2_ttf', 'pc:openal', 'pc:physfs', 'pc:fluidsynth'])
    assert.ok(packages('-m').includes(` ${pkg} `), pkg);
  assert.match(packages('-M'), / pc:wayland-client /);
  assert.doesNotMatch(packages(), / meson /, 'nor without -m');
  assert.match(text, /-M \| --mkxp-z-bundled\) mkxpz=bundled ;;/);
  assert.match(text, /for exe in "\$WORK\/pkg\/usr\/lib\/tuxtavern\/lib"\/mkxp-z\/mkxp-z\.\* .*\/lib\/easywolf\/wolf-desktop"/);
  assert.match(text, /depends="\$depends \$\(ldd "\$exe"/);
  const usage = spawnSync('sh', [script, '--bogus'], { encoding: 'utf8' });
  assert.equal(usage.status, 1);
  assert.match(usage.stderr, /usage: .*apk\.sh \[-m \| --mkxp-z \| -M \| --mkxp-z-bundled\]/);
});

test('apk.sh -w builds EasyWolf, with or without mkxp-z, and depends on what it links to and opens', () => {
  for (const flags of [['-w'], ['-r', '-w']]) assert.match(packages(...flags), / rust cargo so:libudev\.so\.1 pc:alsa pc:fontconfig musl-utils /);
  // eudev-dev, the only pc:libudev, conflicts with libudev-zero.
  assert.doesNotMatch(packages('-r', '-w'), /pc:libudev|eudev/);
  assert.match(fs.readFileSync(path.join(path.dirname(script), '../easywolf/Cargo.lock'), 'utf8'), /name = "libudev-sys"\nversion = "[^"]+"\ndependencies/, 'from third_party/, not crates.io');
  assert.match(packages('-r', '-w'), / meson .* ruby-dev /);
  assert.doesNotMatch(packages('-w'), / meson /);
  assert.doesNotMatch(packages('-m'), / cargo /);
  assert.match(packages('-m'), / musl-utils /, 'which has ldd');
  const text = fs.readFileSync(script, 'utf8');
  assert.match(text, /-w \| --easywolf\) easywolf=1 ;;/);
  assert.match(text, /depends="\$depends so:libwayland-client\.so\.0 so:libwayland-egl\.so\.1 so:libxkbcommon\.so\.0"/);
});

test('apk.sh -r builds mkxp-z with Alpine\'s Ruby, and only with Alpine\'s libraries', () => {
  assert.match(packages('-r'), / pc:SDL2_image .* ruby-dev /);
  assert.match(fs.readFileSync(script, 'utf8'), /\[ -z "\$ruby" \] \|\| mkxpz=ruby/);
  const bundled = spawnSync('sh', [script, '-M', '-r'], { encoding: 'utf8' });
  assert.equal(bundled.status, 1);
  assert.match(bundled.stderr, /-r builds mkxp-z with Alpine's libraries, so not with -M/);
});

test('apk.sh removes an installed TuxTavern whose libraries keep the build packages out, and rebuilds it',
  { skip: !usable && 'needs Alpine, root and unshare' }, () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tuxtavern-apk-'));
    fs.mkdirSync(path.join(root, 'bin'));
    fs.mkdirSync(path.join(root, 'state', 'etc', 'apk'), { recursive: true });
    for (const [name, body] of Object.entries(stubs))
      fs.writeFileSync(path.join(root, 'bin', name), '#!/bin/sh\n' + body + '\n', { mode: 0o755 });
    // Alpine moved from Ruby 3.4 to 4.0; the installed package needs libruby.so.3.4.
    const pinned = run(root, '0.1.0_git20261122-r0', true);
    const adds = pinned.calls.filter(call => call.startsWith('apk add -q --virtual .tuxtavern-build'));
    assert.equal(adds.length, 2, 'the build packages are asked for again');
    const del = pinned.calls.indexOf('apk del -q tuxtavern');
    assert.ok(del > pinned.calls.indexOf(adds[0]) && del < pinned.calls.lastIndexOf(adds[1]), 'after the first refusal');
    assert.match(pinned.stderr, /removed tuxtavern 0\.1\.0_git20261122-r0/);
    assert.ok(pinned.calls.includes('apk add -u tuxtavern@busylinux'), 'and the new build is installed');
    // Without TuxTavern installed, a refusal is the system's own and stays an error.
    fs.rmSync(path.join(root, 'state'), { recursive: true });
    fs.mkdirSync(path.join(root, 'state', 'etc', 'apk'), { recursive: true });
    const stub = path.join(root, 'bin', 'apk');
    fs.writeFileSync(stub, fs.readFileSync(stub, 'utf8').replace('[ ! -f /var/lib/pinned ] || [ ! -f /var/lib/installed ] ||', ''));
    const refused = run(root, null, false, 1);
    assert.ok(!refused.calls.includes('apk del -q tuxtavern'));
    assert.match(refused.stderr, /could not install/);
    fs.rmSync(root, { recursive: true });
  });
