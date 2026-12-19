// Known cards in an opponent's hand (task 19): a click on the hand counter of an opponent's plate
// opens a popup with the cards that player showed from hand (reveal, Thoughtseize…) and still holds.
// Data: EndstepState.knownHand(playerId); only what the server showed this player.
// DOM (December 2026): plate .wr-plate in [data-leaf="plate:opponent"] (mine: plate:viewer), the name in
// .wr-player-nameplate[aria-label], counters .wr-tally-cell; the hand one holds [data-zone-icon="hand"] and
// is a plain span (graveyard and exile are buttons). Card pictures: the site's /api/cards/image?name=….
window.EndstepOppHand = (() => {
  const CELL = '.wr-tally-cell';
  let S = null;
  let pop = null;   // open popup
  let openFor = null; // player id shown in it
  let anchor = null;  // hand cell it was opened from
  let shown = '';     // what the popup shows now: it is rebuilt only when this changes

  function plateOf(el) { return el.closest('.wr-plate'); }
  function playerOfPlate(plate) {
    if (!plate || plate.closest('[data-leaf="plate:viewer"]')) return null;
    const name = plate.querySelector('.wr-player-nameplate[aria-label]')?.getAttribute('aria-label');
    const me = S.me();
    const p = (S.state?.players || []).find((x) => x.name === name);
    return p && p !== me ? p : null;
  }
  function handCells() {
    return [...document.querySelectorAll(`.wr-plate ${CELL}`)].filter((c) => c.querySelector('[data-zone-icon="hand"]'));
  }

  // Badge with the number of known cards on each opponent's hand counter.
  function mark() {
    for (const cell of handCells()) {
      const p = playerOfPlate(plateOf(cell));
      // An attribute, not a class: React rewrites className of the cell on re-render.
      if (!p) { cell.removeAttribute('data-esh-known'); cell.removeAttribute('data-esh-oh'); continue; }
      if (!cell.hasAttribute('data-esh-oh')) cell.setAttribute('data-esh-oh', '');
      const n = S.knownHand(p.id).length;
      if (n) { if (cell.getAttribute('data-esh-known') !== String(n)) cell.setAttribute('data-esh-known', String(n)); }
      else cell.removeAttribute('data-esh-known');
      if (!cell.title) cell.title = 'Known cards in hand';
    }
    if (pop) render();
  }

  function close() {
    pop?.remove();
    pop = null; openFor = null; anchor = null; shown = '';
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function render() {
    const p = (S.state?.players || []).find((x) => String(x.id) === openFor);
    if (!p || !anchor?.isConnected) { close(); return; }
    const cards = S.knownHand(p.id);
    const size = +p.handSize || (p.hand || []).length;
    // Rebuild only on a change: a rebuild between mousedown and mouseup swaps the × button and the click is lost.
    const sig = JSON.stringify([p.name, size, cards]);
    if (sig === shown) { place(); return; }
    shown = sig;
    pop.replaceChildren();
    const head = el('div', 'esh-oh-head');
    head.append(el('span', 'esh-oh-title', `${p.name} — known in hand`), el('span', 'esh-oh-n', `${cards.length} of ${size}`));
    const x = el('button', 'esh-oh-x', '×');
    x.type = 'button'; x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', close);
    head.append(x);
    pop.append(head);
    if (!size && !cards.length) {
      pop.append(el('div', 'esh-oh-empty', 'The hand is empty.'));
    } else {
      const grid = el('div', 'esh-oh-grid');
      for (const c of cards) {
        const fig = el('figure', 'esh-oh-card');
        const img = el('img');
        img.alt = c.name; img.loading = 'lazy'; img.draggable = false;
        img.src = '/api/cards/image?name=' + encodeURIComponent(c.name).replace(/%20/g, '+') + '&_v=2';
        fig.append(img, el('figcaption', null, c.turn ? `${c.name} · T${c.turn}` : c.name));
        fig.title = c.turn ? `${c.name} (seen on turn ${c.turn})` : c.name;
        grid.append(fig);
      }
      // The rest of the hand face down, drawn like the site's face-down cards (--color-face-down-surface / -edge, "?").
      for (let i = cards.length; i < size; i++) {
        const fig = el('figure', 'esh-oh-card esh-oh-unknown');
        fig.title = 'Unknown card';
        fig.append(el('div', 'esh-oh-back', '?'), el('figcaption', null, 'Unknown'));
        grid.append(fig);
      }
      pop.append(grid);
    }
    place();
  }

  function place() {
    const r = anchor.getBoundingClientRect();
    const w = pop.offsetWidth, h = pop.offsetHeight;
    let left = Math.min(r.left, innerWidth - w - 8);
    let top = r.bottom + 6;
    if (top + h > innerHeight - 8) top = Math.max(8, r.top - h - 6);
    pop.style.left = Math.max(8, left) + 'px';
    pop.style.top = top + 'px';
  }

  function open(cell, p) {
    close();
    anchor = cell; openFor = String(p.id);
    pop = el('div', 'esh-oh-pop');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', `Known cards in ${p.name}'s hand`);
    document.body.append(pop);
    render();
  }

  function onClick(e) {
    if (pop && pop.contains(e.target)) return;
    const cell = e.target.closest?.(CELL);
    if (cell && cell.querySelector('[data-zone-icon="hand"]')) {
      const p = playerOfPlate(plateOf(cell));
      if (p) {
        e.preventDefault(); e.stopPropagation();
        if (openFor === String(p.id)) close(); else open(cell, p);
        return;
      }
    }
    if (pop) close();
  }

  function init(state) {
    S = state;
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', (e) => { if (pop && e.key === 'Escape') close(); }, true);
    addEventListener('resize', () => pop && place());
    let queued = false;
    const later = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; mark(); });
    };
    S.subscribe(later);
    // Mutations inside our popup are ours: reacting to them would rebuild it every frame.
    const onMut = (list) => { if (list.some((m) => !pop || !pop.contains(m.target))) later(); };
    const start = () => new MutationObserver(onMut).observe(document.body, { childList: true, subtree: true });
    if (document.body) start(); else addEventListener('DOMContentLoaded', start);
  }

  return { init, close };
})();
