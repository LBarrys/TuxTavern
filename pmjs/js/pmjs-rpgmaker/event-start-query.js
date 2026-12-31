'use strict';
// Game_Map.isAnyEventStarting without building the list of events first (upstream PMJS 542a98b).
// Corruption of Belrand asks it 174 times a frame. Only for the stock methods.
(function() {
  var id = 'rpgmaker.event-start-query';
  PMJS.optimizations.register({ id: id, owner: 'pmjs-rpgmaker', fallback: 'ordinary event-start query' });
  PMJS.phases.on('beforeBoot', id, function() {
    if (!PMJS.optimizations.isEnabled(id)) return;
    var prototype = Game_Map.prototype;
    var original = prototype.isAnyEventStarting, events = prototype.events;
    var isStarting = Game_Event.prototype.isStarting;
    function stock(method, digests) {
      return typeof method === 'function' && PMJS.methods.matchesText(PMJS.methods.sourceOf(method), digests);
    }
    // MV, then MZ.
    if (!stock(original, ['aa5b3505b08fcf37ac87cef06c2661e1ecf4e907892d4bbb87807ebe365ce70b', '9877419cd13e45a15b929c8335d6293fe365d178e2aa04389b4a2025a1827bdc']) ||
        !stock(events, ['506f1ee64fd3bfb33a91e517d0dd955534d0979c8e7696d4cfcb7f3c3b694994', '6651b3a8cae692b3f95f941d54c2d2acd988d6369e381d1bb02bedaa30639686']) ||
        !stock(isStarting, ['4a995e3fa2429ae7283c2a0a343940e0c27ca7cd54841a6115262f979b736e79',
          '7db62d56bfa9154ea9f027bc32e1fbf611e87c29edf89a97fd6527aeb0e77914'])) {
      PMJS.optimizations.refuse(id, 'unrecognized event-start methods');
      return;
    }
    prototype.isAnyEventStarting = function() {
      var list = this._events;
      if (this.events !== events || !Array.isArray(list)) return original.apply(this, arguments);
      for (var index = 0; index < list.length; index++) {
        var event = list[index];
        if (!event) continue;
        if (event.isStarting !== isStarting) return original.apply(this, arguments);
        if (event._starting) return true;
      }
      return false;
    };
  });
})();
