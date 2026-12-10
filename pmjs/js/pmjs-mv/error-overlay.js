'use strict';

// NW.js shows MV's errors, and a failed load's Retry button, in Graphics._errorPrinter, an HTML
// element over the game (error plugins such as CustomizeErrorScreen write there too). It is drawn
// here, over the game's last frame (as upstream af6d7f8).
(function() {
  var shown = '', canvas = null, button = null, bounds = null, lastInput = null;

  function message(html) {
    var entities = { lt: '<', gt: '>', quot: '"', nbsp: ' ', amp: '&' };
    return html.replace(/<button[\s\S]*?<\/button>/gi, '').replace(/<br\s*\/?>|<\/(?:div|p)>/gi, '\n')
      .replace(/<[^>]*>/g, '').replace(/&(lt|gt|quot|nbsp|amp);/g, function(_, name) { return entities[name]; })
      .replace(/\s+$/, '');
  }

  function hide() {
    shown = '';
    button = bounds = null;
    if (!canvas) return;
    NativeHost.render.setPresentationLayers(1, 0, 0, 0, 0);
    canvas._releaseNativeCanvas();
    canvas = null;
  }

  function present() {
    var printer = typeof Graphics !== 'undefined' && Graphics._errorPrinter;
    var html = printer && printer.innerHTML;
    if (!html) { if (shown) hide(); return; }
    var width = Graphics.width || 816, height = Graphics.height || 624;
    if (shown !== html) {
      shown = html;
      button = Array.prototype.find.call(printer.children, function(child) { return child.tagName === 'BUTTON'; });
      console.error('[pmjs] ' + message(html));
      if (!canvas) canvas = document.createElement('canvas');
      bounds = PMJS.rpgmaker.paintError(canvas, width, height, '20px GameFont, sans-serif', message(html), !!button);
    }
    NativeHost.render.setPresentationLayers(1, 0, 0, canvas._ensureNativeCanvas().handle, 1);
  }

  function retry() {
    ['mousedown', 'click'].forEach(function(type) {
      if (button) button.dispatchEvent({ type: type, preventDefault: function() {}, stopPropagation: function() {} });
    });
  }

  document.addEventListener('mousedown', function(event) {
    if (bounds && !event.button && event.pageX >= bounds.x && event.pageX < bounds.x + bounds.width &&
        event.pageY >= bounds.y && event.pageY < bounds.y + bounds.height) retry();
  });

  document.addEventListener('keydown', function(event) {
    if (button && !event.repeat && (event.keyCode === 13 || event.keyCode === 32)) {
      event.preventDefault();
      retry();
    }
  });

  PMJS.web.input.addEventListener('snapshot', function(event) {
    var input = event.snapshot;
    if (input === lastInput) return;
    lastInput = input;
    if (button && input.windowFocused !== false && (input.gamepads || []).some(function(pad) {
      return (pad.buttonsPressed || []).some(function(index) { return Input.gamepadMapper[index] === 'ok'; });
    })) retry();
  });

  PMJS.mv = PMJS.mv || {};
  PMJS.mv.presentError = present;
})();
