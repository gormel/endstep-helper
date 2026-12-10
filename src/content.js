// Isolated-world content script: receives messages from hook.js and drives the panel.
(() => {
  const S = window.EndstepState;
  const P = window.EndstepPanel;
  window.EndstepZonePrompt.init(S);

  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const d = e.data;
    if (!d || d.__endstepHelper !== true) return;
    S.onMessage(d.dir, d.msg);
  });

  let queued = false;
  S.subscribe(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; P.render(S); });
  });

  // Alt+H hides/shows the panel.
  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.code === 'KeyH') { e.preventDefault(); P.toggle(); }
  });

  // Highlight hand cards the server says are playable (DOM: [data-hand-card-id]).
  S.subscribe(() => {
    const ids = new Set(S.playable().map((c) => String(c.id)));
    document.querySelectorAll('[data-hand-card-id]').forEach((el) => {
      el.classList.toggle('esh-playable', ids.has(el.getAttribute('data-hand-card-id')));
    });
  });
})();
