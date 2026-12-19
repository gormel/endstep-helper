// Helper dropdown in the site's top menu. Shows only information visible to the player.
window.EndstepPanel = (() => {
  let root, body, foot, note, logbar;

  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // The panel lives in the site's top menu: a "Helper" button in the header (.es-head .es-me)
  // or, on the game screen where there is no header, at the top right of my battlefield,
  // left of the board "Menu" button ([data-testid="board-menu-trigger"], since the December 2026 update;
  // the fullscreen button moved into that menu). Older layout: left of the fullscreen button.
  // Clicking the button opens a dropdown under it.
  let btn, open = false;

  function mount() {
    if (!document.body) return;
    if (!root) {
      root = document.createElement('div');
      root.id = 'esh-panel';
      root.innerHTML = '<div class="esh-update" hidden></div><div class="esh-body"></div>'
        + '<div class="esh-sound"><label for="esh-inv-vol" title="Volume of the sound played when a table invite arrives; also follows the site\'s master and interface volume and mute">Invite sound</label>'
        + '<input type="range" id="esh-inv-vol" min="0" max="200" step="5"><span class="esh-small esh-sound-val"></span>'
        + '<button type="button" class="esh-sound-test" title="Play the invite sound">&#9654;</button></div>'
        + '<label class="esh-opt" title="Outline hand cards you can play now, checked against your untapped mana sources and mana pool (approximate: no cost reductions, commander tax, convoke, Treasures…)">'
        + '<input type="checkbox" id="esh-hl-playable"> Highlight playable cards</label>'
        + '<div class="esh-foot" hidden>'
        + '<textarea class="esh-note" rows="2" maxlength="300" spellcheck="false" placeholder="Note for the log: what went wrong (optional)"></textarea>'
        + '<div class="esh-logbar"></div></div>';
      root.hidden = true;
      document.body.appendChild(root);
      body = root.querySelector('.esh-body');
      foot = root.querySelector('.esh-foot');
      note = root.querySelector('.esh-note');
      logbar = root.querySelector('.esh-logbar');
      root.addEventListener('click', onBodyClick);
      mountSound();
      mountHighlightToggle();
      showUpdate(update);
      // Typing a note must not reach the site's hotkeys (Space passes priority, A auto-pays…).
      for (const type of ['keydown', 'keyup', 'keypress']) note.addEventListener(type, (e) => e.stopPropagation());
      document.addEventListener('mousedown', (e) => {
        if (open && !root.contains(e.target) && !btn?.contains(e.target)) setOpen(false);
      }, true);
      addEventListener('resize', place);
      new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    }
    attach();
  }

  // "Invite sound" volume (task 17, src/sound.js): 0–200 %, 100 % = as loud as the site's info toast.
  function mountSound() {
    const Snd = window.EndstepSound;
    const box = root.querySelector('.esh-sound');
    if (!Snd) { box.hidden = true; return; }
    const range = box.querySelector('input');
    const val = box.querySelector('.esh-sound-val');
    const show = (v) => {
      range.value = String(Math.round(v * 100));
      val.textContent = Math.round(v * 100) + '%' + (Snd.muted() ? ' · site muted' : '');
    };
    show(Snd.getVolume());
    Snd.subscribe(show);
    range.addEventListener('input', () => { val.textContent = range.value + '%'; });
    range.addEventListener('change', () => { Snd.setVolume(range.value / 100); Snd.play(); });
    box.querySelector('.esh-sound-test').addEventListener('click', (e) => { e.stopPropagation(); show(Snd.getVolume()); Snd.play(); });
    for (const type of ['keydown', 'keyup', 'keypress']) range.addEventListener(type, (e) => e.stopPropagation());
  }

  // "Highlight playable cards" (task 2): chrome.storage.local `eshHighlightPlayable`, off by default; content.js reads it.
  function mountHighlightToggle() {
    const box = root.querySelector('#esh-hl-playable');
    try {
      chrome.storage.local.get('eshHighlightPlayable', (r) => { box.checked = !!r?.eshHighlightPlayable; });
      chrome.storage.onChanged.addListener((ch, area) => {
        if (area === 'local' && 'eshHighlightPlayable' in ch) box.checked = !!ch.eshHighlightPlayable.newValue;
      });
    } catch { /* extension reloaded */ }
    box.addEventListener('change', () => {
      try { chrome.storage.local.set({ eshHighlightPlayable: box.checked }); } catch { /* extension reloaded */ }
    });
  }

  let pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; attach(); });
  }

  function makeButton() {
    const b = document.createElement('button');
    b.type = 'button';
    b.id = 'esh-menu-btn';
    b.title = 'Better Endstep (Alt+H)';
    b.setAttribute('aria-haspopup', 'dialog');
    b.innerHTML = '<span class="esh-dot"></span>Helper';
    b.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
    return b;
  }

  // Put the button where the top menu is right now; move it when the page changes.
  function attach() {
    const headSlot = document.querySelector('header.es-head .es-me');
    const boardMenu = document.querySelector('[data-testid="board-menu-trigger"]');
    const fullscreen = document.querySelector('button[aria-label$="fullscreen" i]');
    let parent, before, mode;
    if (headSlot) {
      parent = headSlot; before = headSlot.querySelector('.es-sup-btn') || headSlot.firstChild; mode = 'head';
    } else if (boardMenu) {
      parent = boardMenu.parentElement; before = boardMenu; mode = 'board';
    } else if (fullscreen) {
      parent = fullscreen.parentElement; before = fullscreen; mode = 'game';
    } else {
      if (btn?.isConnected) btn.remove();
      if (open) setOpen(false);
      return;
    }
    if (!btn) { btn = makeButton(); showUpdate(update); }
    if (btn.parentElement !== parent || btn.nextSibling !== before) parent.insertBefore(btn, before);
    btn.dataset.mode = mode;
    if (open) place();
  }

  function place() {
    if (!open || !btn?.isConnected) return;
    const r = btn.getBoundingClientRect();
    const w = root.offsetWidth || 300;
    root.style.top = Math.round(r.bottom + 6) + 'px';
    root.style.left = Math.round(Math.max(8, Math.min(r.right - w, innerWidth - w - 8))) + 'px';
  }

  function setOpen(v) {
    open = v && !!btn?.isConnected;
    if (!root) return;
    root.hidden = !open;
    btn?.setAttribute('aria-expanded', String(open));
    btn?.classList.toggle('esh-open', open);
    place();
  }

  function toggle() { mount(); setOpen(!open); }

  // Bug log block, below the game info and outside of it, so a re-render does not wipe the note being typed:
  // a short note, entry count, anomalies, save (Alt+L), mark (Alt+M) and Send Log (Alt+T) buttons.
  // The note goes into the saved or sent log (field "comment") and into the Telegram caption.
  let flashText = '', flashTimer = 0, sending = false;
  function renderLog(R) {
    foot.hidden = !R;
    if (!R) return;
    logbar.innerHTML = `<div class="esh-log">
      <span class="esh-small">Log: ${R.count} entries</span>
      ${R.anomalies ? `<span class="esh-warn">${R.anomalies} anomal${R.anomalies === 1 ? 'y' : 'ies'}</span>` : ''}
      <button type="button" data-esh="save" title="Alt+L">Save log</button>
      <button type="button" data-esh="mark" title="Alt+M">Mark</button>
      <button type="button" data-esh="tg" title="Alt+T: send the log to the developer's Telegram bot"${sending ? ' disabled' : ''}>${sending ? 'Sending…' : 'Send Log'}</button>
    </div>${flashText ? `<div class="esh-flash">${esc(flashText)}</div>` : ''}`;
  }

  const noteText = () => (note?.value || '').trim();

  function onBodyClick(e) {
    const b = e.target.closest('button[data-esh]');
    if (!b || !lastArgs) return;
    const R = lastArgs[1];
    if (b.dataset.esh === 'save') saveLog(R);
    if (b.dataset.esh === 'mark' && R?.mark()) flash('Marked in the log');
    if (b.dataset.esh === 'tg') sendTelegram(R);
  }

  function saveLog(R) { R?.download(undefined, noteText()); }

  async function sendTelegram(R) {
    if (!R || sending) return;
    sending = true;
    if (lastArgs) render(...lastArgs);
    const r = await R.sendTelegram(undefined, noteText());
    sending = false;
    if (r.ok && note) note.value = '';
    flash(r.ok ? 'Log sent' : 'Send Log failed: ' + r.error, r.ok ? 2000 : 6000);
  }

  // Short message under the log block; also pulses the menu button when the dropdown is closed.
  function flash(text, ms = 2000) {
    flashText = text;
    btn?.classList.add('esh-pulse');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { flashText = ''; btn?.classList.remove('esh-pulse'); if (lastArgs) render(...lastArgs); }, ms);
    if (lastArgs) render(...lastArgs);
  }

  function playerBlock(p, label) {
    const gy = (p.graveyard || []).map((c) => c.name);
    const ex = (p.exile || []).map((c) => c.name);
    return `<div class="esh-player">
      <b>${esc(label)}: ${esc(p.name)}</b>
      <div>Life ${p.life} · Hand ${p.handSize} · Library ${p.librarySize}${p.poisonCounters ? ' · Poison ' + p.poisonCounters : ''}</div>
      ${gy.length ? `<div class="esh-small">Graveyard (${gy.length}): ${esc(gy.join(', '))}</div>` : ''}
      ${ex.length ? `<div class="esh-small">Exile (${ex.length}): ${esc(ex.join(', '))}</div>` : ''}
    </div>`;
  }

  // New version (task 18): background.js compares the latest GitHub Release with the installed version.
  // The menu button gets a "new" badge, the dropdown a line with links to the release zip and its notes.
  let update = null;
  function showUpdate(u) {
    update = u;
    const on = !!u?.available;
    btn?.classList.toggle('esh-has-update', on);
    if (btn) btn.title = 'Better Endstep (Alt+H)' + (on ? ` · version ${u.latest} is available` : '');
    const box = root?.querySelector('.esh-update');
    if (!box) return;
    box.hidden = !on;
    if (!on) return;
    const link = (href, text, title) => href
      ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" title="${esc(title)}">${esc(text)}</a>` : '';
    box.innerHTML = `<span>New version <b>${esc(u.latest)}</b> <span class="esh-small">(you have ${esc(u.current)})</span></span>
      ${link(u.zip, 'Download', 'Unzip over the extension folder, then press reload on the extension card in chrome://extensions and reload this tab')}
      ${link(u.page, 'What\'s new', 'Release page on GitHub')}`;
  }

  function checkUpdate(force) {
    try {
      chrome.runtime.sendMessage({ type: 'esh-update-check', force: !!force }, (u) => {
        if (chrome.runtime.lastError || !u || u.error) return;
        showUpdate(u);
      });
    } catch { /* extension reloaded: this page's script is orphaned */ }
  }

  let lastArgs = null;
  function render(S, R) {
    lastArgs = [S, R];
    mount();
    if (!body) return;
    const st = S.state;
    btn?.classList.toggle('esh-has-prio', !!(st && S.hasPriority()));
    renderLog(R);
    if (!st) { body.innerHTML = '<div class="esh-small">Waiting for a game…</div>'; return; }
    const me = S.me();
    const lands = (me?.battlefield || []).filter((c) => c.types?.includes('Land'));
    const untapped = lands.filter((c) => !c.tapped).length;
    const playable = S.castable();
    const evs = S.events.filter((e) => e.type !== 'ADD_LOG' || e.text).slice(-8).reverse();

    body.innerHTML = `
      <div class="esh-turn">Turn ${esc(st.turnNumber)} · ${esc(st.phase)}${st.step && st.step !== st.phase ? ' / ' + esc(st.step) : ''}
        ${S.hasPriority() ? '<span class="esh-prio">your priority</span>' : ''}</div>
      ${me ? playerBlock(me, 'You') : ''}
      ${S.opponents().map((p) => playerBlock(p, 'Opponent')).join('')}
      <div class="esh-small">Lands: ${untapped}/${lands.length} untapped · Storm ${st.stormCount ?? 0}</div>
      ${playable.length ? `<div class="esh-sec">Playable now</div><ul>${playable.map((c) => `<li>${esc(c.name)} <span class="esh-small">${esc(c.manaCost || '')}</span></li>`).join('')}</ul>` : ''}
      ${st.stack?.length ? `<div class="esh-sec">Stack</div><ul>${st.stack.map((s) => `<li>${esc(s.sourceCard?.name || s.name || '?')}</li>`).join('')}</ul>` : ''}
      <div class="esh-sec">Events</div>
      <ul class="esh-events">${evs.map((e) => `<li><span class="esh-small">${esc(e.type)}</span> ${esc(e.text)}</li>`).join('')}</ul>`;
  }

  return { render, toggle, flash, checkUpdate, saveLog: () => saveLog(lastArgs?.[1]), sendTelegram: () => sendTelegram(lastArgs?.[1]) };
})();
