// Auto-pass: a switch under the site's "Hold Priority" chip. When it is on, the helper passes priority
// by itself on the opponent's turn if the server offers nothing to play (pendingAction.type === 'PRIORITY'
// and cardOptions is empty), by clicking the site's own "PASS PRIORITY" button in the decision surface.
// Forge lists spells by timing only (an instant in hand shows up with no lands), so an option counts as
// unavailable only when it is cast from outside the battlefield, its mana value is above the mana I could
// make (untapped lands and untapped permanents with "Add {", plus my mana pool; colors ignored) and its text
// names no alternative or reduced cost. Abilities of permanents count as available, except mana abilities
// (lands are offered with "({T}: Add {W}.)").
// It never passes on my turn, while Hold Priority is on, or when any other choice is pending.
// The chip: `[data-testid="hold-priority-chip"]` (button role=switch, aria-checked) inside
// `div.@container.mt-2`; our switch goes right after that wrapper and copies the chip's classes.
// The setting is kept in chrome.storage.local (`eshAutoPass`), off by default.
window.EndstepAutoPass = (() => {
  const KEY = 'eshAutoPass';
  const WRAP_ATTR = 'data-esh-autopass';
  const DELAY = 350; // let React draw the prompt and the state settle before passing
  const BASE = 'mx-2 flex flex-col items-center gap-0.5 px-2 py-1 rounded-2xl border text-center transition-colors '
    + 'label-up @max-[7rem]:mx-1 @max-[7rem]:px-0.5 @max-[7rem]:tracking-normal '
    + 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
  const ON = 'border-accent/60 bg-surface-2/80 backdrop-blur-sm text-accent shadow-sm hover:bg-surface-2 hover:border-accent';
  const OFF = 'border-border-default bg-surface-2/40 hover:text-text-primary hover:border-border-strong';
  const TITLE = 'Automatically pass priority on the opponent\'s turn when you have no available actions';

  // Card text that may let a card be played for less than its mana value, or used from hand another way.
  const ALT_COST = /rather than pay|without paying|costs? \{[^}]*\} less|less to cast|convoke|delve|improvise|affinity|evoke|emerge|surge|spectacle|prowl|madness|flashback|escape|ninjutsu|cycling|channel|foretell|plot|disturb|bestow|dash|blitz|offspring|warp|sneak/i;

  let S = null;
  let enabled = false;
  let timer = null;
  let lastKey = null;

  function holdPriorityOn() {
    return document.querySelector('[data-testid="hold-priority-chip"]')?.getAttribute('aria-checked') === 'true';
  }

  // Ready to pass: my priority on the opponent's turn and nothing playable.
  function shouldPass() {
    const st = S.state;
    if (!enabled || !st || !S.hasPriority()) return false;
    const me = S.myId();
    if (String(st.activePlayerId) === me) return false;
    if ((st.pendingAction.cardOptions || []).some(available)) return false;
    return !holdPriorityOn();
  }

  function manaAvailable() {
    const me = S.me();
    if (!me) return 0;
    const pool = Object.values(me.manaPool || {}).reduce((a, n) => a + (Number(n) || 0), 0);
    const sources = (me.battlefield || []).filter((c) => !c.tapped && (
      (c.types || []).includes('Land') || /add \{/i.test([c.oracleText, ...(c.abilities || [])].join(' '))
    )).length;
    return pool + sources;
  }

  // A permanent on the battlefield is offered for its activated abilities; lands and mana rocks come with
  // their mana abilities only ("({T}: Add {W}.)"), which are not a reason to stop.
  function manaOnly(opt) {
    const texts = (opt.playableAbilities || []).length
      ? opt.playableAbilities.map((a) => `${a.cost || ''}: ${a.description || ''}`)
      : (opt.abilities || []);
    const activated = texts.filter((t) => /:/.test(t));
    return activated.length > 0 && activated.every((t) => /:[^:]*\badd \{/i.test(t));
  }

  function available(opt) {
    if (/^battlefield$/i.test(opt.zone || '')) return !manaOnly(opt);
    if (!/\{/.test(opt.manaCost || '')) return true; // no mana cost ("no cost" for lands)
    if (ALT_COST.test([opt.oracleText, ...(opt.abilities || []), ...(opt.keywords || [])].join(' '))) return true;
    return (Number(opt.cmc) || 0) <= manaAvailable();
  }

  function promptKey() {
    const st = S.state;
    return [S.matchId, st.turnNumber, st.step, st.pendingAction?.promptVersion,
      st.priorityPromptVersion, st.sequenceNumber, (st.stack || []).length].join('|');
  }

  function passButton() {
    const box = document.querySelector('[data-zone="decision-surface"] .wr-ds-actions');
    if (!box) return null;
    return [...box.querySelectorAll('button')]
      .find((b) => !b.disabled && /^\s*pass priority/i.test(b.textContent)) || null;
  }

  function check() {
    clearTimeout(timer);
    timer = null;
    if (!shouldPass()) return;
    const key = promptKey();
    if (key === lastKey) return;
    timer = setTimeout(() => {
      timer = null;
      if (!shouldPass() || promptKey() !== key) return;
      const btn = passButton();
      if (!btn) return;
      lastKey = key;
      btn.click();
    }, DELAY);
  }

  function paint(btn) {
    btn.className = `${BASE} ${enabled ? ON : OFF}`;
    btn.setAttribute('aria-checked', String(enabled));
    const track = btn.querySelector('[data-esh-track]');
    track.className = 'inline-flex shrink-0 items-center w-7 h-3.5 rounded-full px-0.5 transition-colors '
      + (enabled ? 'bg-accent/70 justify-end' : 'bg-border-strong/60 justify-start');
  }

  function build() {
    const wrap = document.createElement('div');
    wrap.className = '@container mt-2 flex flex-col';
    wrap.setAttribute(WRAP_ATTR, '');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'switch');
    btn.setAttribute('aria-label', TITLE);
    btn.title = TITLE;
    btn.innerHTML = '<span class="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1">'
      + '<span class="basis-0 grow max-w-max">Auto Pass</span>'
      + '<span class="inline-flex items-center gap-1.5"><span aria-hidden="true" data-esh-track>'
      + '<span class="w-2.5 h-2.5 rounded-full bg-text-inverse"></span></span></span></span>'
      + '<span aria-hidden="true" class="text-xs leading-tight font-normal normal-case tracking-normal text-text-tertiary">'
      + 'Opp turn, no actions</span>';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setEnabled(!enabled);
    });
    wrap.append(btn);
    paint(btn);
    return wrap;
  }

  function attach() {
    const chip = document.querySelector('[data-testid="hold-priority-chip"]');
    const host = chip?.parentElement;
    if (!host) return;
    const next = host.nextElementSibling;
    if (next && next.hasAttribute(WRAP_ATTR)) return;
    document.querySelectorAll(`[${WRAP_ATTR}]`).forEach((el) => el.remove());
    host.after(build());
  }

  function setEnabled(v) {
    enabled = !!v;
    lastKey = null;
    document.querySelectorAll(`[${WRAP_ATTR}] button`).forEach(paint);
    try { chrome.storage.local.set({ [KEY]: enabled }); } catch { /* extension reloaded */ }
    check();
  }

  function init(state) {
    S = state;
    try {
      chrome.storage.local.get(KEY, (r) => {
        enabled = !!r?.[KEY];
        document.querySelectorAll(`[${WRAP_ATTR}] button`).forEach(paint);
        check();
      });
    } catch { /* extension reloaded */ }
    S.subscribe(check);
    const start = () => {
      attach();
      // Re-attach after React re-renders; also re-check when the pass button or Hold Priority appear.
      new MutationObserver(() => { attach(); if (enabled && !timer) check(); })
        .observe(document.body, { childList: true, subtree: true });
    };
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  }

  return { init, get enabled() { return enabled; } };
})();
