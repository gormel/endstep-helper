// Bug log. For each match it keeps, in order:
//   in / out  every game message the client receives and sends (secrets already cut out by hook.js),
//   ws        the game socket opening and closing,
//   dom       what the decision panel shows (text, buttons, turn chip) each time it changes,
//   input     the player's keys and clicks on the game screen (never text typed into chat),
//   anomaly   moments when the panel and the server disagree, found automatically (see judge()),
//   mark      a moment the player flagged with Alt+M.
// Alt+L saves the current match's log as a JSON file; "Send Log" in the panel sends it to the developer's Telegram bot. Logs survive a page reload;
// the last KEEP_MATCHES matches are kept in chrome.storage.local.
window.EndstepRecorder = (() => {
  const FORMAT = 1;
  const CHUNK = 200;          // entries per storage key
  const KEEP_MATCHES = 5;
  const FLUSH_MS = 2000;
  const SETTLE_MS = 400;      // the panel may lag a server message by a frame or two
  const PRE_MAX = 200;        // entries kept from before the match id is known
  const storage = globalThis.chrome?.storage?.local || null;

  let S = null;
  let matchId = null;
  let entries = [];
  let pre = [];
  let flushed = 0;
  let loading = null;
  let lastDom = null;
  let lastDomKey = '';
  let judgeTimer = 0;
  const reported = new Set();
  const listeners = new Set();
  let anomalies = 0;

  const now = () => Date.now();
  const emit = () => { for (const fn of listeners) { try { fn(); } catch { /* ignore */ } } };
  const clone = (v) => { try { return structuredClone(v); } catch { return JSON.parse(JSON.stringify(v ?? null)); } };

  function push(e) {
    e.t ??= now();
    if (matchId) entries.push(e);
    else { pre.push(e); if (pre.length > PRE_MAX) pre.shift(); }
  }

  // ---- match switching and storage ----
  function startMatch(id) {
    if (id === matchId) return;
    if (matchId) flush();
    matchId = id;
    entries = pre.splice(0);
    flushed = 0;
    anomalies = 0;
    reported.clear();
    push({ k: 'note', text: 'log started', url: location.pathname, ua: navigator.userAgent, ext: extVersion() });
    loading = loadStored(id).then((old) => {
      if (old.length && matchId === id) {
        old.push({ k: 'note', t: now(), text: 'page reloaded, log continued' });
        entries = old.concat(entries);
        flushed = 0; // rewrite all chunks so they stay in order
        anomalies = entries.filter((e) => e.k === 'anomaly').length;
      }
      loading = null;
      emit();
    });
  }

  const key = (id, n) => `eshlog:${id}:${n}`;

  async function loadStored(id) {
    if (!storage) return [];
    try {
      const { eshlogIndex = [] } = await storage.get('eshlogIndex');
      const meta = eshlogIndex.find((x) => x.matchId === id);
      if (!meta) return [];
      const keys = Array.from({ length: meta.chunks }, (_, i) => key(id, i));
      const got = await storage.get(keys);
      return keys.flatMap((k) => got[k] || []);
    } catch { return []; }
  }

  async function flush() {
    if (!storage || !matchId || loading || flushed >= entries.length) return;
    const id = matchId, list = entries, len = list.length;
    const first = Math.floor(flushed / CHUNK), last = Math.floor((len - 1) / CHUNK);
    const put = {};
    for (let c = first; c <= last; c++) put[key(id, c)] = list.slice(c * CHUNK, (c + 1) * CHUNK);
    try {
      await storage.set(put);
      flushed = len;
      const { eshlogIndex = [] } = await storage.get('eshlogIndex');
      const rest = eshlogIndex.filter((x) => x.matchId !== id);
      rest.unshift({ matchId: id, updated: now(), chunks: last + 1, entries: len, anomalies });
      const drop = rest.splice(KEEP_MATCHES);
      for (const d of drop) await storage.remove(Array.from({ length: d.chunks }, (_, i) => key(d.matchId, i)));
      await storage.set({ eshlogIndex: rest });
    } catch (err) { console.warn('[Endstep Helper] log save failed', err); }
  }
  setInterval(flush, FLUSH_MS);
  addEventListener('pagehide', flush);

  // ---- what the decision panel shows ----
  function readDom() {
    const d = document.querySelector('[data-zone="decision-surface"]');
    const chip = document.querySelector('.wr-turn-chip')?.innerText.replace(/\s+/g, ' ').trim() || '';
    if (!d) return { text: '', buttons: [], chip, present: false };
    return {
      present: true,
      text: d.innerText.replace(/\s+/g, ' ').trim().slice(0, 300),
      buttons: [...d.querySelectorAll('button')].map((b) => ({
        t: b.innerText.replace(/\s+/g, ' ').trim().slice(0, 40),
        dis: b.disabled || b.getAttribute('aria-disabled') === 'true'
      })),
      chip
    };
  }

  let domQueued = false;
  function onDomChange() {
    if (domQueued) return;
    domQueued = true;
    requestAnimationFrame(() => {
      domQueued = false;
      const d = readDom();
      const k = JSON.stringify(d);
      if (k === lastDomKey) return;
      lastDomKey = k;
      lastDom = d;
      if (!location.pathname.startsWith('/game/')) return;
      push({ k: 'dom', ...d });
      scheduleJudge();
    });
  }

  function observeDom() {
    if (!document.body) { addEventListener('DOMContentLoaded', observeDom, { once: true }); return; }
    new MutationObserver(onDomChange).observe(document.body,
      { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['disabled', 'aria-disabled', 'class'] });
    onDomChange();
  }

  // ---- the player's input on the game screen ----
  const KEYS = /^( |Enter|Escape|[a-zA-Z0-9])$/;
  function onKey(e) {
    if (!location.pathname.startsWith('/game/')) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return; // chat and forms stay private
    if (!KEYS.test(e.key)) return;
    push({ k: 'input', key: e.key === ' ' ? 'Space' : e.key, ctrl: e.ctrlKey || undefined, alt: e.altKey || undefined, shift: e.shiftKey || undefined });
  }
  function onClick(e) {
    if (!location.pathname.startsWith('/game/')) return;
    const el = e.target instanceof Element ? e.target : null;
    if (!el || el.closest('#esh-panel, #esh-menu-btn')) return;
    const btn = el.closest('button');
    const card = el.closest('[data-hand-card-id],[data-card-id],[data-stack-item-id]');
    push({
      k: 'input', click: true,
      button: btn ? btn.innerText.replace(/\s+/g, ' ').trim().slice(0, 40) || btn.getAttribute('aria-label') || '' : undefined,
      zone: el.closest('[data-zone]')?.getAttribute('data-zone') || undefined,
      card: card ? (card.getAttribute('data-hand-card-id') || card.getAttribute('data-card-id') || card.getAttribute('data-stack-item-id')) : undefined
    });
  }

  // ---- automatic check: does the panel match what the server asked of this player? ----
  function judge() {
    const st = S?.state, d = lastDom;
    if (!st || !d?.present || !location.pathname.startsWith('/game/')) return null;
    const myId = S.myId();
    const pa = st.pendingAction;
    const mine = myId != null && String(st.priorityPlayerId) === myId;
    const pass = d.buttons.some((b) => /PASS PRIORITY/i.test(b.t) && !b.dis);
    const waiting = /^WAITING\b/i.test(d.text);
    if (pass && pa?.type !== 'PRIORITY') return 'pass button shown, but the server sent no PRIORITY prompt';
    if (pass && myId != null && !mine) return 'pass button shown, but priorityPlayerId is another player';
    if (waiting && pa?.type && mine) return 'WAITING shown, but the server is waiting on this player';
    return null;
  }

  function scheduleJudge() {
    clearTimeout(judgeTimer);
    judgeTimer = setTimeout(() => {
      const reason = judge();
      if (!reason) return;
      const st = S.state;
      const id = `${reason}|${st?.priorityPromptVersion}|${st?.pendingAction?.promptVersion}|${st?.sequenceNumber}`;
      if (reported.has(id)) return;
      reported.add(id);
      anomalies++;
      push({ k: 'anomaly', reason, ...snapshot() });
      console.warn('[Endstep Helper] anomaly logged:', reason, '(Alt+L saves the log)');
      emit();
    }, SETTLE_MS);
  }

  function snapshot() {
    const d = document.querySelector('[data-zone="decision-surface"]');
    return {
      myId: S?.myId() ?? null,
      state: clone(S?.state),
      dom: readDom(),
      html: d ? d.outerHTML.slice(0, 20000) : null,
      viewport: `${innerWidth}x${innerHeight}`
    };
  }

  // ---- public ----
  function onMessage(dir, m) {
    if (S?.matchId && S.matchId !== matchId) startMatch(S.matchId);
    // Copy now: state.js keeps the GAME_STATE payload as its live state and merges deltas into it.
    push({ k: dir, m: clone(m) });
    if (dir === 'in') scheduleJudge();
    emit();
  }

  function mark(text) {
    if (!matchId) return false;
    push({ k: 'mark', text: text || 'marked by player', ...snapshot() });
    emit();
    flush();
    return true;
  }

  function extVersion() {
    try { return chrome.runtime.getManifest().version; } catch { return null; }
  }

  // comment: the player's short note about the log (optional), stored as the top-level "comment" field.
  async function exportData(id = matchId, comment) {
    let list = entries, mid = id;
    if (!mid || mid !== matchId) {
      if (!storage) return null;
      const { eshlogIndex = [] } = await storage.get('eshlogIndex');
      mid = id || eshlogIndex[0]?.matchId;
      if (!mid) return null;
      list = await loadStored(mid);
    } else if (loading) await loading;
    if (mid === matchId) list = entries;
    return { format: FORMAT, kind: 'endstep-helper-log', exportedAt: new Date().toISOString(), ext: extVersion(),
      matchId: mid, myId: S?.myId() ?? null, comment: comment || undefined, entries: list };
  }

  function fileName(data) {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
    return `endstep-log-${String(data.matchId).slice(0, 8)}-${stamp}.json`;
  }

  async function download(id, comment) {
    await flush();
    const data = await exportData(id, comment);
    if (!data) { alert('Endstep Helper: no game log yet.'); return; }
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName(data);
    document.documentElement.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  // Sends the log as a file to the developer's Telegram bot built into the extension (the work is done by background.js).
  // Resolves to { ok, error? }.
  async function sendTelegram(id, comment) {
    await flush();
    const data = await exportData(id, comment);
    if (!data) return { ok: false, error: 'no game log yet' };
    const marks = data.entries.filter((e) => e.k === 'mark').length;
    const anoms = data.entries.filter((e) => e.k === 'anomaly').length;
    const caption = [
      ...(comment ? [`Note: ${comment}`] : []),
      `Endstep log · match ${data.matchId}`,
      `ext ${data.ext ?? '?'} · ${data.entries.length} entries · ${anoms} anomalies · ${marks} marks`,
      `exported ${data.exportedAt}`
    ].join('\n');
    try {
      const r = await chrome.runtime.sendMessage({ type: 'esh-tg-send', name: fileName(data), json: JSON.stringify(data), caption });
      return r || { ok: false, error: 'no answer from the extension' };
    } catch (e) {
      return { ok: false, error: /context invalidated/i.test(e?.message) ? 'extension was reloaded: reload this tab' : String(e?.message || e) };
    }
  }

  function init(state) {
    S = state;
    observeDom();
    addEventListener('keydown', onKey, true);
    addEventListener('click', onClick, true);
  }

  return {
    init, onMessage, mark, download, sendTelegram, exportData, judge,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    get count() { return entries.length; },
    get anomalies() { return anomalies; },
    get matchId() { return matchId; }
  };
})();
