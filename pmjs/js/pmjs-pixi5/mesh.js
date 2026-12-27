'use strict';

// PIXI.Mesh and SimpleMesh with Pixi's own material, as pixi-spine draws its mesh attachments
// (Corruption of Belrand's PictureSpine characters are made of nothing else).
(function() {
  var Mesh = PIXI.Mesh, MeshMaterial = PIXI.MeshMaterial;
  if (!Mesh || !MeshMaterial) return;
  var pixi = PMJS.pixi5;
  var meshes = new WeakMap();
  function release(handle) { NativeHost.render.releaseMesh(handle); }
  var finalizer = new FinalizationRegistry(function(entry) {
    try { if (entry.handle) release(entry.handle); } catch (_) { /* the renderer is gone */ }
  });

  function same(a, b) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  function drop(mesh) {
    var entry = meshes.get(mesh);
    if (!entry) return;
    meshes.delete(mesh);
    finalizer.unregister(mesh);
    if (entry.handle) release(entry.handle);
  }
  function encode(mesh) {
    var material = mesh.shader, strip = mesh.drawMode === PIXI.DRAW_MODES.TRIANGLE_STRIP;
    if (!(material instanceof MeshMaterial) || !material.batchable || mesh.start || mesh.size ||
        !strip && mesh.drawMode !== PIXI.DRAW_MODES.TRIANGLES) pixi.rejectRender('render.mesh', mesh);
    var texture = material.texture, base = texture && texture.baseTexture;
    var native = base && texture.valid !== false ? pixi.nativeSource(pixi.textureSource(base)) : null;
    var positions = mesh.geometry.buffers[0].data, indices = mesh.geometry.indexBuffer.data;
    if (!native || positions.length < 6 || indices.length < 3) return { kind: 0, resource: 0 };
    if (material.uvMatrix) material.uvMatrix.update();
    mesh.calculateUvs();
    var uvs = mesh.uvs, entry = meshes.get(mesh);
    if (!entry || entry.image !== native.handle || entry.strip !== strip || !same(entry.positions, positions) ||
        !same(entry.uvs, uvs) || !same(entry.indices, indices)) {
      if (!entry) {
        entry = {};
        meshes.set(mesh, entry);
        finalizer.register(mesh, entry, mesh);
      }
      var previous = entry.handle;
      entry.handle = 0;
      if (previous) release(previous);
      entry.image = native.handle; entry.strip = strip;
      entry.positions = Float32Array.from(positions);
      entry.uvs = Float32Array.from(uvs);
      entry.indices = Uint32Array.from(indices);
      entry.handle = NativeHost.render.createMesh(entry.image, entry.positions, entry.uvs, entry.indices, strip ? 0 : 1);
    }
    return { kind: 8, resource: entry.handle, nearest: base.scaleMode === PIXI.SCALE_MODES.NEAREST };
  }
  [Mesh, PIXI.SimpleMesh].forEach(function(type) {
    if (type) pixi.registerRenderContract(type.prototype, { encode: encode });
  });
  if (PMJS.methods) {
    PMJS.methods.wrap({ key: 'PIXI.Mesh.destroy.native-mesh', id: 'pixi5-mesh-release',
      getTarget: function() { return Mesh.prototype; }, method: 'destroy',
      wrap: function(original) {
        return function() {
          drop(this);
          return original.apply(this, arguments);
        };
      }
    });
  }
})();
