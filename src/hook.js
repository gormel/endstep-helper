// Runs in the page (MAIN world) before the site's own code.
// Watches the game WebSocket and forwards game messages to the content script.
// It only reads what the server already sends to this player.
(() => {
  if (window.__endstepHelperHooked) return;
  window.__endstepHelperHooked = true;

  const FORWARD = new Set([
    'GAME_STATE', 'GAME_DELTA', 'GAME_EVENT', 'GAME_OVER',
    'GAME_STARTED', 'ATTACHED', 'ACTION_ERROR', 'ACTION_REFUSED', 'GAME_GONE'
  ]);
  const seen = new WeakSet();

  const post = (dir, msg) =>
    window.postMessage({ __endstepHelper: true, dir, msg }, location.origin);

  const watch = (ws) => {
    if (seen.has(ws)) return;
    seen.add(ws);
    ws.addEventListener('message', (e) => {
      if (typeof e.data !== 'string') return;
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m && FORWARD.has(m.type)) post('in', m);
    });
  };

  const Native = window.WebSocket;
  function Wrapped(url, protocols) {
    const ws = protocols === undefined ? new Native(url) : new Native(url, protocols);
    watch(ws);
    return ws;
  }
  Wrapped.prototype = Native.prototype;
  Object.setPrototypeOf(Wrapped, Native);
  window.WebSocket = Wrapped;

  // Also note what the client sends (action types only), for the event log.
  const send = Native.prototype.send;
  Native.prototype.send = function (data) {
    watch(this);
    if (typeof data === 'string' && data.includes('GAME_ACTION')) {
      try {
        const m = JSON.parse(data);
        if (m.type === 'GAME_ACTION') post('out', { type: 'GAME_ACTION', payload: { type: m.payload?.type } });
      } catch { /* ignore */ }
    }
    return send.call(this, data);
  };
})();
