// Helper dropdown in the site's top menu. Shows only information visible to the player.
window.EndstepPanel = (() => {
  let root, body;

  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // The panel lives in the site's top menu: a "Helper" button in the header (.es-head .es-me)
  // or, on the game screen where there is no header, in the top strip of the right rail,
  // left of the fullscreen button.
  // Clicking the button opens a dropdown under it.
  let btn, open = false;

  function mount() {
    if (!document.body) return;
    if (!root) {
      root = document.createElement('div');
      root.id = 'esh-panel';
      root.innerHTML = '<div class="esh-body"></div>';
      root.hidden = true;
      document.body.appendChild(root);
      body = root.querySelector('.esh-body');
      document.addEventListener('mousedown', (e) => {
        if (open && !root.contains(e.target) && !btn?.contains(e.target)) setOpen(false);
      }, true);
      addEventListener('resize', place);
      new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    }
    attach();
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
    b.title = 'Endstep Helper (Alt+H)';
    b.setAttribute('aria-haspopup', 'dialog');
    b.innerHTML = '<span class="esh-dot"></span>Helper';
    b.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
    return b;
  }

  // Put the button where the top menu is right now; move it when the page changes.
  function attach() {
    const headSlot = document.querySelector('header.es-head .es-me');
    const fullscreen = document.querySelector('button[aria-label$="fullscreen" i]');
    let parent, before, mode;
    if (headSlot) {
      parent = headSlot; before = headSlot.querySelector('.es-sup-btn') || headSlot.firstChild; mode = 'head';
    } else if (fullscreen) {
      parent = fullscreen.parentElement; before = fullscreen; mode = 'game';
    } else {
      if (btn?.isConnected) btn.remove();
      if (open) setOpen(false);
      return;
    }
    if (!btn) btn = makeButton();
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

  function render(S) {
    mount();
    if (!body) return;
    const st = S.state;
    btn?.classList.toggle('esh-has-prio', !!(st && S.hasPriority()));
    if (!st) { body.innerHTML = '<div class="esh-small">Waiting for a game…</div>'; return; }
    const me = S.me();
    const lands = (me?.battlefield || []).filter((c) => c.types?.includes('Land'));
    const untapped = lands.filter((c) => !c.tapped).length;
    const playable = S.playable();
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

  return { render, toggle };
})();
