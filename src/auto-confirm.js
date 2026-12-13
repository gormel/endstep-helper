// Auto confirm (task 16): a switch under the site's "Hold" chip. When it is on:
//  - targets of spells and abilities (pendingAction.type CHOOSE_TARGETS) and choices in a library search
//    (CHOOSE_TARGETS / CHOOSE_CARDS with options from the library) are sent as soon as the needed number is picked:
//    need = min(max, number of options). The helper clicks the site's own Confirm (`.pk-primary`), in the choice
//    window (`[role="dialog"][data-prompt-surface]`) or in the decision surface ("On the board" prompt).
//    When the count is fixed (min >= need) the Confirm button is hidden; with "one or two targets" it stays
//    so that fewer can be chosen.
//  - mana is paid automatically: on PAY_MANA the helper clicks the site's "Auto pay" (the server picks the
//    sources, GAME_ACTION AUTO_PAY), once per prompt. The payment panel is hidden meanwhile; it comes back if
//    the server can't auto pay (canAutoPay === false), the payment is optional (cancelIsDecline: "you may pay")
//    or the prompt is still there after FAIL_MS (not enough mana: the site ignores Auto pay).
//  - energy: after I choose how much energy to pay (CHOOSE_NUMBER "amount of energy to pay"), Forge asks again
//    "Do you want to spend N Energy counter?" (YES_NO); that is answered Yes by itself, hidden meanwhile.
//  - life as a cost: "Pay N life?" after activating a fetch land (life in the ability's cost) is answered Yes;
//    a shock land's "you may pay 2 life" stays a question.
// Picked count: buttons `[data-card-id][aria-pressed="true"]` in the choice window, or "N picked" in the decision surface.
// The site sends a single target (max 1) on the board by itself; the window still needs Confirm.
// The setting is kept in chrome.storage.local (`eshAutoConfirm`), off by default.
window.EndstepAutoConfirm = (() => {
  const KEY = 'eshAutoConfirm';
  const WRAP_ATTR = 'data-esh-autoconfirm';
  const FAIL_MS = 1500;
  const TITLE = 'Auto confirm: send targets and library picks as soon as enough are chosen, and auto pay mana';
  const BTN_BASE = 'mx-2 flex flex-col gap-0.5 rounded-md border px-2 py-1.5 text-left transition-colors '
    + '@max-[7rem]:mx-1 @max-[7rem]:px-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ';
  const BTN_ON = 'border-accent/60 bg-accent/10';
  const BTN_OFF = 'border-border-subtle hover:border-border-default hover:bg-hover';
  const LAMP_ON = 'size-2 shrink-0 rounded-full bg-accent shadow-[0_0_6px_var(--color-accent)]';
  const LAMP_OFF = 'size-2 shrink-0 rounded-full border border-border-strong';
  const LABEL = 'label-up flex-1 @max-[7rem]:tracking-[0.08em] ';

  const root = document.documentElement;
  let S = null;
  let enabled = false;
  const done = new Set(); // prompt keys already confirmed / paid
  let payKey = null;      // PAY_MANA prompt being auto paid
  let payTimer = null;

  const isLib = (c) => /^library$/i.test(c?.zone || '');

  // The pending choice this switch handles, with the number of picks that sends it; null otherwise.
  function choice() {
    const pa = S?.state?.pendingAction;
    if (!pa) return null;
    const opts = pa.cardOptions || [];
    if (pa.type === 'CHOOSE_TARGETS' || (pa.type === 'CHOOSE_CARDS' && opts.some(isLib))) {
      const max = Number(pa.max) || 0;
      const need = Math.min(max, opts.length);
      if (need < 1) return null;
      return { pa, need, fixed: (Number(pa.min) || 0) >= need };
    }
    return null;
  }

  function dialog() {
    return document.querySelector('[role="dialog"][data-prompt-surface]');
  }
  function surface() {
    return document.querySelector('[data-zone="decision-surface"]');
  }

  function picked() {
    const dlg = dialog();
    let n = dlg ? dlg.querySelectorAll('[data-card-id][aria-pressed="true"]').length : 0;
    const m = /(\d+)\s+picked/i.exec(surface()?.textContent || '');
    if (m) n = Math.max(n, Number(m[1]));
    return n;
  }

  function confirmButton() {
    const box = dialog() || surface();
    const b = box?.querySelector('button.pk-primary');
    return b && !b.disabled && /confirm/i.test(b.textContent) ? b : null;
  }

  function checkChoice() {
    const c = choice();
    root.classList.toggle('esh-ac-hide-confirm', !!(enabled && c && c.fixed));
    if (!enabled || !c) return;
    const dlg = dialog();
    if (!dlg && Number(c.pa.max) === 1) return; // the site sends a single board target by itself
    const n = picked();
    if (n < c.need) return;
    const key = `${S.matchId}|c|${c.pa.promptVersion}`;
    if (done.has(key)) return;
    const btn = confirmButton();
    if (!btn) return;
    done.add(key);
    btn.click();
  }

  // --- Auto pay ---
  function payPrompt() {
    const pa = S?.state?.pendingAction;
    return pa && pa.type === 'PAY_MANA' ? pa : null;
  }

  function showPay(v) { root.classList.toggle('esh-ac-show-pay', v); }

  function checkPay() {
    const pa = payPrompt();
    if (!enabled || !pa) {
      payKey = null;
      clearTimeout(payTimer);
      showPay(true);
      return;
    }
    const key = `${S.matchId}|p|${pa.promptVersion}`;
    if (pa.canAutoPay === false || pa.cancelIsDecline) { showPay(true); return; }
    if (key !== payKey) {
      payKey = key;
      showPay(false);
      clearTimeout(payTimer);
      payTimer = setTimeout(() => { if (payKey === key) showPay(true); }, FAIL_MS);
    }
    if (done.has(key)) return;
    const btn = surface()?.querySelector('button[aria-label^="Auto pay"]');
    if (!btn || btn.disabled) return;
    done.add(key);
    btn.click();
  }

  // --- Cost re-confirmations answered Yes ---
  // Energy: "pay any amount of {E}" (Galvanic Discharge): Forge asks CHOOSE_NUMBER "amount of energy to pay", and after
  // the answer asks YES_NO "Do you want to spend N Energy counter?" again. Answered Yes when it follows my own choice
  // of the same N for the same card; an optional "you may pay {E}" with no number chosen before stays a question.
  // Life: activating a fetch land ("{T}, Pay 1 life, Sacrifice …: …") is followed by YES_NO "Pay 1 life?". Answered Yes
  // when the card I just played (PLAY_CARD) has "pay N life" in the cost of an ability (text before ":") or as an
  // additional cost of a spell. A shock land asks the same "Pay 2 life?" right after PLAY_CARD, but there it is
  // a choice ("you may pay 2 life. If you don't, it enters tapped") in the ability's effect, so it stays a question.
  let numberPrompt = null; // last CHOOSE_NUMBER about energy: {pv, source}
  let energyChosen = null; // {pv, source, n} once I answered it
  let played = null;       // my last PLAY_CARD: {pv, name, lifeCosts: [N…]}

  let yesKey = null;
  let yesTimer = null;

  // Life amounts paid as a cost by this option (of the chosen ability, when the server listed several).
  function lifeCosts(opt, abilityIndex) {
    const list = opt?.playableAbilities || [];
    const chosen = abilityIndex != null ? list.find((a) => a.index === abilityIndex) : null;
    const costs = chosen ? [String(chosen.cost || '')]
      : [...list.map((a) => String(a.cost || '')),
        ...(opt?.abilities || []).map((t) => (/^[^(:]*:/.exec(String(t)) || [''])[0])];
    const out = [];
    for (const c of costs) for (const m of c.matchAll(/pay (\d+) life/gi)) out.push(Number(m[1]));
    const extra = /additional cost to cast this spell,[^.]*pay (\d+) life/i
      .exec([opt?.oracleText, ...(opt?.abilities || [])].join(' '));
    if (extra) out.push(Number(extra[1]));
    return out;
  }

  function onMessage(dir, m) {
    const p = m?.payload;
    if (dir !== 'out' || !p) return;
    if (p.type === 'CHOOSE_NUMBER' && numberPrompt && p.promptVersion === numberPrompt.pv) {
      energyChosen = { ...numberPrompt, n: Number(p.numberValue) };
    }
    if (p.type === 'PLAY_CARD') {
      const opt = (S?.state?.pendingAction?.cardOptions || []).find((c) => c.id === p.cardId);
      played = opt ? { pv: p.promptVersion, name: opt.name, lifeCosts: lifeCosts(opt, p.abilityIndex) } : null;
    }
  }

  const soonAfter = (pa, by) => by && pa.promptVersion > by.pv && pa.promptVersion <= by.pv + 2;

  function autoYesQuestion() {
    const pa = S?.state?.pendingAction;
    if (pa?.type === 'CHOOSE_NUMBER' && /energy/i.test(pa.message || '')) {
      numberPrompt = { pv: pa.promptVersion, source: pa.sourceCardName };
    }
    if (pa?.type !== 'YES_NO') return null;
    const msg = pa.message || '';
    let m = /spend (\d+) energy counter/i.exec(msg);
    if (m && soonAfter(pa, energyChosen) && Number(m[1]) === energyChosen.n
      && pa.sourceCardName === energyChosen.source) return pa;
    m = /^\s*pay (\d+) life\?\s*$/i.exec(msg);
    if (m && soonAfter(pa, played) && pa.sourceCardName === played.name
      && played.lifeCosts.includes(Number(m[1]))) return pa;
    return null;
  }

  // The question is hidden (html.esh-ac-yes) while it is answered; shown again if it is still there after FAIL_MS.
  function checkAutoYes() {
    const pa = enabled ? autoYesQuestion() : null;
    const key = pa ? `${S.matchId}|y|${pa.promptVersion}` : null;
    if (key !== yesKey) {
      yesKey = key;
      clearTimeout(yesTimer);
      root.classList.toggle('esh-ac-yes', !!key);
      if (key) yesTimer = setTimeout(() => root.classList.remove('esh-ac-yes'), FAIL_MS);
    }
    if (!pa || done.has(key)) return;
    const row = [...(surface()?.querySelectorAll('.pk-row') || [])]
      .find((r) => /^\s*\d*\s*yes\s*$/i.test(r.textContent));
    const btn = row?.querySelector('button.pk-row-hit') || row?.querySelector('button');
    if (!btn) return;
    done.add(key);
    btn.click();
  }

  function check() {
    if (!S) return;
    checkChoice();
    checkPay();
    checkAutoYes();
  }

  // --- Switch ---
  function paint(btn) {
    btn.className = BTN_BASE + (enabled ? BTN_ON : BTN_OFF);
    btn.setAttribute('aria-checked', String(enabled));
    btn.querySelector('[data-esh-lamp]').className = enabled ? LAMP_ON : LAMP_OFF;
    btn.querySelector('[data-esh-label]').className = LABEL + (enabled ? 'text-accent' : '');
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
    btn.innerHTML = '<span class="flex flex-wrap items-center gap-x-2 gap-y-1">'
      + '<span aria-hidden="true" data-esh-lamp></span><span data-esh-label>Auto</span></span>'
      + '<span aria-hidden="true" class="text-xs leading-tight font-normal normal-case tracking-normal text-text-tertiary">'
      + 'Confirm &amp; pay</span>';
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
    const host = document.querySelector('[data-testid="hold-priority-chip"]')?.parentElement;
    if (!host) return;
    const next = host.nextElementSibling;
    if (next && next.hasAttribute(WRAP_ATTR)) return;
    document.querySelectorAll(`[${WRAP_ATTR}]`).forEach((el) => el.remove());
    host.after(build());
  }

  function setEnabled(v) {
    enabled = !!v;
    root.classList.toggle('esh-autoconfirm-on', enabled);
    document.querySelectorAll(`[${WRAP_ATTR}] button`).forEach(paint);
    try { chrome.storage.local.set({ [KEY]: enabled }); } catch { /* extension reloaded */ }
    check();
  }

  let queued = false;
  function soon() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; check(); });
  }

  function init(state) {
    S = state;
    try {
      chrome.storage.local.get(KEY, (r) => {
        enabled = !!r?.[KEY];
        root.classList.toggle('esh-autoconfirm-on', enabled);
        document.querySelectorAll(`[${WRAP_ATTR}] button`).forEach(paint);
        check();
      });
    } catch { /* extension reloaded */ }
    S.subscribe(soon);
    window.addEventListener('message', (e) => {
      const d = e.data;
      if (e.source === window && d && d.__betterEndstep === true) onMessage(d.dir, d.msg);
    });
    // A pick changes aria-pressed in the window or the "N picked" text on the board; clicks and keys cover both,
    // the observer catches the Confirm / Auto pay buttons appearing after the state.
    const late = () => { soon(); setTimeout(soon, 150); setTimeout(soon, 400); };
    document.addEventListener('click', late, true);
    document.addEventListener('keyup', late, true);
    const start = () => {
      attach();
      new MutationObserver(() => { attach(); if (enabled) soon(); })
        .observe(document.body, { childList: true, subtree: true });
    };
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  }

  return { init, get enabled() { return enabled; } };
})();
