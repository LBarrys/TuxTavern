'use strict';

// Lighting plugins (Terrax) redraw a screen-sized mask every frame: an opaque fill, additive
// radial lights and an additive tint. Each took tens of ms on the CPU canvas (3 fps maps).
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { createHostContext } = require('./helpers/mz-host-context.cjs');

const native = require(path.resolve(process.argv[2]));
// Limits are for optimised code; the old per-pixel paths were slower than even this allows in Debug.
const slack = process.env.PMJS_TEST_DEBUG_BUILD === '1' ? 3 : 1;
native.initialize({ gameRoot: path.resolve(process.argv[3]), width: 32, height: 24, windowTitle: 'Canvas lighting' });
const ctx = createHostContext(native, { graphics: false });
const W = 836, H = 624;
const fastest = work => {
  const times = [];
  for (let run = 0; run < 7; run++) {
    const started = process.cpuUsage();
    work();
    const used = process.cpuUsage(started);
    times.push((used.user + used.system) / 1000);
  }
  return Math.min(...times);
};

// A composite fill touches exactly the pixels whose centres it covers, blended as before.
const seed = new Uint8Array(16 * 8 * 4);
for (let i = 0; i < seed.length; i += 4) {
  const alpha = (i * 37) % 256;
  seed.set([(i * 13) % (alpha + 1), (i * 7) % (alpha + 1), (i * 3) % (alpha + 1), alpha], i);
}
for (const operation of ['lighter', 'multiply', 'screen', 'source-atop', 'destination-over', 'xor']) {
  const expected = native.canvas.create(16, 8), actual = native.canvas.create(16, 8);
  native.canvas.writePremultipliedPixels(expected.handle, 0, 0, 16, 8, seed);
  native.canvas.writePremultipliedPixels(actual.handle, 0, 0, 16, 8, seed);
  const color = Uint8Array.of(147, 62, 113, 160), pixels = new Uint8Array(16 * 8 * 4);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 16; x++) {
    if (x + 0.5 >= 2.5 && x + 0.5 <= 11.7 && y + 0.5 >= 1.4 && y + 0.5 <= 6.7) {
      pixels.set(color.map((c, i) => i === 3 ? c : Math.floor((c * 160 + 127) / 255)), (y * 16 + x) * 4);
    }
  }
  native.canvas.compositePixels(expected.handle, 0, 0, 16, 8, pixels, new Uint8Array(16 * 8).fill(255), operation, 1);
  ctx.handle = actual.handle;
  vm.runInContext(`(function() {
    var canvas = document.createElement('canvas'); canvas.width = 16; canvas.height = 8;
    canvas._nativeCanvas = { handle: handle, width: 16, height: 8 };
    var drawing = canvas.getContext('2d');
    drawing.globalCompositeOperation = '${operation}';
    drawing.fillStyle = 'rgba(147, 62, 113, ${160 / 255})';
    drawing.fillRect(2.5, 1.4, 9.2, 5.3);
    drawing.fillRect(NaN, 0, 4, 4);
    drawing.fillRect(-3e9, 0, 6e9, 0);
  })()`, ctx);
  assert.deepEqual(Array.from(native.canvas.readPremultipliedPixels(actual.handle, 0, 0, 16, 8)),
    Array.from(native.canvas.readPremultipliedPixels(expected.handle, 0, 0, 16, 8)), operation);
}

const mask = native.canvas.create(W, H);
ctx.handle = mask.handle;
const tint = vm.runInContext(`(function() {
  var canvas = document.createElement('canvas'); canvas.width = ${W}; canvas.height = ${H};
  canvas._nativeCanvas = { handle: handle, width: ${W}, height: ${H} };
  var drawing = canvas.getContext('2d');
  return function() {
    drawing.globalCompositeOperation = 'lighter';
    drawing.fillStyle = '#333344';
    drawing.fillRect(0, 0, ${W}, ${H});
  };
})()`, ctx);
native.canvas.fillRect(mask.handle, 0, 0, W, H, 0x000000ff);
tint();
assert.equal(native.canvas.pixel(mask.handle, 400, 300) >>> 0, 0x333344ff, 'the tint adds to black');
const tintMs = fastest(tint);
assert.ok(tintMs < 10 * slack, `a screen-sized 'lighter' fill takes ${tintMs.toFixed(1)} ms, not under ${10 * slack} ms`);

const opaqueMs = fastest(() => {
  native.canvas.fillRect(mask.handle, 0, 0, W, H, 0x000000ff);
  native.canvas.pixel(mask.handle, 0, 0);
});
assert.equal(native.canvas.pixel(mask.handle, 400, 300) >>> 0, 0x000000ff, 'opaque fill replaces');
assert.ok(opaqueMs < 3 * slack, `a screen-sized opaque fill takes ${opaqueMs.toFixed(1)} ms, not under ${3 * slack} ms`);

const lightsMs = fastest(() => {
  for (let i = 0; i < 8; i++) native.canvas.fillRadialGradient(mask.handle, i * 70 - 50, 150, 300, 300,
    100 + i * 70, 300, 0, 150, [0, 0.3, 1], [0xffffffff, 0xffcc88ff, 0x000000ff], true);
});
assert.equal(native.canvas.pixel(mask.handle, 400, 300) >>> 0, 0xffffffff, 'lights add up');
assert.ok(lightsMs < 16 * slack, `8 lights of 300x300 take ${lightsMs.toFixed(1)} ms, not under ${16 * slack} ms`);

const ramp = native.canvas.create(64, 1);
native.canvas.fillRadialGradient(ramp.handle, 0, 0, 64, 1, 0, 0.5, 0, 64, [0, 1], [0xffffffff, 0x000000ff], false);
const reds = Array.from(native.canvas.readPixels(ramp.handle, 0, 0, 64, 1)).filter((_, i) => i % 4 === 0);
reds.forEach((red, x) => assert.ok(Math.abs(red - 255 * (1 - (x + 0.5) / 64)) <= 1, `gradient at ${x} is ${red}`));
// Secret Dawn's dark maps (Md_AnimEffects showPlayerVision) fill a screen with translucent black and
// cut a soft light out of it for each visible tile, each frame the view scrolls (50-90 ms before).
// A clip around everything takes the general per-pixel path: both must give the same bytes.
let state = 7;
const random = n => (state = (state * 48271) % 2147483647) % n;
const noise = (w, h) => Uint8Array.from({ length: w * h * 4 }, () => random(256));
const [cutW, cutH, lightW, lightH] = [61, 47, 23, 19];
const backdrop = noise(cutW, cutH), light = native.canvas.create(lightW, lightH);
native.canvas.writePremultipliedPixels(light.handle, 0, 0, lightW, lightH, noise(lightW, lightH));
const everything = [{ rule: 'nonzero', paths: [[[-9, -9], [99, -9], [99, 99], [-9, 99], [-9, -9]]] }];
const cut = (geometry, transform, smoothing, clips) => {
  const canvas = native.canvas.create(cutW, cutH);
  native.canvas.writePremultipliedPixels(canvas.handle, 0, 0, cutW, cutH, backdrop);
  native.canvas.drawAffineImage(canvas.handle, light.handle,
    { geometry, transform, globalAlpha: 1, smoothing, composite: 'destination-out', clips });
  const pixels = Buffer.from(native.canvas.readPremultipliedPixels(canvas.handle, 0, 0, cutW, cutH));
  native.canvas.release(canvas.handle);
  return pixels;
};
for (let run = 0; run < 300; run++) {
  const at = () => random(90) - 25 + [0, 0, 0.5, random(1000) / 1000][random(4)];
  const sx = random(8), sy = random(8), sw = 1 + random(lightW - sx), sh = 1 + random(lightH - sy);
  const scale = [1, 1, 2, 0.6][random(4)];
  const geometry = [sx, sy, sw, sh, at(), at(), sw * scale, sh * scale];
  const transform = [[1, 0, 0, 1, 0, 0], [1.5, 0, 0, 0.75, 3.3, -2]][random(2)], smoothing = random(2) === 1;
  assert.ok(cut(geometry, transform, smoothing, []).equals(cut(geometry, transform, smoothing, everything)),
    'cut ' + JSON.stringify({ geometry, transform, smoothing }));
}
const [darkW, darkH] = [2016, 1200];
const dark = native.canvas.create(darkW, darkH), soft = native.canvas.create(192, 192);
native.canvas.fillRadialGradient(soft.handle, 0, 0, 192, 192, 96, 96, 12, 96, [0, 0.6, 1], [0x000000ff, 0x000000bf, 0x00000000], false);
native.canvas.pixel(dark.handle, 0, 0);
const visionMs = fastest(() => {
  native.canvas.clear(dark.handle);
  native.canvas.fillRect(dark.handle, 0, 0, darkW, darkH, 0x000000bf);
  for (let i = 0; i < 40; i++) {
    native.canvas.drawAffineImage(dark.handle, soft.handle, { geometry: [0, 0, 192, 192, 300 + i % 8 * 48.4, 200 + (i >> 3) * 48.2, 192, 192],
      transform: [1, 0, 0, 1, 0, 0], globalAlpha: 1, smoothing: true, composite: 'destination-out', clips: [] });
    native.canvas.fillRect(dark.handle, 372 + i % 8 * 48, 272 + (i >> 3) * 48, 48, 48, 0x000000bf, 'destination-out');
  }
});
assert.equal(native.canvas.pixel(dark.handle, 0, 0) & 255, 0xbf, 'unseen tiles stay dark');
assert.ok(visionMs < 16 * slack, `a dark screen with 40 lights cut out takes ${visionMs.toFixed(1)} ms, not under ${16 * slack} ms`);
// MPP_MapLight (Corruption of Belrand) draws every light twice a frame as a gradient circle, 'lighter',
// on a canvas a fifteenth of the screen's size: 36 circles took 10 ms.
const [mapW, mapH] = [108, 66];
const circle = (handle, x, y, radius, transform, composite, clips) => native.canvas.paintCircle(handle, {
  geometry: [x, y, radius], transform, globalAlpha: 0.45, composite, clips,
  paint: { kind: 'radial', geometry: [x, y, 0, x, y, radius || 1], offsets: [0, 1], colors: [0xffeeccff, 0], transform } });
const lightMap = native.canvas.create(mapW, mapH), start = noise(mapW, mapH);
const circleBytes = (...args) => {
  native.canvas.writePremultipliedPixels(lightMap.handle, 0, 0, mapW, mapH, start);
  circle(lightMap.handle, ...args);
  return Buffer.from(native.canvas.readPremultipliedPixels(lightMap.handle, 0, 0, mapW, mapH));
};
const beyond = [{ rule: 'nonzero', paths: [[[-999, -999], [999, -999], [999, 999], [-999, 999], [-999, -999]]] }];
for (let run = 0; run < 200; run++) {
  const x = random(1300) / 10 - 11, y = random(900) / 10 - 12, radius = [0, 0.4, 1, random(400) / 10, random(900) / 10][random(5)];
  const transform = [[1, 0, 0, 1, 0, 0], [1.7, 0, 0, 0.6, 3.3, -2], [0.8, 0.5, -0.4, 1.1, 20, 1]][random(3)];
  const composite = ['lighter', 'destination-out', 'multiply'][random(3)];
  assert.ok(circleBytes(x, y, radius, transform, composite, []).equals(circleBytes(x, y, radius, transform, composite, beyond)),
    'circle ' + JSON.stringify({ x, y, radius, transform, composite }));
}
// The plugin's own gradient, one colour fading out, has a faster path: the same bytes as the general one.
const glow = (x, y, radius, rgb, from, to, alpha, clips) => native.canvas.paintCircle(lightMap.handle, {
  geometry: [x, y, radius], transform: [1, 0, 0, 1, 0, 0], globalAlpha: alpha, composite: 'lighter', clips,
  paint: { kind: 'radial', geometry: [x, y, 0, x, y, radius], offsets: [0, 1],
    colors: [(rgb * 256 + from) >>> 0, (rgb * 256 + to) >>> 0], transform: [1, 0, 0, 1, 0, 0] } });
const glowBytes = (...args) => {
  native.canvas.writePremultipliedPixels(lightMap.handle, 0, 0, mapW, mapH, start);
  glow(...args);
  return Buffer.from(native.canvas.readPremultipliedPixels(lightMap.handle, 0, 0, mapW, mapH));
};
for (let run = 0; run < 400; run++) {
  const args = [random(1300) / 10 - 11, random(900) / 10 - 12, 0.1 + random(900) / 10, random(0x1000000),
    random(2) ? 255 : random(256), random(2) ? 0 : random(256), [1, 0.5, 0.25, 0, random(1000) / 999][random(5)]];
  assert.ok(glowBytes(...args, []).equals(glowBytes(...args, beyond)), 'glow ' + JSON.stringify(args));
}
const glows = clips => fastest(() => {
  for (let i = 0; i < 36; i++) glow(10 + i % 9 * 11, 8 + (i >> 2) * 6, 26, 0xffeecc, 255, 0, 0.45, clips);
});
native.canvas.writePremultipliedPixels(lightMap.handle, 0, 0, mapW, mapH, start);
const glowsMs = glows([]), generalMs = glows([{ rule: 'nonzero', paths: [[[-999, -999], [999, -999], [0, 1999], [-999, -999]]] }]);
assert.ok(glowsMs * 1.5 < generalMs, `36 glows take ${glowsMs.toFixed(1)} ms, the general path ${generalMs.toFixed(1)} ms`);
console.log(`map glows ok: ${glowsMs.toFixed(1)} ms, general ${generalMs.toFixed(1)} ms`);
const circlesMs = fastest(() => {
  for (let i = 0; i < 36; i++) circle(lightMap.handle, 10 + i % 9 * 11, 8 + (i >> 2) * 6, 26, [1, 0, 0, 1, 0, 0], 'lighter', []);
});
assert.ok(circlesMs < 25 * slack, `36 map lights take ${circlesMs.toFixed(1)} ms, not under ${25 * slack} ms`);
console.log(`map lights ok: ${circlesMs.toFixed(1)} ms`);
console.log(`dark map ok: ${visionMs.toFixed(1)} ms`);
console.log(`canvas lighting ok: tint ${tintMs.toFixed(1)} ms, opaque ${opaqueMs.toFixed(1)} ms, lights ${lightsMs.toFixed(1)} ms`);
