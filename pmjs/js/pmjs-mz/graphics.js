'use strict';

(function() {
  var errorView = null;
  var lastInput = null;

  function retryButton() {
    var children = Graphics._errorPrinter && Graphics._errorPrinter.children || [];
    return children.find(function(child) { return child.id === 'retryButton'; });
  }

  function retry() {
    var button = errorView && retryButton();
    if (button) button.dispatchEvent({ type: 'click' });
  }

  function releaseError() {
    if (errorView && errorView.canvas) errorView.canvas._releaseNativeCanvas();
    errorView = null;
  }

  // MZ sizes the screen in Scene_Boot.start; a load error before that (Corrupted Seas' title
  // picture) would paint into an empty canvas. NW.js shows its error at the window's size.
  function screenSize() {
    return { width: Graphics.width || innerWidth, height: Graphics.height || innerHeight };
  }

  function paintError() {
    if (!errorView) return;
    var size = screenSize(), width = size.width, height = size.height;
    var canvas = errorView.canvas;
    if (!canvas) canvas = errorView.canvas = document.createElement('canvas');
    errorView.button = PMJS.rpgmaker.paintError(canvas, width, height, '20px rmmz-mainfont, GameFont, sans-serif',
      errorView.name + '\n' + errorView.message, !!retryButton());
    errorView.width = width;
    errorView.height = height;
  }

  function updateLayers() {
    var canvas = Graphics._canvas;
    if (!canvas) return;
    var size = screenSize();
    if (errorView && (errorView.width !== size.width || errorView.height !== size.height)) paintError();
    PMJS.web.presentation.setLayers(canvas, typeof Video !== 'undefined' && Video._element,
      errorView && errorView.canvas);
    PMJS.web.presentation.setHitRegion(errorView && retryButton(), canvas,
      errorView && errorView.button);
  }

  function updatePresentation() {
    updateLayers();
    PMJS.web.presentation.sync();
  }

  PMJS.mz = PMJS.mz || {};
  PMJS.mz.graphics = PMJS.mz.graphics || {};
  PMJS.mz.graphics.updatePresentation = updatePresentation;

  PMJS.web.input.addEventListener('snapshot', function(event) {
    updateLayers();
    var input = event.snapshot;
    if (input === lastInput) return;
    lastInput = input;
    if (input.windowFocused !== false && errorView && (input.gamepads || []).some(function(pad) {
      return (pad.buttonsPressed || []).some(function(button) {
        return typeof Input !== 'undefined' && Input.gamepadMapper[button] === 'ok';
      });
    })) retry();
  });

  document.addEventListener('keydown', function(event) {
    if (errorView && !event.repeat && (event.keyCode === 13 || event.keyCode === 32)) {
      event.preventDefault();
      retry();
    }
  });

  ['printError', 'showRetryButton', 'eraseError'].forEach(function(method) {
    PMJS.methods.wrap({ key: 'mz.graphics.' + method, id: 'pmjs-mz.graphics.' + method, getTarget: function() { return Graphics; },
      method: method, wrap: function(original) { return function(name, message) {
        var result = original.apply(this, arguments);
        if (method === 'printError') {
          releaseError();
          errorView = { name: String(name || ''), message: String(message || '') };
        } else if (method === 'eraseError') releaseError();
        paintError();
        updatePresentation();
        return result;
      }; } });
  });
})();
