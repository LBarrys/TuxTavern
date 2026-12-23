'use strict';

// CSS cursors, shown as NW.js shows them (Secret Dawn's Md_CursorControl sets the body's cursor to
// url('icon/cursor/default.png'), auto). The pointer is over the game canvas, so the cursor is the
// inline style.cursor of the canvas or the nearest element above it that sets one. As in Chromium,
// an image over 128 pixels, or one that fails to load, falls back to the next value in the list.
(function() {
  var values = new WeakMap();
  var images = new Map();
  var queued = false, applied = null, generation = 0;

  function cursorValue(style) { return values.get(style) || ''; }
  Object.defineProperty(CSSStyleDeclaration.prototype, 'cursor', {
    configurable: true,
    get: function() { return cursorValue(this); },
    set: function(value) {
      value = value === null || value === undefined ? '' : String(value).trim();
      if (value === cursorValue(this)) return;
      if (value) values.set(this, value); else values.delete(this);
      if (!queued) { queued = true; Promise.resolve().then(apply); }
    }
  });
  // cursor is an accessor, not an own property, so cssText and removeProperty handle it here.
  var cssText = Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, 'cssText');
  Object.defineProperty(CSSStyleDeclaration.prototype, 'cssText', {
    configurable: true,
    get: function() {
      var text = cssText.get.call(this), cursor = cursorValue(this);
      return cursor ? (text ? text + ' ' : '') + 'cursor: ' + cursor + ';' : text;
    },
    set: function(text) { this.cursor = ''; cssText.set.call(this, text); }
  });
  var removeProperty = CSSStyleDeclaration.prototype.removeProperty;
  CSSStyleDeclaration.prototype.removeProperty = function(name) {
    if (String(name) !== 'cursor') return removeProperty.call(this, name);
    var previous = this.cursor;
    this.cursor = '';
    return previous;
  };

  function effectiveCursor() {
    var doc = globalThis.document;
    var nodes = [];
    var start = doc.getElementById('UpperCanvas') || doc.getElementById('gameCanvas') ||
      doc.getElementById('GameCanvas') || doc.body;
    for (var node = start; node && node.style; node = node.parentNode) nodes.push(node);
    [doc.body, doc.documentElement].forEach(function(node) { if (nodes.indexOf(node) < 0) nodes.push(node); });
    for (var i = 0; i < nodes.length; ++i) {
      var value = nodes[i].style.cursor;
      if (value && value !== 'inherit') return value; // cursor inherits; '' is unset
    }
    return 'auto';
  }

  // "url(a.png) 4 4, url('b.png'), pointer" -> [{ url, x, y }, ..., { keyword }]
  function parseCursor(value) {
    var parts = [], depth = 0, start = 0;
    for (var i = 0; i <= value.length; ++i) {
      var c = value[i];
      if (c === '(') ++depth;
      else if (c === ')') --depth;
      else if ((c === ',' && depth === 0) || i === value.length) { parts.push(value.slice(start, i).trim()); start = i + 1; }
    }
    return parts.filter(Boolean).map(function(part) {
      var match = /^url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)\s*(?:(-?[\d.]+)\s+(-?[\d.]+))?$/i.exec(part);
      if (!match) return { keyword: part.toLowerCase() };
      var url = match[1] !== undefined ? match[1] : match[2] !== undefined ? match[2] : match[3];
      return { url: url, x: match[4] !== undefined ? Math.round(Number(match[4])) || 0 : 0,
        y: match[5] !== undefined ? Math.round(Number(match[5])) || 0 : 0 };
    });
  }

  function loadImage(part) {
    var key = part.url + ' ' + part.x + ' ' + part.y;
    if (!images.has(key)) images.set(key, new Promise(function(resolve) {
      var image = new Image();
      image.onload = function() {
        try {
          var width = image.naturalWidth || image.width, height = image.naturalHeight || image.height;
          if (!width || !height || width > 128 || height > 128) return resolve(null);
          var canvas = document.createElement('canvas');
          canvas.width = width; canvas.height = height;
          var context = canvas.getContext('2d');
          context.drawImage(image, 0, 0);
          var data = context.getImageData(0, 0, width, height).data;
          canvas.width = canvas.height = 0;
          resolve({ width: width, height: height, hotX: part.x, hotY: part.y, data: data });
        } catch (error) {
          console.warn('[pmjs] cursor ' + part.url + ': ' + error.message);
          resolve(null);
        }
      };
      image.onerror = function() { resolve(null); };
      image.src = part.url;
    }));
    return images.get(key);
  }

  function setNativeCursor(cursor) {
    var runtime = globalThis.NativeHost && NativeHost.runtime;
    if (!runtime || typeof runtime.setCursor !== 'function') return;
    try { runtime.setCursor(cursor); }
    catch (error) { console.warn('[pmjs] cursor: ' + error.message); }
  }

  function apply() {
    queued = false;
    var value = effectiveCursor();
    if (value === applied) return;
    applied = value;
    var current = ++generation;
    var parts = parseCursor(value);
    (function next(index) {
      if (current !== generation) return;
      var part = parts[index];
      if (!part) return setNativeCursor('auto');
      if (!part.url) return setNativeCursor(part.keyword);
      loadImage(part).then(function(cursor) {
        if (current !== generation) return;
        if (cursor) setNativeCursor(cursor); else next(index + 1);
      });
    })(0);
  }
})();
