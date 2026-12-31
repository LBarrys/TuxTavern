'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createMzContext, runModule } = require('./helpers/mz-context.cjs');

function harness(options) {
  const fixture = createMzContext(options);
  const { context } = fixture;
  fixture.created = [];
  fixture.released = [];
  fixture.canvases = [];
  const OriginalCanvas = context.CanvasElement;
  context.CanvasElement = class extends OriginalCanvas {
    constructor() { super(); fixture.canvases.push(this); }
    getContext() {
      if (this.context) return this.context;
      const ctx = super.getContext();
      ctx.fillRect = (...args) => this.drawCalls.push([ctx.fillStyle, ...args]);
      return this.context = ctx;
    }
    _releaseNativeCanvas() { this.released = true; }
  };
  Object.assign(context.NativeHost.render, {
    createTileLayer(points, handles) {
      const handle = fixture.created.length + 1;
      fixture.created.push({ handle, points: Array.from(points), handles: Array.from(handles) });
      return handle;
    },
    releaseTileLayer(handle) { fixture.released.push(handle); },
  });
  context.PIXI.filters = { AlphaFilter: class {
    constructor(alpha) { this.alpha = alpha; this.enabled = true; }
  } };
  runModule(context, 'js/pmjs-pixi5/filters.js');
  runModule(context, 'js/pmjs-pixi5/screen-graphics.js');
  runModule(context, 'js/pmjs-mz/display.js');
  context.PMJS.methods.install();
  return fixture;
}

test('MZ ScreenSprite drawing follows its Graphics child state, geometry and filters', () => {
  const f = harness(), c = f.context, screen = new c.ScreenSprite(), g = screen._graphics;
  screen.alpha = 0.5;
  g.alpha = 0.5;
  g.clear().beginFill(0x00ff00).drawRect(8, 9, 16, 17);
  g.filters = [new c.PIXI.filters.AlphaFilter(0.5)];
  g.filterArea = new c.PIXI.Rectangle(8, 9, 16, 17);
  const child = f.sprite(123, 1, 2, 3, 4); g.addChild(child);
  const packet = f.render(screen);
  const rows = Array.from({ length: packet.count }, (_, i) => ({
    m: Array.from(packet.metadata.slice(i * 7, i * 7 + 7)),
    v: Array.from(packet.values.slice(i * 41, i * 41 + 41)),
  }));
  const drawing = rows.find(row => row.m[0] === 1 && row.m[2] !== 123);
  assert.equal(drawing.m[3], 0x00ff00, 'current geometry color replaces cached ScreenSprite fields');
  assert.equal(rows[drawing.m[1]].v[6], 0.5);
  assert.equal(drawing.v[6], 1);
  assert.deepEqual(drawing.v.slice(0, 6), [8, 9, 24, 9, 24, 26]);
  assert.deepEqual(drawing.v.slice(15, 17), [8, 26]);
  assert.ok(rows.some(row => row.m[0] === 6));
  assert.ok(rows.some(row => row.m[5] & 1));
  assert.equal(rows.find(row => row.m[2] === 123).m[1], drawing.m[1]);
  for (const property of ['visible', 'renderable']) {
    g[property] = false;
    const hidden = f.render(screen);
    assert.equal(hidden.count, 1, 'hidden Graphics and its subtree produce no drawing');
    g[property] = true;
  }
  g.alpha = 0;
  assert.equal(f.render(screen).count, 1);
  g.alpha = 1; g.clear();
  assert.ok(Array.from(f.render(screen).metadata).includes(123), 'empty geometry retains authored descendants');
  screen.children.length = 0;
  assert.equal(f.render(screen).count, 1, 'removed drawing children leave no phantom screen fill');
});

test('MZ ScreenSprite validates reached child producers and rejects unsupported geometry transactionally', () => {
  const f = harness(), c = f.context;
  for (const name of ['render', '_render', 'renderAdvanced', 'finishPoly',
    '_populateBatches', '_renderBatched', '_renderDirect', 'calculateVertices', 'calculateTints']) {
    const screen = new c.ScreenSprite(), g = screen._graphics;
    g.filters = [new c.PIXI.filters.AlphaFilter(0.5)];
    const original = g[name]; g[name] = function() { return original.apply(this, arguments); };
    const before = f.submissions.length;
    assert.throws(() => f.render(screen), /render\.(render-method|graphics-method)/, name);
    assert.equal(f.submissions.length, before);
    screen.alpha = 0;
    assert.doesNotThrow(() => f.render(screen), 'inactive producer overrides are not reached');
  }
  for (const mutate of [g => { g.shader = {}; }, g => { g.pluginName = 'custom'; },
    g => { g.geometry.updateBatches = function() {}; },
    g => { g.geometry.bounds = { minX: 0, minY: 0, maxX: 1, maxY: 1 }; g.geometry.graphicsData[0].fillStyle.texture = {}; }]) {
    const screen = new c.ScreenSprite(); mutate(screen._graphics);
    const before = f.submissions.length;
    assert.throws(() => f.render(screen), /render\./);
    assert.equal(f.submissions.length, before);
  }
});

// Any other Graphics (plugin gauges, circles, outlines, holes) is drawn on a canvas and shown as
// a sprite, redrawn only when its geometry changes.
test('Graphics other than the ScreenSprite rectangle draw through a canvas', () => {
  const f = harness(), c = f.context;
  const g = new c.PIXI.Graphics();
  g.beginFill(0x00ff00).drawRect(2, 3, 10, 6);
  const data = g.geometry.graphicsData[0];
  data.shape = { type: 2, x: 7, y: 6, radius: 5 };
  data.lineStyle = { visible: true, width: 2, color: 0xff0000, alpha: 1, alignment: 0.5 };
  Object.assign(g.geometry, { dirty: 1, bounds: { minX: 1, minY: 0, maxX: 13, maxY: 12 } });
  const draws = () => f.canvases.flatMap(canvas => canvas.paths || []);
  const OriginalCanvas = c.CanvasElement;
  c.CanvasElement = class extends OriginalCanvas {
    getContext() {
      const ctx = super.getContext(), canvas = this;
      canvas.paths = canvas.paths || [];
      for (const name of ['setTransform', 'clearRect', 'beginPath', 'rect', 'moveTo', 'arc', 'fill', 'stroke'])
        ctx[name] = (...args) => canvas.paths.push([name, name === 'fill' ? ctx.fillStyle : name === 'stroke' ? ctx.strokeStyle : args[0]]);
      return ctx;
    }
  };
  let packet = f.render(g);
  const row = i => Array.from(packet.metadata.slice(i * 7, i * 7 + 7));
  const sprite = Array.from({ length: packet.count }, (_, i) => row(i)).find(m => m[0] === 1);
  assert.ok(sprite, 'a circle with an outline is drawn, not rejected');
  assert.ok(draws().some(([name]) => name === 'arc'));
  assert.ok(draws().some(([name, style]) => name === 'fill' && style === 'rgba(0,255,0,1)'));
  assert.ok(draws().some(([name, style]) => name === 'stroke' && style === 'rgba(255,0,0,1)'));
  const count = draws().length;
  f.render(g);
  assert.equal(draws().length, count, 'unchanged geometry is not redrawn');
  g.geometry.dirty++;
  f.render(g);
  assert.ok(draws().length > count, 'changed geometry is redrawn');
});

test('MZ tiles retain resources on transfer and repaint only at authored uploads', () => {
  const f = harness();
  const layer = new f.context.Tilemap.Layer();
  const image = { width: 48, height: 48, _nativeImage: { handle: 100 } };
  layer._images = [image];
  layer._needsTexturesUpdate = true;
  layer._elements = [[0, 0, 0, 8, 16, 24, 24]];
  const firstStage = new f.context.PIXI.Container();
  firstStage.addChild(layer);
  f.render(firstStage);
  assert.deepEqual(f.created[0].points, [0, 0, 8, 16, 24, 24, 0, 0, 0]);
  firstStage.children.length = 0;
  f.render(firstStage);
  const nextStage = new f.context.PIXI.Container();
  nextStage.addChild(layer);
  f.render(nextStage);
  assert.equal(f.created.length, 1);
  assert.deepEqual(f.released, []);
  image.__pmjsContentRevision = 1;
  f.render(nextStage);
  assert.equal(f.created.length, 1, 'unpublished tileset changes must not alter drawing');
  layer._needsTexturesUpdate = true;
  f.render(nextStage);
  assert.equal(f.created.length, 2);
  assert.deepEqual(f.released, [1]);
  assert.equal(f.canvases[0].released, true);
  layer._elements[0][1] = 24;
  f.render(nextStage);
  assert.equal(f.created.length, 2, 'as in MZ, tiles are read again only after clear()');
  layer._needsVertexUpdate = true;
  f.render(nextStage);
  assert.equal(f.created.at(-1).points[0], 24, 'animation source rectangle must repaint');
  layer.destroy();
  assert.deepEqual(f.released, [1, 2, 3]);
  assert.equal(layer.destroyed, true);
});

test('MZ delayed atlas uploads, empty replacement and half-alpha shadows remain observable', () => {
  const f = harness();
  const layer = new f.context.Tilemap.Layer();
  layer._elements = [[0, 0, 0, 0, 0, 24, 24], [-1, 0, 0, 24, 0, 12, 12]];
  f.render(layer);
  const first = f.created[0];
  assert.equal(first.handles.length, 2);
  assert.deepEqual(f.canvases.find(canvas => canvas.drawCalls.some(call => call[0] === 'rgba(0,0,0,0.5)')).drawCalls, [['rgba(0,0,0,0.5)', 0, 0, 12, 12]]);
  layer._images = [{ width: 48, height: 48, _nativeImage: { handle: 100 } }];
  layer._needsTexturesUpdate = true;
  f.render(layer);
  assert.notEqual(f.created[1].handles[0], first.handles[0]);
  assert.equal(f.created[1].handles[1], first.handles[1], 'shadow texture is independent of tileset readiness');
  layer._elements = [];
  f.render(layer);
  assert.deepEqual(f.released, [1, 2]);
  layer.destroy();
  assert.deepEqual(f.released, [1, 2], 'empty and destroyed layers must not release twice');
  f.context.PMJS.pixi5.releaseRenderer(f.renderOwner);
  assert.equal(f.canvases[2].released, true);
});

test('MZ solid shadows cover their source rectangles as tile sizes grow', () => {
  const f = harness();
  const layer = new f.context.Tilemap.Layer();
  layer._elements = [[-1, 2, 3, 0, 0, 12, 4]];
  layer._needsVertexUpdate = true;
  f.render(layer);
  const shadow = f.canvases[0];
  assert.deepEqual([shadow.width, shadow.height], [14, 7]);
  assert.deepEqual(shadow.drawCalls.at(-1), ['rgba(0,0,0,0.5)', 0, 0, 14, 7]);
  layer._elements = [[-1, 0, 0, 0, 0, 24, 24]];
  layer._needsVertexUpdate = true;
  f.render(layer);
  assert.equal(f.canvases.length, 1);
  assert.deepEqual([shadow.width, shadow.height], [24, 24]);
  assert.deepEqual(shadow.drawCalls.at(-1), ['rgba(0,0,0,0.5)', 0, 0, 24, 24]);
});

test('differently sized shadows share a live handle within one tile-layer creation', () => {
  const f = harness();
  const Canvas = f.context.CanvasElement;
  const live = new Set();
  let next = 10000;
  Canvas.prototype._ensureNativeCanvas = function() {
    if (!this.shadowResource) {
      this.shadowResource = { handle: next++, width: this.width, height: this.height };
      live.add(this.shadowResource.handle);
    }
    return this.shadowResource;
  };
  for (const dimension of ['width', 'height']) {
    Object.defineProperty(Canvas.prototype, dimension, {
      get() { return this['shadow_' + dimension] || 0; },
      set(value) {
        if (this.shadowResource) live.delete(this.shadowResource.handle);
        this.shadowResource = null;
        this['shadow_' + dimension] = value;
      }
    });
  }
  const create = f.context.NativeHost.render.createTileLayer;
  f.context.NativeHost.render.createTileLayer = (points, handles) => {
    assert.ok(handles.every(handle => live.has(handle)), 'all sources survive until native retention');
    return create(points, handles);
  };
  const layer = new f.context.Tilemap.Layer();
  layer._elements = [[-1, 0, 0, 0, 0, 12, 12], [-1, 7, 3, 12, 0, 24, 24]];
  f.render(layer);
  assert.equal(f.created[0].handles.length, 1);
  assert.deepEqual([f.canvases[0].width, f.canvases[0].height], [31, 27]);
  assert.equal(f.canvases[0].drawCalls.length, 1);
});

test('reviewed tile render relocation preserves filter processing; arbitrary overrides reject before submission', () => {
  const f = harness();
  const layer = new f.context.Tilemap.Layer();
  layer._images = [{ width: 24, height: 24, _nativeImage: { handle: 100 } }];
  layer._needsTexturesUpdate = true;
  layer._elements = [[0, 0, 0, 0, 0, 24, 24]];
  layer._render = layer.render;
  layer.render = f.context.PIXI.Container.prototype.render;
  layer.filters = [new f.context.PIXI.filters.AlphaFilter(0.25)];
  const packet = f.render(layer);
  const kinds = Array.from({ length: packet.count }, (_, i) => packet.metadata[i * 7]);
  assert.deepEqual(kinds, [6, 4, 7]);
  layer._render = function() {};
  assert.throws(() => f.render(layer), /render.render-method/);
  assert.equal(f.submissions.length, 1);
});

test('MZ direct tile rendering skips children while the reviewed relocation reaches them', () => {
  const f = harness(), layer = new f.context.Tilemap.Layer();
  const child = f.sprite(321, 1, 2, 3, 4); layer.addChild(child);
  assert.equal(f.render(layer).count, 1, 'stock Layer.render does not draw descendants');
  child.render = function() {};
  assert.doesNotThrow(() => f.render(layer), 'ignored descendants do not reach producer validation');
  layer._render = layer.render; layer.render = f.context.PIXI.Container.prototype.render;
  const before = f.submissions.length;
  assert.throws(() => f.render(layer), /render.render-method/);
  assert.equal(f.submissions.length, before);
  delete child.render;
  assert.ok(Array.from(f.render(layer).metadata).includes(321));
});

function clipsFor(packet, resource) {
  const result = [];
  for (let i = 0; i < packet.count; i++) {
    if (packet.metadata[i * 7] !== 1 || packet.metadata[i * 7 + 2] !== resource) continue;
    let parent = packet.metadata[i * 7 + 1];
    while (parent !== 0xffffffff && !(packet.metadata[parent * 7 + 5] & 1)) {
      parent = packet.metadata[parent * 7 + 1];
    }
    assert.notEqual(parent, 0xffffffff, 'window drawing must have an exclusion clip');
    result.push(Array.from(packet.values.slice(parent * 41 + 17, parent * 41 + 21)));
  }
  return result;
}

test('MZ windows exclude overlaps with disjoint regions, including partial openness', () => {
  for (const openness of [255, 128]) {
    const f = harness();
    const layer = new f.context.WindowLayer();
    const bottom = new f.context.Window(0, 0, 64, 64);
    const top = new f.context.Window(16, 8, 32, 48);
    top.openness = openness;
    bottom.addChild(f.sprite(101, 0, 0, 64, 64));
    top.addChild(f.sprite(102, 16, 8, 32, 48));
    layer.addChild(bottom); layer.addChild(top);
    layer.addChild(f.sprite(103, 0, 0, 1, 1));
    const packet = f.render(layer);
    const drawOrder = Array.from({ length: packet.count }, (_, i) =>
      packet.metadata[i * 7] === 1 ? packet.metadata[i * 7 + 2] : 0).filter(Boolean);
    assert.equal(drawOrder[0], 102);
    assert.equal(drawOrder.at(-1), 103, 'non-window children draw after windows');
    const clips = clipsFor(packet, 101);
    const height = 48 * openness / 255;
    const y1 = 8 + (48 - height) / 2;
    for (let y = 0.5; y < 64; y++) for (let x = 0.5; x < 64; x++) {
      const count = clips.filter(([l, t, r, b]) => x >= l && x < r && y >= t && y < b).length;
      const covered = x >= 16 && x < 48 && y >= y1 && y < y1 + height;
      assert.equal(count, covered ? 0 : 1, `overlap or gap at ${x},${y}`);
    }
    top.drawShape = function() {};
    assert.throws(() => f.render(layer), /render.window-shape/);
    assert.equal(f.submissions.length, 1);
  }
});

test('transform-time client scrolling and neutral AlphaFilter clipping reach the packet', () => {
  const f = harness();
  const stage = new f.context.PIXI.Container();
  const client = new f.context.PIXI.Container();
  const cursor = f.sprite(201, 0, 0, 16, 16);
  client.addChild(cursor); stage.addChild(client);
  client.filters = [new f.context.PIXI.filters.AlphaFilter(1)];
  let updates = 0;
  const retainedParent = {};
  stage.parent = retainedParent;
  stage.updateTransform = () => {
    updates++;
    client.filterArea = { x: 4, y: 6, width: 20, height: 12 };
    client.transform.localTransform.tx = -updates * 8;
    cursor.alpha = updates === 1 ? 0.5 : 0.25;
  };
  const first = f.render(stage);
  const second = f.render(stage);
  assert.equal(updates, 2);
  assert.equal(stage.parent, retainedParent);
  assert.deepEqual(clipsFor(second, 201), [[4, 6, 24, 18]]);
  assert.notDeepEqual(Array.from(first.values), Array.from(second.values));
  assert.ok(!Array.from({ length: second.count }, (_, i) => second.metadata[i * 7]).includes(6),
    'neutral alpha still clips without allocating a filter target');
});

for (const strictCompatibility of [false, true]) {
  test('MZ display gaps preserve legal descendants in production and reject strictly (' + strictCompatibility + ')', () => {
    for (const failure of ['window-shape', 'tile-atlas-size']) {
      const f = harness({ strictCompatibility }), c = f.context;
      const root = new c.PIXI.Container();
      let producer;
      if (failure === 'window-shape') {
        producer = new c.WindowLayer();
        const window = new c.Window(0, 0, 32, 24);
        window.drawShape = () => {};
        window.addChild(f.sprite(101, 0, 0, 8, 8)); producer.addChild(window);
      } else {
        producer = new c.Tilemap.Layer();
        producer._images = [{ width: 1025, height: 24, _nativeImage: { handle: 100 } }];
        producer._needsTexturesUpdate = true; producer._elements = [[0, 0, 0, 0, 0, 24, 24]];
        producer.addChild(f.sprite(101, 0, 0, 8, 8));
      }
      root.addChild(producer); root.addChild(f.sprite(102, 0, 0, 8, 8));
      if (strictCompatibility) {
        assert.throws(() => f.render(root), new RegExp('render.' + failure));
        assert.equal(f.submissions.length, 0);
      } else {
        const packet = f.render(root);
        const handles = Array.from({ length: packet.count }, (_, i) => packet.metadata[i * 7 + 2]).filter(Boolean);
        assert.deepEqual(handles, [101, 102]);
      }
      assert.equal(c.PMJS.compat.count('render.'), 1);
      if (failure === 'tile-atlas-size') {
        assert.equal(producer._needsTexturesUpdate, true);
        assert.equal(f.created.length, 0);
      }
    }
  });
}

test('prepared MZ uploads use immutable logical slots and retain untouched slots and encoded layers', () => {
  const f = harness(), c = f.context;
  const slots = [], released = [];
  c.nativeImageFromResource = resource => {
    const image = { width: resource.width, height: resource.height,
      _nativeImage: resource, _pmjsOwnedTextureSource: true };
    Object.defineProperty(image, 'src', { set() { released.push(resource.handle); } });
    return image;
  };
  c.NativeHost.images = { tileSlot(handle, width, height) {
    const resource = { handle: 900+slots.length, width, height };
    slots.push({ source: handle, resource }); return resource;
  } };
  const layer = new c.Tilemap.Layer();
  layer._images = [{ width: 48, height: 64, _nativeImage: { handle: 100 } },
    { width: 32, height: 32, _nativeImage: { handle: 101 } }];
  layer._elements = [[0, 0, 0, 0, 0, 24, 24], [1, 0, 0, 24, 0, 24, 24]];
  layer._needsTexturesUpdate = true; f.render(layer);
  assert.equal(f.canvases.length, 0, 'qualifying images allocate no 1024 Canvas');
  assert.deepEqual(f.created[0].handles, [900,901]);
  assert.deepEqual(slots.map(slot => [slot.resource.width,slot.resource.height]), [[1024,1024],[1024,1024]]);
  layer._images = [{ width: 48, height: 64, _nativeImage: { handle: 102 } }];
  layer._needsTexturesUpdate = true; f.render(layer);
  assert.deepEqual(f.created[1].handles, [902,901], 'partial upload keeps untouched slot');
  assert.deepEqual(f.created[0].handles, [900,901], 'previously encoded snapshot remains immutable');
  assert.deepEqual(released,[900]);
  c.PMJS.pixi5.releaseRenderer(f.renderOwner);
  assert.deepEqual(released,[900,902,901]);
});

// Graphics and Sprite masks are native alpha masks (a circle portrait frame), inside the
// mask's bounds; sprite masks read the premultiplied red channel, as Pixi 5 and 7 do.
test('Graphics and Sprite masks become native alpha masks within their bounds', () => {
  const f = harness(), c = f.context;
  const masked = new c.PIXI.Container();
  masked.addChild(f.sprite(321, 0, 0, 64, 64));
  const shape = new c.PIXI.Graphics();
  shape.beginFill(0xffffff, 0.3).drawRect(0, 0, 10, 10);
  shape.geometry.graphicsData[0].shape = { type: 2, x: 32, y: 32, radius: 20 };
  Object.assign(shape.geometry, { dirty: 1, bounds: { minX: 12, minY: 12, maxX: 52, maxY: 52 } });
  shape.transform.worldTransform = { a: 1, b: 0, c: 0, d: 1, tx: 5, ty: 7 };
  shape.getBounds = () => ({ x: 17, y: 19, width: 40, height: 40 });
  shape.parent = masked;
  masked.mask = shape;
  const OriginalCanvas = c.CanvasElement;
  c.CanvasElement = class extends OriginalCanvas {
    getContext() {
      const ctx = super.getContext();
      for (const name of ['setTransform', 'clearRect', 'beginPath', 'rect', 'moveTo', 'arc', 'fill', 'stroke']) ctx[name] = () => {};
      return ctx;
    }
  };
  const packet = f.render(masked);
  const rows = Array.from({ length: packet.count }, (_, i) => ({
    m: Array.from(packet.metadata.slice(i * 7, i * 7 + 7)), v: Array.from(packet.values.slice(i * 41, i * 41 + 41)) }));
  const mask = rows.find(row => row.m[0] === 6 && row.m[4] === 3);
  assert.ok(mask, 'an alpha mask group');
  assert.ok(mask.m[2] > 0, 'with the mask image');
  assert.deepEqual(mask.v.slice(7, 13).map(value => value + 0), [1, 0, 0, 1, -5 - 11, -7 - 11], 'screen to mask image: inverse world, less the image origin');
  assert.deepEqual(mask.v.slice(22, 24), [1, 0], 'full alpha, alpha channel');
  assert.ok(rows.some(row => row.m[5] & 1 && row.v[17] === 17 && row.v[18] === 19), 'clipped to the mask bounds');
  assert.ok(rows.some(row => row.m[0] === 7), 'the group closes');
  assert.ok(rows.some(row => row.m[2] === 321), 'the content is drawn');
});

// Karryn's Prison's pixi-apng wraps each APNG frame's predecessors in a masked container; deeper
// nesting than the native renderer takes drops the groups that do not fit instead of the frame.
test('filters and masks nested deeper than the native limit drop only what does not fit', () => {
  const f = harness({ strictCompatibility: false }), c = f.context;
  const root = new c.PIXI.Container();
  let parent = root;
  for (let level = 0; level < 18; level++) {
    const child = new c.PIXI.Container();
    child.filters = [new c.PIXI.filters.AlphaFilter(0.5)];
    parent.addChild(child);
    parent = child;
  }
  parent.addChild(f.sprite(321, 0, 0, 8, 8));
  const packet = f.render(root);
  let depth = 0, deepest = 0, begins = 0, ends = 0;
  for (let i = 0; i < packet.count; i++) {
    const kind = packet.metadata[i * 7];
    if (kind === 6) { begins++; deepest = Math.max(deepest, ++depth); }
    if (kind === 7) { ends++; depth--; }
  }
  assert.deepEqual([deepest, begins, ends], [16, 16, 16]);
  assert.equal(c.PMJS.compat.count('render.filter-depth'), 2);
  assert.ok(Array.from({ length: packet.count }, (_, i) => packet.metadata[i * 7 + 2]).includes(321));
  f.render(root);
  assert.equal(f.submissions.at(-1).count, packet.count, 'the depth is counted afresh each frame');
});

// Pixi draws sprites from their world transform, which games may adjust in updateTransform:
// YEP_CoreEngine floors every Sprite's (Karryn's Prison's edict icons were drawn half a pixel off).
test('sprites are placed by the world transform updateTransform leaves', () => {
  const f = harness(), c = f.context;
  function update(node, p) {
    const l = node.transform.localTransform;
    const w = node.transform.worldTransform = { a: p.a * l.a + p.c * l.b, b: p.b * l.a + p.d * l.b,
      c: p.a * l.c + p.c * l.d, d: p.b * l.c + p.d * l.d, tx: p.a * l.tx + p.c * l.ty + p.tx,
      ty: p.b * l.tx + p.d * l.ty + p.ty };
    node.children.forEach(child => update(child, w));
    if (node instanceof c.PIXI.Sprite) { w.tx = Math.floor(w.tx); w.ty = Math.floor(w.ty); }
  }
  const root = new c.PIXI.Container();
  Object.assign(root.transform.localTransform, { tx: 20.5, ty: 7.25 });
  const icon = f.sprite(321, 134.588, 68, 32, 32);
  root.addChild(icon);
  root.updateTransform = function() { update(this, { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }); };
  const packet = f.render(root);
  let index = Array.from({ length: packet.count }, (_, i) => i).find(i => packet.metadata[i * 7 + 2] === 321);
  let x = 0, y = 0;
  while (index !== 0xffffffff) {
    const v = packet.values.slice(index * 41, index * 41 + 6);
    [x, y] = [v[0] * x + v[2] * y + v[4], v[1] * x + v[3] * y + v[5]];
    index = packet.metadata[index * 7 + 1];
  }
  assert.deepEqual([x, y], [155, 75]);
});

// cacheAsBitmap (Karryn's Prison's pixi-apng caches every tenth frame): drawn as it is until Pixi's
// _initCachedDisplayObject has run, before the next frame, then as its cached sprite alone.
test('a cacheAsBitmap object is cached once outside the scene, then drawn as its sprite', () => {
  const f = harness(), c = f.context;
  const root = new c.PIXI.Container();
  const cached = new c.PIXI.Container();
  Object.assign(cached.transform.localTransform, { tx: 5, ty: 6 });
  cached.alpha = 0.5;
  cached.addChild(f.sprite(321, 0, 0, 8, 8));
  root.addChild(cached);
  const inits = [];
  cached._renderCached = () => {};
  cached.render = cached._renderCached;
  cached._cacheData = { originalRender: c.PIXI.Container.prototype.render };
  cached._initCachedDisplayObject = function(renderer) {
    inits.push(renderer);
    this._cacheData.sprite = f.sprite(777, 0, 0, 8, 8);
  };
  const handles = packet => Array.from({ length: packet.count }, (_, i) => packet.metadata[i * 7 + 2]).filter(Boolean);
  assert.deepEqual(handles(f.render(root)), [321], 'drawn as it is the first time');
  assert.equal(inits.length, 0, 'not while the scene is written');
  c.PMJS.pixi5.cacheBitmaps(f.renderOwner);
  assert.deepEqual(inits, [f.renderOwner]);
  const packet = f.render(root);
  assert.deepEqual(handles(packet), [777]);
  const sprite = Array.from({ length: packet.count }, (_, i) => i).find(i => packet.metadata[i * 7 + 2] === 777);
  assert.deepEqual(Array.from(packet.values.slice(sprite * 41, sprite * 41 + 7)), [1, 0, 0, 1, 5, 6, 0.5],
    'where the object is and as opaque');
  c.PMJS.pixi5.cacheBitmaps(f.renderOwner);
  assert.equal(inits.length, 1, 'cached once');
});

test('mask bounds are read from the transforms of the render, not recomputed', () => {
  const f = harness(), c = f.context;
  const root = new c.PIXI.Container();
  const masked = new c.PIXI.Container();
  masked.addChild(f.sprite(321, 0, 0, 8, 8));
  const mask = new c.PIXI.Container();
  const skips = [];
  mask.isFastRect = () => true;
  mask.transform.worldTransform = { a: 1, b: 0, c: 0, d: 1, tx: 2, ty: 3 };
  mask.getBounds = skip => { skips.push(skip); return { x: 2, y: 3, width: 4, height: 5 }; };
  masked.addChild(mask);
  masked.mask = mask;
  root.addChild(masked);
  f.render(root);
  assert.ok(skips.length && skips.every(Boolean), 'getBounds(true)');
});

// Pixi's cacheAsBitmap draws an object at the origin of its texture through a render transform;
// a mask's clip moves with what it covers.
test('a render transform moves mask clips with the content', () => {
  const f = harness(), c = f.context;
  const masked = new c.PIXI.Container();
  masked.addChild(f.sprite(321, 0, 0, 8, 8));
  const mask = new c.PIXI.Container();
  mask.isFastRect = () => true;
  mask.transform.worldTransform = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
  mask.getBounds = () => ({ x: 2, y: 3, width: 4, height: 5 });
  masked.addChild(mask);
  masked.mask = mask;
  c.pmjsPixi5RenderScene(masked, null, 2, { width: 64, height: 64 }, f.renderOwner, false, [1, 0, 0, 1, -4, -6]);
  const packet = f.submissions.at(-1);
  const clip = Array.from({ length: packet.count }, (_, i) => i).find(i => packet.metadata[i * 7 + 5] & 1);
  assert.deepEqual(Array.from(packet.values.slice(clip * 41 + 17, clip * 41 + 21)), [0, 0, 8, 10],
    'bounds less the transform\'s 2, 3 pixel offset, at resolution 2');
});

test('a render transform moves alpha masks with the content', () => {
  const f = harness(), c = f.context;
  const masked = new c.PIXI.Container();
  masked.addChild(f.sprite(321, 0, 0, 64, 64));
  const shape = new c.PIXI.Graphics();
  shape.beginFill(0xffffff, 0.3).drawRect(0, 0, 10, 10);
  shape.geometry.graphicsData[0].shape = { type: 2, x: 32, y: 32, radius: 20 };
  Object.assign(shape.geometry, { dirty: 1, bounds: { minX: 12, minY: 12, maxX: 52, maxY: 52 } });
  shape.transform.worldTransform = { a: 1, b: 0, c: 0, d: 1, tx: 5, ty: 7 };
  shape.getBounds = () => ({ x: 17, y: 19, width: 40, height: 40 });
  shape.parent = masked;
  masked.mask = shape;
  const OriginalCanvas = c.CanvasElement;
  c.CanvasElement = class extends OriginalCanvas {
    getContext() {
      const ctx = super.getContext();
      for (const name of ['setTransform', 'clearRect', 'beginPath', 'rect', 'moveTo', 'arc', 'fill', 'stroke']) ctx[name] = () => {};
      return ctx;
    }
  };
  c.pmjsPixi5RenderScene(masked, null, 2, { width: 64, height: 64 }, f.renderOwner, false, [1, 0, 0, 1, -4, -6]);
  const packet = f.submissions.at(-1);
  const mask = Array.from({ length: packet.count }, (_, i) => i).find(i => packet.metadata[i * 7] === 6 && packet.metadata[i * 7 + 4] === 3);
  assert.deepEqual(Array.from(packet.values.slice(mask * 41 + 7, mask * 41 + 13), value => value + 0), [1, 0, 0, 1, -3 - 11, -4 - 11],
    'the mask is placed 2, 3 pixels up and left, as its content');
});

// pixi-apng (Karryn's Prison's cut-ins) wraps each frame's predecessors in a container masked by the
// animation's rectangle less the frame's. One target for the chain, each hole cleared after what it
// masks, instead of a target per mask; a masked container after other content in a target gets its own.
test('rectangle masks with a rectangular hole share one target and clear their holes', () => {
  const f = harness(), c = f.context;
  function holeMask(owner, x, y, width, height) {
    const mask = new c.PIXI.Graphics();
    mask.beginFill(0xffffff).drawRect(0, 0, 64, 64);
    mask.geometry.graphicsData[0].holes.push({ shape: { x, y, width, height, type: 1 }, matrix: null });
    mask.renderable = false;
    owner.addChild(mask);
    owner.mask = mask;
  }
  const t1 = new c.PIXI.Container();
  t1.addChild(f.sprite(100, 0, 0, 64, 64));
  holeMask(t1, 8, 8, 16, 16);
  const t2 = new c.PIXI.Container();
  t2.addChild(t1);
  t2.addChild(f.sprite(101, 8, 8, 16, 16));
  const t3 = new c.PIXI.Container();
  t3.addChild(f.sprite(103, 0, 0, 64, 64));
  holeMask(t3, 1, 1, 1, 1);
  t2.addChild(t3);
  holeMask(t2, 4, 40, 8, 8);
  const frame = new c.PIXI.Container();
  frame.addChild(t2);
  frame.addChild(f.sprite(102, 4, 40, 8, 8));
  const root = new c.PIXI.Container();
  root.addChild(f.sprite(200, 0, 0, 4, 4));
  const later = new c.PIXI.Container();
  later.addChild(f.sprite(201, 0, 0, 64, 64));
  holeMask(later, 0, 0, 2, 2);
  root.addChild(frame);
  frame.addChild(later);
  const packet = f.render(root, 64, 64);
  const rows = Array.from({ length: packet.count }, (_, i) => ({
    kind: packet.metadata[i * 7], handle: packet.metadata[i * 7 + 2], filter: packet.metadata[i * 7 + 4],
    clear: Array.from(packet.values.slice(i * 41 + 7, i * 41 + 9)).concat(Array.from(packet.values.slice(i * 41 + 13, i * 41 + 15))) }));
  const sequence = rows.filter(row => row.kind !== 0).map(row =>
    row.kind === 1 ? row.handle : row.kind === 10 ? 'clear ' + row.clear.join(',') : row.kind === 6 ? 'begin ' + row.filter : 'end');
  assert.deepEqual(sequence, [200, 'begin 20', 100, 'clear 8,8,16,16', 101,
    'begin 20', 103, 'clear 1,1,1,1', 'end', 'clear 4,40,8,8', 'end', 102,
    'begin 20', 201, 'clear 0,0,2,2', 'end']);
  assert.ok(!rows.some(row => row.kind === 6 && row.filter === 3), 'no alpha mask');
});

test('a Graphics mask is drawn no larger than it shows', () => {
  // Corruption of Belrand clips 3000 px Spine art shown at a quarter of its size, every frame.
  const f = harness(), c = f.context;
  c.CanvasElement.prototype.getContext = () => ({ setTransform() {}, clearRect() {} });
  const shape = new c.PIXI.Graphics();
  shape.finishPoly = () => {};
  shape.geometry.bounds = { minX: 0, minY: 0, maxX: 998, maxY: 498 };
  shape.geometry.graphicsData = [];
  const size = scale => {
    const entry = c.PMJS.pixi5.graphicsMask(shape, scale);
    return [entry.canvas.width, entry.canvas.height, entry.resolution];
  };
  assert.deepEqual(size(1), [1000, 500, 1]);
  assert.deepEqual(size(3), [1000, 500, 1]);
  assert.deepEqual(size(0.6), [1000, 500, 1]);
  assert.deepEqual(size(0.23), [250, 125, 0.25]);
});
