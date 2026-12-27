'use strict';

// Corruption of Belrand's characters are Spine skeletons drawn as PIXI.SimpleMesh objects.
const assert = require('node:assert/strict');
const test = require('node:test');
const { createContext, runModule } = require('./helpers/pixi5-context.cjs');

function harness() {
  const fixture = createContext(), c = fixture.context, PIXI = c.PIXI;
  fixture.created = []; fixture.released = [];
  c.FinalizationRegistry = FinalizationRegistry;
  Object.assign(c.NativeHost.render, {
    createMesh(...args) { fixture.created.push(args); return 500 + fixture.created.length; },
    releaseMesh(handle) { fixture.released.push(handle); },
  });
  PIXI.DRAW_MODES = { TRIANGLES: 4, TRIANGLE_STRIP: 5, LINES: 1 };
  PIXI.MeshMaterial = function(texture) {
    this.texture = texture; this.tint = 0x336699; this.batchable = true; this.uvMatrix = { update() {} };
  };
  PIXI.Mesh = class extends PIXI.Container {
    constructor(texture, vertices, uvs, indices, drawMode = 4) {
      super();
      this.shader = new PIXI.MeshMaterial(texture); this.drawMode = drawMode; this.start = this.size = 0;
      this.blendMode = 0;
      this.geometry = { buffers: [{ data: vertices }, { data: uvs }], indexBuffer: { data: indices } };
    }
    get tint() { return this.shader.tint; }
    calculateUvs() { this.uvs = this.geometry.buffers[1].data; }
    _render() {}
    destroy() { this.destroyed = true; }
  };
  PIXI.SimpleMesh = class extends PIXI.Mesh { _render() {} };
  const wraps = [];
  c.PMJS.methods = { wrap(entry) { wraps.push(entry); } };
  for (const name of ['scene', 'renderer', 'mesh']) runModule(c, `js/pmjs-pixi5/${name}.js`);
  for (const entry of wraps.filter(wrap => wrap.id === 'pixi5-mesh-release')) {
    entry.getTarget()[entry.method] = entry.wrap(entry.getTarget()[entry.method]);
  }
  fixture.app = new PIXI.Application({ width: 100, height: 50 });
  fixture.texture = { valid: true, baseTexture: { resource: { source: { _nativeImage: { handle: 42 } } }, scaleMode: 1 } };
  fixture.draw = () => {
    fixture.app.render();
    const { metadata, values, count } = fixture.submissions.at(-1);
    return Array.from({ length: count }, (_, i) => ({ m: Array.from(metadata.slice(i * 7, i * 7 + 7)),
      v: Array.from(values.slice(i * 41, i * 41 + 41)) })).filter(row => row.m[0] === 8);
  };
  return fixture;
}
const points = [0, 0, 8, 0, 8, 8], uvs = [0, 0, 1, 0, 1, 1];

test('a Spine mesh is drawn from its own geometry, tint, blend mode and transform', () => {
  const f = harness(), PIXI = f.context.PIXI;
  class SpineMesh extends PIXI.SimpleMesh {}
  const mesh = new SpineMesh(f.texture, new Float32Array(points), new Float32Array(uvs), new Uint16Array([0, 1, 2]));
  mesh.transform.localTransform.tx = 12; mesh.blendMode = 1; mesh.alpha = 0.5;
  f.app.stage.addChild(mesh);
  let [row] = f.draw();
  assert.equal(row.m[2], 501);
  assert.equal(row.m[3], 0x336699);
  assert.equal(row.m[4], 1);
  assert.equal(row.v[4], 12);
  assert.equal(row.v[6], 0.5);
  assert.deepEqual(f.created[0].map(value => value.length === undefined ? value : Array.from(value)), [42, points, uvs, [0, 1, 2], 1]);
  f.draw();
  assert.equal(f.created.length, 1, 'unchanged geometry is kept');
  mesh.geometry.buffers[0].data[0] = 3;
  [row] = f.draw();
  assert.equal(row.m[2], 502);
  assert.deepEqual(f.released, [501]);
  mesh.destroy();
  assert.deepEqual(f.released, [501, 502]);
});

test('an empty mesh draws nothing; a custom shader or draw mode is reported', () => {
  const f = harness(), PIXI = f.context.PIXI;
  const mesh = new PIXI.Mesh(f.texture, new Float32Array(points), new Float32Array(uvs), new Uint16Array([]));
  f.app.stage.addChild(mesh);
  assert.equal(f.draw().length, 0);
  mesh.geometry.indexBuffer.data = new Uint16Array([0, 1, 2]);
  mesh.drawMode = PIXI.DRAW_MODES.LINES;
  assert.throws(() => f.app.render(), /render.mesh/);
  mesh.drawMode = PIXI.DRAW_MODES.TRIANGLE_STRIP;
  assert.equal(f.draw().length, 1);
  assert.equal(f.created[0][4], 0);
  mesh.shader = {};
  assert.throws(() => f.app.render(), /render.mesh/);
});
