// "Resolve stack" button in the title bar of the site's stack panel ([role=region][aria-label="The Stack"]),
// shown when the stack holds more than two items.
// It runs the site's own "Yield to stack" (hotkey yieldToStack, F3 by default): the client sends
// PASS_PRIORITY {yieldUntilStackEmpty: true} and the server keeps passing until the stack is empty,
// stopping if an opponent adds to it. The button presses the key the player has bound to it
// (localStorage "endstep:hotkeys:v1"), so the site checks priority and sends the action itself.
window.EndstepStackResolve = (() => {
  const BTN_ATTR = 'data-esh-resolve-stack';
  const MIN_ITEMS = 3; // "more than two"
  const HOTKEYS = 'endstep:hotkeys:v1';
  const DEFAULT_CHORD = { key: 'F3' };
  let S = null;
  let sentFor = null; // priority prompt the button answered: disabled until the server sends a new prompt

  function chord() {
    try {
      const c = JSON.parse(localStorage.getItem(HOTKEYS) || '{}').yieldToStack;
      if (c && typeof c.key === 'string' && c.key) return c;
    } catch { /* keep the default */ }
    return DEFAULT_CHORD;
  }

  function chordText(c) {
    return [c.mod && 'Ctrl', c.alt && 'Alt', c.shift && 'Shift', c.key].filter(Boolean).join('+');
  }

  // The site reads the key from event.code for letters and digits, from event.key otherwise.
  function pressChord(c) {
    const k = c.key;
    let key = k;
    let code = k;
    if (/^[A-Z]$/.test(k)) { key = k.toLowerCase(); code = 'Key' + k; }
    else if (/^[0-9]$/.test(k)) code = 'Digit' + k;
    else if (k === 'Space') key = ' ';
    const init = {
      key, code, bubbles: true, cancelable: true,
      ctrlKey: !!c.mod, shiftKey: !!c.shift, altKey: !!c.alt
    };
    document.body.dispatchEvent(new KeyboardEvent('keydown', init));
    document.body.dispatchEvent(new KeyboardEvent('keyup', init));
  }

  function promptKey() {
    const st = S?.state;
    return st ? `${st.pendingAction?.promptVersion}|${st.priorityPromptVersion}|${st.stack?.length}` : null;
  }

  function stackPanel() {
    return document.querySelector('[role="region"][aria-label="The Stack"]');
  }

  function stackSize(panel) {
    const n = S?.state?.stack?.length;
    return typeof n === 'number' ? n : panel.querySelectorAll('[data-stack-item-id]').length;
  }

  function makeButton() {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute(BTN_ATTR, '');
    btn.className = 'esh-resolve-stack';
    btn.textContent = 'Resolve stack';
    // The title bar drags the panel on pointerdown; keep the press on the button.
    for (const t of ['pointerdown', 'mousedown', 'keydown']) btn.addEventListener(t, (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (btn.disabled) return;
      sentFor = promptKey();
      pressChord(chord());
      update();
    });
    return btn;
  }

  function update() {
    const panel = stackPanel();
    const old = document.querySelector(`[${BTN_ATTR}]`);
    if (!panel) { old?.remove(); return; }
    const n = stackSize(panel);
    if (n < MIN_ITEMS) { old?.remove(); return; }
    const bar = panel.firstElementChild;
    if (!bar) return;
    let btn = old && bar.contains(old) ? old : null;
    if (!btn) {
      old?.remove();
      btn = makeButton();
      // After the title, before the item count.
      const titleBox = bar.querySelector(':scope > .flex-1') || bar.lastElementChild;
      titleBox.after(btn);
    }
    if (sentFor != null && sentFor !== promptKey()) sentFor = null;
    const prio = S ? S.hasPriority() : true;
    btn.disabled = !prio || sentFor != null;
    btn.title = !prio
      ? 'Waiting for priority'
      : `Pass priority until the stack resolves; stops if an opponent adds to it (${chordText(chord())})`;
  }

  let queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; update(); });
  }

  function init(state) {
    S = state;
    S.subscribe(schedule);
    const start = () => {
      schedule();
      new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    };
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  }

  return { init };
})();
