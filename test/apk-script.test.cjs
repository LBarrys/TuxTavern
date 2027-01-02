'use strict';

// make apk builds the checkout into BusyLinux's local repository and installs it. It runs
// here in a private mount namespace, over empty /etc/apk, /root, /var/lib and /var/tmp, with
// apk, cmake and openssl stand-ins that record what they were asked (make is the real one).
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const checkout = path.join(__dirname, '..');
const script = (...options) => execFileSync('make', ['-s', '-C', checkout, '--no-print-directory', 'apk-script', ...options], { encoding: 'utf8' });
// The build packages it installs for these options: its own lines that choose them, run alone.
const packages = (...options) => {
  const text = script(...options);
  const lines = text.slice(text.indexOf('pc() {'), text.indexOf('makedepends="$makedepends openssl"'));
  const chosen = text.match(/^mkxpz=.*$/m)[0];
  return ` ${execFileSync('sh', ['-c', `${chosen} depends=\n${lines}\necho "$makedepends"`], { encoding: 'utf8' })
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
    make -s -C ${checkout} apk; status=$?; rm -rf ${state}; mkdir -p ${state}/etc ${state}/root ${state}/var;
    cp -a /etc/apk ${state}/etc/; cp -a /root/. ${state}/root/; cp -a /var/lib /var/tmp ${state}/var/; exit $status`],
  { env: { ...process.env, LOG: log, PATH: `${root}/bin:${process.env.PATH}` }, encoding: 'utf8' });
  assert.equal(result.status, status, result.stderr);
  return { calls: fs.readFileSync(log, 'utf8').trim().split('\n'), state, stderr: result.stderr };
}

test('make apk puts the installed TuxTavern back when the build packages cannot be installed', () => {
  assert.match(script(), /apk del -q tuxtavern [\s\S]*?then\n\s*\[ -z "\$installed" \] \|\| apk add -q tuxtavern@busylinux \|\| :\n\s*die "could not install/);
});

test('make apk asks for SDL2 build files by what they provide, so sdl2-compat systems can build', () => {
  assert.match(packages(), / build-base cmake samurai pkgconf git nodejs-dev linux-headers mesa-dev pc:sdl2 /);
  assert.doesNotMatch(packages(), /\bsdl2-dev\b/);
});

test('make apk builds and stages through the Makefile, outside the checkout', () => {
  const text = script();
  assert.match(text, /CARGO_HOME="\$WORK\/cargo" make -C "\$src" install MKXPZ="\$mkxpz" EASYWOLF="\$easywolf" PREFIX=\/usr DESTDIR="\$WORK\/pkg" BUILD="\$WORK\/build"/);
  assert.match(text, /--info license:GPL-3\.0-only /, 'the licence of the whole');
  assert.doesNotMatch(text, /cmake (-S|--build|--install)|meson (setup|compile|install)|cargo build/, 'the build is the Makefile\'s alone');
});

test('make apk packages the checkout and installs it from the local repository', { skip: !usable && 'needs Alpine, root and unshare' }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tuxtavern-apk-'));
  fs.mkdirSync(path.join(root, 'bin'));
  fs.mkdirSync(path.join(root, 'state', 'etc', 'apk'), { recursive: true });
  fs.writeFileSync(path.join(root, 'state', 'etc', 'apk', 'repositories'), 'https://alpine/edge/main\n');
  for (const [name, body] of Object.entries(stubs))
    fs.writeFileSync(path.join(root, 'bin', name), '#!/bin/sh\n' + body + '\n', { mode: 0o755 });
  const day = execFileSync('git', ['-c', 'safe.directory=*', '-C', checkout, 'log', '-1',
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

test('make apk MKXPZ=system builds mkxp-z with Alpine libraries and depends on what it links to', () => {
  const text = script();
  for (const pkg of ['meson', 'ruby', 'bison', 'pc:SDL2_image', 'pc:SDL2_ttf', 'pc:openal', 'pc:physfs', 'pc:fluidsynth'])
    assert.ok(packages('MKXPZ=system').includes(` ${pkg} `), pkg);
  assert.doesNotMatch(packages('MKXPZ=system'), /pc:openssl/, 'mkxp-z has no HTTPS');
  assert.doesNotMatch(packages(), / meson /, 'nor without MKXPZ');
  assert.match(text, /for exe in "\$WORK\/pkg\/usr\/lib\/tuxtavern\/lib"\/mkxp-z\/mkxp-z\.\* .*\/lib\/easywolf\/wolf-desktop"/);
  assert.match(text, /depends="\$depends \$\(ldd "\$exe"/);
  const refused = spawnSync('make', ['-s', '-C', checkout, 'apk', 'MKXPZ=bogus'], { encoding: 'utf8' });
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /make apk: MKXPZ is system or ruby, not bogus/);
});

test('make apk EASYWOLF=1 builds EasyWolf, with or without mkxp-z, and depends on what it links to and opens', () => {
  for (const flags of [['EASYWOLF=1'], ['MKXPZ=ruby', 'EASYWOLF=1']]) assert.match(packages(...flags), / rust cargo so:libudev\.so\.1 pc:alsa pc:fontconfig musl-utils /);
  // eudev-dev, the only pc:libudev, conflicts with libudev-zero.
  assert.doesNotMatch(packages('MKXPZ=ruby', 'EASYWOLF=1'), /pc:libudev|eudev/);
  assert.match(fs.readFileSync(path.join(checkout, 'easywolf/Cargo.lock'), 'utf8'), /name = "libudev-sys"\nversion = "[^"]+"\ndependencies/, 'from third_party/, not crates.io');
  assert.match(packages('MKXPZ=ruby', 'EASYWOLF=1'), / meson .* ruby-dev /);
  assert.doesNotMatch(packages('EASYWOLF=1'), / meson /);
  assert.doesNotMatch(packages('MKXPZ=system'), / cargo /);
  assert.match(packages('MKXPZ=system'), / musl-utils /, 'which has ldd');
  const text = script();
  assert.match(text, /depends="\$depends so:libwayland-client\.so\.0 so:libwayland-egl\.so\.1 so:libxkbcommon\.so\.0"/);
});

test('make apk MKXPZ=ruby builds mkxp-z with Alpine\'s Ruby', () => {
  assert.match(packages('MKXPZ=ruby'), / pc:SDL2_image .* ruby-dev /);
  assert.match(script('MKXPZ=ruby'), /^mkxpz='ruby' /m);
});

test('make apk removes an installed TuxTavern whose libraries keep the build packages out, and rebuilds it',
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
