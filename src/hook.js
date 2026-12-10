// Runs in the page (MAIN world) before the site's own code.
// Watches the game WebSocket and forwards its messages to the content script,
// for the helper and for the bug log. It only reads what the server already sends to this player.
// Sign-in tickets and tokens are cut out here, so they never reach the log.
(() => {
  if (window.__betterEndstepHooked) return;
  window.__betterEndstepHooked = true;

  // Frequent messages that say nothing about the game.
  const SKIP = new Set(['PING', 'PONG', 'LISTS_INTEREST', 'LISTS_CHANGED', 'LOBBY_UPDATE']);
  const SECRET = /ticket|token|password|secret|cookie|authorization|session/i;
  const seen = new WeakSet();

  const redact = (v) => {
    if (Array.isArray(v)) return v.map(redact);
    if (v && typeof v === 'object') {
      const o = {};
      for (const [k, x] of Object.entries(v)) o[k] = SECRET.test(k) ? '[redacted]' : redact(x);
      return o;
    }
    return v;
  };

  const post = (dir, msg) =>
    window.postMessage({ __betterEndstep: true, dir, msg }, location.origin);

  const wsInfo = (ws, event, extra) =>
    post('ws', { type: 'WS_' + event, url: String(ws.url || '').split('?')[0], t: Date.now(), ...extra });

  const watch = (ws) => {
    if (seen.has(ws)) return;
    seen.add(ws);
    ws.addEventListener('open', () => wsInfo(ws, 'OPEN'));
    ws.addEventListener('close', (e) => wsInfo(ws, 'CLOSE', { code: e.code, reason: e.reason, clean: e.wasClean }));
    ws.addEventListener('error', () => wsInfo(ws, 'ERROR'));
    ws.addEventListener('message', (e) => {
      if (typeof e.data !== 'string') return;
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m && !SKIP.has(m.type)) post('in', redact(m));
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

  // What the client sends, in full (minus secrets).
  const send = Native.prototype.send;
  Native.prototype.send = function (data) {
    watch(this);
    if (typeof data === 'string') {
      try {
        const m = JSON.parse(data);
        if (m && !SKIP.has(m.type)) post('out', redact(m));
      } catch { /* not JSON */ }
    }
    return send.call(this, data);
  };
})();
