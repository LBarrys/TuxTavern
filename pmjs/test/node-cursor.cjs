'use strict';

// CSS cursors reach SDL (Secret Dawn's Md_CursorControl): keywords, none and RGBA images. Offscreen has
// no cursors, so setting one may report false; bad images are refused either way.
const assert = require('node:assert/strict');
const path = require('node:path');
const native = require(path.resolve(process.argv[2]));

native.initialize({ gameRoot: path.resolve(process.argv[3]), width: 32, height: 32, windowTitle: 'cursor' });
const { setCursor } = native.runtime;
for (const keyword of ['auto', 'pointer', 'text', 'not-allowed', 'none', 'default'])
  assert.equal(typeof setCursor(keyword), 'boolean', keyword);
const image = (width, height, length = width * height * 4) =>
  ({ width, height, hotX: 40, hotY: -3, data: new Uint8ClampedArray(length).fill(255) });
assert.equal(typeof setCursor(image(32, 32)), 'boolean');
assert.equal(typeof setCursor(Object.assign(image(16, 8), { data: new Uint8Array(16 * 8 * 4) })), 'boolean');
assert.throws(() => setCursor(image(129, 4)), /128/);
assert.throws(() => setCursor(image(4, 4, 15)), /RGBA/);
assert.throws(() => setCursor(Object.assign(image(4, 4), { data: new Float32Array(64) })), /RGBA/);
assert.throws(() => setCursor(3), /keyword or an image/);
native.runtime.quit();
console.log('[pmjs-node-cursor] ready');
process.exit(0);
