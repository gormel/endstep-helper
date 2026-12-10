// Floating helper panel. Shows only information visible to the player.
window.EndstepPanel = (() => {
  let root, body, collapsed = false;

  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function mount() {
    if (root || !document.body) return;
    root = document.createElement('div');
    root.id = 'esh-panel';
    root.innerHTML = `
      <div class="esh-head"><span>Endstep Helper</span><button class="esh-toggle" title="Alt+H">–</button></div>
      <div class="esh-body"></div>`;
    document.body.appendChild(root);
    body = root.querySelector('.esh-body');
    root.querySelector('.esh-toggle').addEventListener('click', toggle);
    dragify(root, root.querySelector('.esh-head'));
  }

  function toggle() {
    collapsed = !collapsed;
    root?.classList.toggle('esh-collapsed', collapsed);
  }

  function dragify(el, handle) {
    let sx, sy, ox, oy;
    handle.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) return;
      sx = e.clientX; sy = e.clientY;
      const r = el.getBoundingClientRect(); ox = r.left; oy = r.top;
      const move = (ev) => {
        el.style.left = ox + ev.clientX - sx + 'px';
        el.style.top = oy + ev.clientY - sy + 'px';
        el.style.right = 'auto';
      };
      const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); };
      addEventListener('mousemove', move); addEventListener('mouseup', up);
    });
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

  function render(S) {
    mount();
    if (!body) return;
    const st = S.state;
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
