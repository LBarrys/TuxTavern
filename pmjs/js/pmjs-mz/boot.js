'use strict';

(function() {
  // In NW.js the plugins are scripts that hold up the page's load event, so window.onload and load
  // listeners run once they have loaded, before Scene_Boot. Secret Dawn's Md_Core marks itself
  // initialized there; without it, Md_CursorControl never sets its cursors.
  function dispatchWindowLoad() {
    if (typeof window === 'undefined') return;
    if (typeof window.onload === 'function') window.onload();
    if (typeof window.dispatchEvent === 'function') window.dispatchEvent({ type: 'load', target: window });
  }

  function start() {
    globalThis.pmjsPrepareRpgMakerBoot();
    dispatchWindowLoad();
    SceneManager.run(Scene_Boot);
    globalThis.pmjsRpgMakerBootStarted();
  }

  globalThis.pmjsMzStart = start;
})();
