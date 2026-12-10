// Declaring attackers when there is more than one thing to attack (an opponent's planeswalker or battle,
// several opponents): the site takes one creature at a time — click a creature, then what it attacks.
// Here the player can first click several creatures, then one target: all of them attack it.
//
// How the site works (handScale chunk, reducer `No`, GameView `ns`): the selection state has `armed`
// ({kind:'one', id} or {kind:'all'} after the Alpha Strike button). While armed, defender permanents get
// title="Attack target" and the player plate / name button gets aria-label="Attack <name>"; a click on one assigns
// the armed creature(s). A click on another creature while armed re-arms that one instead.
// Selected creatures (armed or assigned) have an inner `.frame-attacker`.
//
// We let the first creature click through (the site arms it), keep the next ones ourselves (marked with
// data-esh-atk-pick), and after the click on a target replay "creature, target" for each of them.
window.EndstepAttackPick = (() => {
  let S = null;
  let armedId = null;   // creature the site has armed because of a click we let through
  let extras = [];      // more creatures picked for the same target (ids as strings)
  let replaying = false;
  let queued = false;

  const CARD = '.wr-bf-tile[data-card-id], [data-stack-slot][data-card-id]';
  const tileOf = (id) => document.querySelector(`.wr-bf-tile[data-card-id="${id}"], [data-stack-slot][data-card-id="${id}"]`);
  const isSelected = (tile) => !!tile?.querySelector('.frame-attacker');
  const selectedIds = () => new Set([...document.querySelectorAll(CARD)].filter(isSelected).map((el) => el.getAttribute('data-card-id')));
  // A player as a target: the opponent's plate (div[data-player-anchor]) or a name button, aria-label "Attack <name>".
  const isPlayerTarget = (el) => !el.matches(CARD) && !el.closest('[data-zone="decision-surface"]');
  const playerTargets = () => [...document.querySelectorAll('[aria-label^="Attack "]')].filter(isPlayerTarget);
  const siteArmed = () => !!document.querySelector('.wr-bf-tile[title="Attack target"]') || playerTargets().length > 0;

  // Ids of the creatures that may attack, when the attack has more than one possible target; else null.
  function validIds() {
    const pa = S.state?.pendingAction;
    if (pa?.type !== 'DECLARE_ATTACKERS' || !(pa.modeOptions?.length > 1)) return null;
    return new Set((pa.cardOptions || []).map((c) => String(c.id)));
  }

  function mark() {
    const want = new Set(extras);
    document.querySelectorAll('[data-esh-atk-pick]').forEach((el) => {
      if (!want.has(el.getAttribute('data-card-id'))) el.removeAttribute('data-esh-atk-pick');
    });
    for (const id of want) tileOf(id)?.setAttribute('data-esh-atk-pick', '');
    ornaments(want);
    if (validIds()) counter(selectedIds().size + extras.length);
    const n = extras.length;
    let hint = document.querySelector('.esh-atk-hint');
    const surface = document.querySelector('[data-zone="decision-surface"]');
    if (!n || !surface) { hint?.remove(); return; }
    if (!hint || hint.parentElement !== surface) {
      hint?.remove();
      hint = document.createElement('div');
      hint.className = 'esh-atk-hint';
      surface.appendChild(hint);
    }
    const text = `${n + 1} creatures picked — click what they attack`;
    if (hint.textContent !== text) hint.textContent = text;
  }

  // Picked creatures look like the site's selected attacker: the tilt and red frame come from CSS
  // (panel.css), the corner diamonds are copied from the armed creature's frame.
  const ORN = '<div class="corner-ornaments" aria-hidden="true">' + ['tl', 'tr', 'bl', 'br'].map((c) =>
    `<svg class="${c}" viewBox="0 0 10 10"><path d="M 5 0.5 L 9.5 5 L 5 9.5 L 0.5 5 Z" fill="var(--color-combat-attack)" stroke="var(--color-ink-tome)" stroke-width="0.5"></path></svg>`).join('') + '</div>';
  function ornaments(want) {
    document.querySelectorAll('[data-esh-orn]').forEach((el) => {
      const tile = el.closest(CARD);
      if (!tile || !want.has(tile.getAttribute('data-card-id')) || isSelected(tile)) el.remove();
    });
    const src = document.querySelector('.frame-attacker > .corner-ornaments');
    for (const id of want) {
      const frame = tileOf(id)?.querySelector('.wr-bf-lift > div');
      if (!frame || frame.querySelector(':scope > [data-esh-orn]')) continue;
      let orn;
      if (src) orn = src.cloneNode(true);
      else { const t = document.createElement('template'); t.innerHTML = ORN; orn = t.content.firstChild; }
      orn.setAttribute('data-esh-orn', '');
      frame.prepend(orn);
    }
  }

  // The panel's counter ("1 selected": span.sr-only + a number span) counts only the site's own selection.
  // We change the text nodes React rendered (not replace them), so its later updates still land, and
  // re-apply on characterData mutations.
  function setText(el, text) {
    const node = el && [...el.childNodes].find((n) => n.nodeType === 3);
    if (node && node.nodeValue !== text) node.nodeValue = text;
  }
  function counter(n) {
    const surface = document.querySelector('[data-zone="decision-surface"]');
    const sr = [...(surface?.querySelectorAll('span.sr-only') || [])].find((el) => /^\d+ selected$/.test(el.textContent));
    if (!sr) return;
    setText(sr, `${n} selected`);
    const num = [...sr.parentElement.children].find((el) => el !== sr && /^\d+$/.test(el.textContent));
    setText(num, String(n));
  }

  function reset() { armedId = null; extras = []; mark(); }

  function sync() {
    if (replaying) return;
    if (!validIds() || !siteArmed()) { if (armedId != null || extras.length) reset(); return; }
    mark();
  }

  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; sync(); });
  }

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function until(fn, ms = 1500) {
    for (let t = 0; t < ms; t += 25) { const v = fn(); if (v) return v; await wait(25); }
    return null;
  }

  // findTarget() returns the element to click for the chosen target once the site is armed again.
  // Called synchronously from the click on the target, before the site handles it: from here on sync()
  // must not reset anything, or the picked creatures would be lost.
  async function replay(todo, findTarget) {
    try {
      await until(() => !siteArmed());
      for (const id of todo) {
        const tile = tileOf(id);
        if (!tile || isSelected(tile)) continue;
        tile.click();
        const target = await until(() => siteArmed() && findTarget());
        if (!target) break;
        target.click();
        await until(() => !siteArmed());
      }
    } finally {
      replaying = false;
      schedule();
    }
  }

  function stop(e) { e.preventDefault(); e.stopImmediatePropagation(); }

  function onClick(e) {
    if (replaying || !e.isTrusted) return;
    const valid = validIds();
    if (!valid) return;
    const t = e.target;

    // A target: a player (plate or name button) or a defending permanent.
    let pbtn = t.closest?.('[aria-label^="Attack "]');
    if (pbtn && !isPlayerTarget(pbtn)) pbtn = null;
    const tile = t.closest?.(CARD);
    if (pbtn || tile?.getAttribute('title') === 'Attack target') {
      if (!extras.length || armedId == null) return;
      const label = pbtn?.getAttribute('aria-label');
      const tid = tile?.getAttribute('data-card-id');
      const find = pbtn
        ? () => playerTargets().find((b) => b.getAttribute('aria-label') === label)
        : () => { const el = tileOf(tid); return el?.getAttribute('title') === 'Attack target' ? el : null; };
      const todo = extras;
      extras = [];
      armedId = null;
      replaying = true;
      mark();
      setTimeout(() => replay(todo, find), 0); // the site handles this click first
      return;
    }

    if (!tile) return;
    const id = tile.getAttribute('data-card-id');
    if (!valid.has(id)) return;

    if (!siteArmed()) {
      // The site arms this creature (or, if it was already assigned, takes it out of the attack):
      // the newly selected creature, if any, is the armed one.
      extras = [];
      armedId = null;
      mark();
      const before = selectedIds();
      setTimeout(async () => {
        if (!(await until(siteArmed, 500))) return;
        armedId = [...selectedIds()].find((x) => !before.has(x)) ?? null;
      }, 0);
      return;
    }
    if (armedId == null) return; // armed by Alpha Strike or before we noticed: leave it to the site

    if (id === armedId) {
      // The site disarms it; the next picked creature takes its place.
      armedId = null;
      const next = extras.shift();
      mark();
      if (next != null) {
        replaying = true; // keep sync() from dropping the rest while the site is briefly unarmed
        setTimeout(async () => {
          try {
            await until(() => !siteArmed(), 500);
            const el = tileOf(next);
            if (el && !isSelected(el)) { el.click(); if (await until(siteArmed, 500)) armedId = next; }
          } finally {
            replaying = false;
            schedule();
          }
        }, 0);
      }
      return;
    }
    if (isSelected(tile)) { extras = extras.filter((x) => x !== id); mark(); return; } // site unassigns it

    stop(e);
    extras = extras.includes(id) ? extras.filter((x) => x !== id) : [...extras, id];
    mark();
  }

  function init(state) {
    S = state;
    S.subscribe(schedule);
    document.addEventListener('click', onClick, true);
    const start = () => new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['title', 'aria-label'] });
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  }

  return { init };
})();
