'use strict';

// KNS_HnLight (Nymphomania Priestess) redraws its darkness on a canvas every other frame: a dark
// fill with every light screen-blended onto it. A town map has some 28 lights, each a 100 px image
// drawn at 700 px: 8 million canvas pixels per redraw, which NW.js draws on the GPU but the CPU
// canvas takes some 80 ms for. Here the dark fill and the lights are sprites, blended on the GPU
// and multiplied over the map as one layer, as the plugin's canvas is.
(function() {
  var id = 'plugins.kns.hn-light-sprites';
  PMJS.plugins.registerOptimization('KNS_HnLight', {
    id: id, owner: 'plugins/kns/hn-light', fallback: 'KNS_HnLight canvas light layer'
  });
  PMJS.plugins.onLoaded('KNS_HnLight', 'pmjs.adapter.kns-hn-light', function() {
    if (!PMJS.optimizations.isEnabled(id)) return;
    if (typeof Spriteset_KnsLight !== 'function' || !PIXI.filters || !PIXI.filters.VoidFilter) {
      PMJS.optimizations.refuse(id, 'KNS_HnLight light layer unavailable');
      return;
    }
    var proto = Spriteset_KnsLight.prototype;
    if (!PMJS.methods.matchesSource(proto.updateBitmap,
        'eea6a01bab466a20e84547cc1c933f3d5b55c76c2d02369c351375afad6040ac') ||
        !PMJS.methods.matchesSource(proto.drawLight,
          'ddc5fab12461aa91e05ee29e72ef154486a242536421f8678243c49ab7b084c8')) {
      PMJS.optimizations.refuse(id, 'unrecognized KNS_HnLight light drawing');
      return;
    }
    // The canvas draws lights smoothed.
    KNS_HnLight.param.LIGHTS.forEach(function(light) { light.bitmap.smooth = true; });

    proto.updateBitmap = function() {
      if (!this._pmjsLights) {
        // The plugin's screen-sized canvas keeps only the dark fill, drawn once.
        this.bitmap.fillAll(KNS_HnLight.param.DARK_COLOR);
        var layer = new PIXI.filters.VoidFilter();
        layer.blendMode = this.blendMode;
        this.blendMode = PIXI.BLEND_MODES.NORMAL;
        this.filters = [layer];
        this.filterArea = new PIXI.Rectangle(0, 0, this.bitmap.width, this.bitmap.height);
        this._pmjsLights = [];
      }
      this._pmjsLightCount = 0;
      this._knsFrame = Graphics.frameCount >> 2;
      this.drawLight($gamePlayer);
      $gamePlayer.followers().forEach(this.drawLight, this);
      $gameMap.events().forEach(this.drawLight, this);
      for (var i = this._pmjsLightCount; i < this._pmjsLights.length; i++) this._pmjsLights[i].visible = false;
    };

    // Where the plugin draws a light on its canvas, a sprite takes its place.
    proto.drawLight = function(ev) {
      var light = ev.knsGetLightData();
      if (!light) return;
      var bmp = light.bitmap;
      var dh = Math.floor(bmp.height * light.zoom);
      var dy = Math.floor(ev.screenY() - dh * 0.5) + light.offset_y;
      if (dy > this.bitmap.height || dy + dh < 0) return;
      var sw = Math.floor(bmp.width / light.cells);
      var dw = Math.floor(sw * light.zoom);
      var dx = Math.floor(ev.screenX() - dw * 0.5);
      if (dx > this.bitmap.width || dx + dw < 0) return;
      var sprite = this._pmjsLights[this._pmjsLightCount++];
      if (!sprite) {
        sprite = new Sprite();
        sprite.blendMode = PIXI.BLEND_MODES.SCREEN;
        this._pmjsLights.push(sprite);
        this.addChild(sprite);
      }
      sprite.bitmap = bmp;
      sprite.setFrame((this._knsFrame % light.cells) * sw, 0, sw, bmp.height);
      sprite.move(dx, dy);
      sprite.scale.x = dw / sw;
      sprite.scale.y = dh / bmp.height;
      sprite.visible = true;
    };
  });
})();
