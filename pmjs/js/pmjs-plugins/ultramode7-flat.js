'use strict';

// UltraMode7 (Blizzard) for MV replaces pixi-tilemap's WebGL renderer with raw GL shaders. PMJS draws
// tile layers natively and stops at a replaced tile renderer, so no map drawn with the plugin loaded,
// Mode 7 or not. The plugin stays loaded (its commands and script calls work) with the stock tile
// methods back and Mode 7 off: those maps are drawn flat, from above, like any other.
// After PortMaster's Blackmoon Prophecy Remake port (ultramode7-flat.js, MIT).
(function() {
  var ID = 'pmjs.adapter.ultramode7-flat';
  var stock = [];

  function keep(prototype, names) {
    if (!prototype) return;
    names.forEach(function(name) {
      if (Object.prototype.hasOwnProperty.call(prototype, name)) {
        stock.push({ prototype: prototype, name: name, method: prototype[name] });
      }
    });
  }

  PMJS.phases.on('beforePlugins', ID, function() {
    // MZ has no PIXI.tilemap; its UltraMode7 is another plugin.
    if (typeof PIXI === 'undefined' || !PIXI.tilemap) return;
    keep(typeof Tilemap === 'function' && Tilemap.prototype, ['initialize']);
    keep(typeof ShaderTilemap === 'function' && ShaderTilemap.prototype,
      ['updateTransform', '_createLayers', '_paintAllTiles']);
    keep(PIXI.tilemap.RectTileLayer && PIXI.tilemap.RectTileLayer.prototype,
      ['renderWebGL', 'renderWebGLCore', 'destroyVb']);
    keep(PIXI.tilemap.TileRenderer && PIXI.tilemap.TileRenderer.prototype,
      ['onContextChange', 'bindTextures', 'destroy', 'getShader', 'getVb']);
  });

  PMJS.phases.on('afterGuestPlugins', ID, function() {
    if (!stock.length || typeof UltraMode7 === 'undefined' || !UltraMode7 ||
        typeof Game_Map !== 'function' || typeof Game_Map.prototype.setupUltraMode7 !== 'function') return;
    stock.forEach(function(entry) { entry.prototype[entry.name] = entry.method; });
    UltraMode7.isActive = function() { return false; };

    var setup = Game_Map.prototype.setupUltraMode7;
    Game_Map.prototype.setupUltraMode7 = function() {
      var result = setup.apply(this, arguments);
      this._useUltraMode7 = false;
      return result;
    };
    // A save made with Mode 7 on, in NW.js, brings its flag along.
    var extract = DataManager.extractSaveContents;
    DataManager.extractSaveContents = function() {
      var result = extract.apply(this, arguments);
      if (typeof $gameMap !== 'undefined' && $gameMap) $gameMap._useUltraMode7 = false;
      return result;
    };
    console.log('[pmjs] UltraMode7: its maps are drawn flat, from above');
  });
})();
