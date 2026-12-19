// Isolated-world content script: receives messages from hook.js and drives the panel and the bug log.
(() => {
  const S = window.EndstepState;
  const P = window.EndstepPanel;
  const R = window.EndstepRecorder;
  R.init(S);
  window.EndstepSound.init();
  window.EndstepZonePrompt.init(S);
  window.EndstepBoardMenu.init();
  window.EndstepDeckSearch.init(S);
  window.EndstepAttackPick.init(S);
  window.EndstepStackResolve.init(S);
  window.EndstepFriendInvite.init();
  window.EndstepAutoConfirm.init(S);
  window.EndstepOppHand.init(S);

  // New version check: now and every hour (background.js caches the GitHub answer for 6 hours).
  P.checkUpdate();
  setInterval(() => P.checkUpdate(), 3600 * 1000);

  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const d = e.data;
    if (!d || d.__betterEndstep !== true) return;
    S.onMessage(d.dir, d.msg);
    R.onMessage(d.dir, d.msg);
  });

  let queued = false;
  const redraw = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; P.render(S, R); });
  };
  S.subscribe(redraw);
  R.subscribe(redraw);

  // Alt+H hides/shows the panel, Alt+L saves the bug log, Alt+M marks the current moment in it,
  // Alt+T sends the bug log to the developer's Telegram bot.
  window.addEventListener('keydown', (e) => {
    if (!e.altKey) return;
    if (e.code === 'KeyH') { e.preventDefault(); P.toggle(); }
    if (e.code === 'KeyL') { e.preventDefault(); P.saveLog(); }
    if (e.code === 'KeyT') { e.preventDefault(); P.sendTelegram(); }
    if (e.code === 'KeyM') { e.preventDefault(); if (R.mark()) P.flash('Marked in the log'); }
  });

  // Highlight hand cards the server says are playable and the visible mana can pay for (DOM: [data-hand-card-id]).
  // Off by default: the "Highlight playable cards" box in the Helper panel (chrome.storage.local eshHighlightPlayable).
  let highlightOn = false;
  const highlight = () => {
    const ids = highlightOn ? new Set(S.castable().map((c) => String(c.id))) : new Set();
    document.querySelectorAll('[data-hand-card-id]').forEach((el) => {
      el.classList.toggle('esh-playable', ids.has(el.getAttribute('data-hand-card-id')));
    });
  };
  try {
    chrome.storage.local.get('eshHighlightPlayable', (r) => { highlightOn = !!r?.eshHighlightPlayable; highlight(); });
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area === 'local' && 'eshHighlightPlayable' in ch) { highlightOn = !!ch.eshHighlightPlayable.newValue; highlight(); }
    });
  } catch { /* extension reloaded */ }
  S.subscribe(highlight);

  // Library search limited to some cards: outline the eligible ones in the choice modal in green
  // (CSS on li[data-eligible="true"] under html.esh-lib-search, so it survives React re-renders).
  S.subscribe(() => {
    document.documentElement.classList.toggle('esh-lib-search', S.partialLibrarySearch());
  });
})();
