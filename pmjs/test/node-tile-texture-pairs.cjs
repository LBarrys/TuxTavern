'use strict';

// Tiles are drawn two textures at a time (as upstream 78a05e5), with the pixels of one at a time.
process.env.PMJS_GRAPHICS_DIAGNOSTICS = '1';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { temporaryDirectory } = require('./helpers/temp.cjs');
const { png } = require('./helpers/png.cjs');

const native = require(path.resolve(process.argv[2]));
const root = temporaryDirectory('pmjs-tile-pairs-');
const order = [0, 1, 0, 2, 3, 1, 4];
// Sheets of different sizes, some opaque-alpha canvases (premultiplied), some PNG files.
const sheets = [8, 8, 10, 10, 12].map((width, index) => {
  const pixels = Buffer.alloc(width * 8 * 4);
  for (let p = 0; p < pixels.length; p += 4) pixels.set([(p + index * 23) % 91, index * 17, 63, 127], p);
  if (index % 2) fs.writeFileSync(path.join(root, `sheet-${index}.png`), png(width, 8, pixels));
  return { width, pixels };
});
native.initialize({ gameRoot: root, width: 40, height: 32, windowTitle: 'tile texture pairs' });
const images = sheets.map(({ width, pixels }, index) => {
  if (index % 2) return native.images.load(`sheet-${index}.png`);
  const canvas = native.canvas.create(width, 8);
  native.canvas.writePremultipliedPixels(canvas.handle, 0, 0, width, 8, pixels);
  return canvas;
});
const tiles = Array.from({ length: 30 }, (_, i) =>
  [0, 0, i % 7 * 4, Math.floor(i / 7) * 4, 8, 8, 1, 0, order[i % 7]]);
const create = points => native.render.createTileLayer(new Float32Array(points), images.map(image => image.handle));
const mixed = create(tiles.flat()), single = tiles.map(create);
const schema = native.scene.schema;

function frame(layers, { mask, nearest, animation, offset }) {
  const values = new Float32Array(schema.valueStride * layers.length);
  const metadata = new Uint32Array(schema.metadataStride * layers.length);
  layers.forEach((layer, index) => {
    const at = index * schema.valueStride;
    values.set([1, 0, 0, 1, offset, offset * 2, 0.73], at);
    values.set([animation, 0], at + 15);
    if (mask) values.set([1, 0, 0, 1, 0, 0], at + 22);
    metadata.set([4, 0xffffffff, layer, 0xc3e7af, 0, (nearest ? 8 : 0) | (mask ? 4 : 0), mask ? images[0].handle : 0],
      index * schema.metadataStride);
  });
  const before = native.render.stats().tileDrawCalls;
  native.beginFrame();
  native.scene.submit(schema.version, metadata, values, layers.length);
  native.renderScene();
  return { pixels: Buffer.from(native.canvas.captureSceneRawPremultiplied()),
    draws: native.render.stats().tileDrawCalls - before };
}

let compared = 0;
for (const mask of [false, true]) for (const nearest of [false, true]) {
  for (const animation of [0, 1, 2]) for (const offset of [0, 0.25]) {
    const options = { mask, nearest, animation, offset };
    const pairs = frame([mixed], options), separate = frame(single, options);
    assert.ok(pairs.pixels.some(Boolean), 'something is drawn');
    assert.ok(pairs.pixels.equals(separate.pixels), JSON.stringify(options));
    assert.equal(separate.draws, 30);
    assert.ok(pairs.draws <= 18, `${pairs.draws} draws`);
    compared++;
  }
}
console.log(JSON.stringify({ compared }));
