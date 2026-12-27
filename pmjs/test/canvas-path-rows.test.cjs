'use strict';

// Paths are filled row by row from their crossings: the same pixels as testing each pixel's centre.
// Corruption of Belrand's Spine clipping masks took 750 ms a frame that way.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.resolve(__dirname, '../js/pmjs-web/canvas.js'), 'utf8');
const SIZE = 48;

function drawing() {
  const alpha = new Uint8Array(SIZE * SIZE), calls = { rows: 0, pixels: 0 };
  const realm = vm.createContext({ NativeHost: { runtime: { env: () => '' }, canvas: {
    fillRect(handle, x, y, width, height, rgba) {
      calls.rows++;
      for (let i = 0; i < width; i++) alpha[y * SIZE + x + i] = rgba & 255;
    },
    compositePixels(handle, left, top, width, height, data, mask) {
      calls.pixels++;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const index = y * width + x;
        if (mask[index] && data[index * 4 + 3]) alpha[(top + y) * SIZE + left + x] = data[index * 4 + 3];
      }
    },
  } } });
  vm.runInContext(source, realm);
  const context = new realm.CanvasContext2D({ width: SIZE, height: SIZE, _ensureNativeCanvas: () => ({ handle: 1 }) });
  return { realm, context, alpha, calls };
}

test('row filling covers exactly the pixels whose centres are inside', () => {
  let state = 5;
  const random = n => (state = (state * 48271) % 2147483647) % n;
  for (let run = 0; run < 400; run++) {
    const { realm, context, alpha, calls } = drawing();
    const rule = random(2) ? 'evenodd' : 'nonzero', opaque = random(2) === 1;
    context.fillStyle = opaque ? '#ffffff' : 'rgba(255,255,255,0.5)';
    context.beginPath();
    for (let count = 1 + random(3); count; count--) {
      const points = Array.from({ length: 3 + random(6) }, () => [0, 0].map(() =>
        random(SIZE + 20) - 10 + [0, 0.5, random(1000) / 1000][random(3)]));
      points.forEach((point, i) => context[i ? 'lineTo' : 'moveTo'](...point));
    }
    const paths = JSON.parse(JSON.stringify(context._path));
    context.fill(rule);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      assert.equal(alpha[y * SIZE + x] > 0, realm.pointInCanvasPaths(paths, x + 0.5, y + 0.5, rule),
        JSON.stringify({ x, y, rule, paths }));
    }
    if (opaque) assert.equal(calls.pixels, 0, 'an opaque fill goes to the native canvas as rows');
  }
});
