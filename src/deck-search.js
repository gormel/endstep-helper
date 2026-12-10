// Search field in the card-choice modal while searching the library: filters the list by name,
// type and, when the server sent it, oracle text. Both eligible cards (cardOptions) and the greyed-out
// rest of the library (contextCards) are filtered. The site's own field (by name/type, shown only for
// more than 8 eligible cards) is hidden while ours is shown. A click on an eligible card with a full
// selection replaces the oldest selected card.
// DOM (GameView, component Nu): li[data-eligible="true"] > button[data-card-id] and
// li[data-eligible="false"][aria-label="<name> — not eligible"], inside ul[role=list]
// (several zones: section[data-zone-group] inside div[role=group]).
window.EndstepDeckSearch = (() => {
  let S = null;
  let query = '';
  let promptKey = null;
  let input = null;
  let counter = null;
  let queued = false;

  const isLib = (c) => /^library$/i.test(c?.zone || '');

  // Cards of the current library search, or null when there is none.
  function cards() {
    const pa = S.state?.pendingAction;
    if (!pa || (pa.type !== 'CHOOSE_CARDS' && pa.type !== 'CHOOSE_TARGETS')) return null;
    if (pa.contextType === 'sideboard') return null;
    const opts = pa.cardOptions || [];
    if (!opts.some(isLib)) return null;
    return { key: `${pa.type}:${pa.promptVersion ?? ''}:${pa.message ?? ''}`, all: [...opts, ...(pa.contextCards || [])] };
  }

  const haystack = (c) => [c.name, ...(c.types || []), ...(c.subtypes || []), ...(c.supertypes || []), c.oracleText || '']
    .join('\n').toLowerCase();

  function cardOf(li, byId, byName) {
    const id = li.querySelector('[data-card-id]')?.getAttribute('data-card-id');
    if (id != null && byId.has(id)) return byId.get(id);
    const label = li.getAttribute('aria-label') || '';
    const name = label.replace(/ — not eligible$/, '');
    return byName.get(name) || { name: name || li.querySelector('img[alt]')?.alt || '' };
  }

  function clear() {
    document.documentElement.classList.remove('esh-deck-search-on');
    document.querySelectorAll('.esh-ds-hidden').forEach((el) => el.classList.remove('esh-ds-hidden'));
    input?.parentElement?.remove();
    input = counter = null;
  }

  function ensureInput(list) {
    if (input && input.isConnected) return;
    const wrap = document.createElement('div');
    wrap.className = 'esh-deck-search';
    input = document.createElement('input');
    input.type = 'search';
    input.setAttribute('aria-label', 'Search library by name, type or text');
    input.placeholder = 'Search by name, type or text…';
    input.className = 'w-full px-3 py-1.5 bg-elevated border border-border-default rounded-md text-sm text-text-primary placeholder:text-text-tertiary focus:border-accent focus:outline-none';
    input.value = query;
    input.addEventListener('input', () => { query = input.value; apply(); });
    counter = document.createElement('span');
    counter.className = 'esh-ds-count';
    wrap.append(input, counter);
    list.parentElement.insertBefore(wrap, list);
    setTimeout(() => input?.focus(), 0);
  }

  function apply() {
    const cur = cards();
    const items = [...document.querySelectorAll('li[data-eligible]')];
    if (!cur || !items.length) { if (input || document.documentElement.classList.contains('esh-deck-search-on')) clear(); return; }
    if (cur.key !== promptKey) { promptKey = cur.key; query = ''; if (input) input.value = ''; }

    const byId = new Map(cur.all.map((c) => [String(c.id), c]));
    const byName = new Map(cur.all.map((c) => [c.name, c]));
    const ul = items[0].closest('ul');
    const list = ul.closest('[role="group"]') || ul;
    document.documentElement.classList.add('esh-deck-search-on');
    ensureInput(list);

    const q = query.trim().toLowerCase();
    let shown = 0;
    for (const li of items) {
      const hit = !q || haystack(cardOf(li, byId, byName)).includes(q);
      li.classList.toggle('esh-ds-hidden', !hit);
      if (hit) shown++;
    }
    document.querySelectorAll('section[data-zone-group]').forEach((sec) => {
      sec.classList.toggle('esh-ds-hidden', !sec.querySelector('li[data-eligible]:not(.esh-ds-hidden)'));
    });
    if (counter) counter.textContent = q ? `${shown} / ${items.length}` : '';
  }

  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; apply(); });
  }

  // When the selection is full, a click on another eligible card swaps it in: the site ignores such a click,
  // so we first click the oldest selected card (React's onClick toggles it off), then the click goes on as usual.
  let order = [];
  function onClick(e) {
    const btn = e.target.closest?.('li[data-eligible="true"] > button[data-card-id]');
    if (!btn || !cards()) return;
    const list = btn.closest('[role="group"]') || btn.closest('ul');
    const pressed = [...list.querySelectorAll('li[data-eligible="true"] > button[aria-pressed="true"]')];
    const id = btn.getAttribute('data-card-id');
    if (btn.getAttribute('aria-pressed') === 'true') { order = order.filter((x) => x !== id); return; }
    const max = S.state.pendingAction.max ?? 1;
    if (pressed.length >= max && max > 0) {
      const ids = pressed.map((b) => b.getAttribute('data-card-id'));
      order = order.filter((x) => ids.includes(x));
      const oldest = order[0] ?? ids[0];
      pressed.find((b) => b.getAttribute('data-card-id') === oldest)?.click();
      order = order.filter((x) => x !== oldest);
    }
    order.push(id);
  }

  function init(state) {
    S = state;
    S.subscribe(schedule);
    document.addEventListener('click', onClick, true);
    const start = () => new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  }

  return { init };
})();
