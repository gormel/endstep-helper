// Invite sound (task 17): the site's attention sound plays when a table invite arrives (src/friend-invite.js).
// It is the sound the site plays on its own notifications ("a player joins your table", "your game starts",
// "<name> sent you a message"): slot `ui.toastInfo`, asset `toast-info` (/audio/<asset>.opus, .m4a as fallback);
// if the slot is set to another built-in asset in the site's sound settings, that one is used.
// Loudness follows the site's settings (localStorage `endstep:audio:v1`: muted, master, ui bus) times our own
// "Invite sound" volume (chrome.storage.local `eshInviteVolume`, 0…2, default 1 = as loud as the site's info toast).
window.EndstepSound = (() => {
  const KEY = 'eshInviteVolume';
  const SLOT = 'ui.toastInfo';
  const DEFAULT_ASSET = 'toast-info';
  const SITE_LEVELS = { master: 0.5, ui: 0.4, muted: false };   // site defaults (AudioProvider)
  let volume = 1;
  const listeners = new Set();

  function readJson(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
  }

  function asset() {
    const id = (readJson('endstep:audio:assignments:v1') || {})[SLOT];
    // "__none__" (slot off) and imported sounds (kept in the site's IndexedDB) fall back to the built-in one
    return typeof id === 'string' && /^[a-z0-9-]+$/.test(id) && !id.startsWith('import-') ? id : DEFAULT_ASSET;
  }

  function level(vol = volume) {
    const s = { ...SITE_LEVELS, ...(readJson('endstep:audio:v1') || {}) };
    if (s.muted) return 0;
    const v = Number(s.master) * Number(s.ui) * vol;
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
  }

  function play(vol = volume) {
    const v = level(vol);
    if (v <= 0) return false;
    const id = asset();
    const srcs = [`/audio/${id}.opus`, `/audio/${id}.m4a`];
    if (id !== DEFAULT_ASSET) srcs.push(`/audio/${DEFAULT_ASSET}.opus`);
    const tryPlay = (i) => {
      if (i >= srcs.length) return;
      const a = new Audio(srcs[i]);
      a.volume = v;
      let failed = false;   // a missing file is reported both as an 'error' event and as a play() rejection
      const next = () => { if (!failed) { failed = true; tryPlay(i + 1); } };
      a.addEventListener('error', next, { once: true });
      a.play().catch((e) => { if (e && e.name !== 'NotAllowedError') next(); });
    };
    tryPlay(0);
    return true;
  }

  function setVolume(v) {
    volume = Math.max(0, Math.min(2, Number(v) || 0));
    try { chrome.storage.local.set({ [KEY]: volume }); } catch { /* extension reloaded */ }
    listeners.forEach((f) => f(volume));
  }

  function init() {
    try {
      chrome.storage.local.get(KEY, (r) => {
        if (typeof r?.[KEY] === 'number') { volume = r[KEY]; listeners.forEach((f) => f(volume)); }
      });
    } catch { /* extension reloaded */ }
  }

  return {
    init, play, setVolume,
    getVolume: () => volume,
    muted: () => level(1) <= 0,
    subscribe: (f) => { listeners.add(f); return () => listeners.delete(f); },
  };
})();
