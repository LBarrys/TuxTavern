'use strict';

// Draws an error message, with a Retry button if asked, and returns the button's rectangle.
(function() {
  globalThis.PMJS = globalThis.PMJS || {};
  PMJS.rpgmaker = PMJS.rpgmaker || {};
  PMJS.rpgmaker.paintError = function(canvas, width, height, font, message, retry) {
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    var context = canvas.getContext('2d');
    context.clearRect(0, 0, width, height);
    context.fillStyle = 'rgba(0,0,0,0.9)';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#ffffff';
    context.font = font;
    context.textBaseline = 'top';
    var fallback = false;
    try { context.measureText('Retry'); } catch (_) { fallback = true; }
    function measure(text) { return fallback ? text.length * 12 : context.measureText(text).width; }
    function text(text, x, y) {
      if (fallback) PMJS.web.fallbackText(context, text, x, y);
      else context.fillText(text, x, y);
    }
    var margin = Math.min(24, width / 8), y = margin;
    message.split('\n').forEach(function(line) {
      var rest = line;
      do {
        var count = rest.length;
        while (count > 1 && measure(rest.slice(0, count)) > width - margin * 2) count--;
        text(rest.slice(0, count), margin, y);
        rest = rest.slice(count);
        y += 25;
      } while (rest && y < height - 80);
    });
    if (!retry) return null;
    var buttonWidth = Math.min(180, width - margin * 2);
    var buttonY = Math.max(margin, height - 64);
    var button = { x: (width - buttonWidth) / 2, y: buttonY, width: buttonWidth, height: 40 };
    context.fillStyle = '#404040';
    context.fillRect(button.x, buttonY, buttonWidth, 40);
    context.fillStyle = '#ffffff';
    context.textAlign = 'center';
    if (fallback) text('Retry', width / 2 - measure('Retry') / 2, buttonY + 8);
    else text('Retry', width / 2, buttonY + 8);
    context.textAlign = 'start';
    return button;
  };
})();
