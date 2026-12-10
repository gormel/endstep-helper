// Board menu: adds "Sign out" to the in-game menu (the "Menu" button on the board, Esc, right-click).
// The site draws the menu as a portal `[data-testid="board-menu-popup"]` on each open; its account
// "Sign out" lives only in the avatar dropdown of the page header, and the game screen has no header.
// The site signs out with POST /api/auth/logout (cookie session, no bearer), then drops its in-memory
// auth state; we do the same request and reload to "/", which starts from a clean signed-out state.
// The first click asks to confirm (the label changes), the second one signs out.
window.EndstepBoardMenu = (() => {
  const ITEM_ATTR = 'data-esh-signout';
  const LABEL = 'Sign out';
  const CONFIRM = 'Click again to sign out';
  const ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" class="shrink-0 text-text-secondary">'
    + '<path d="M120 216a8 8 0 0 1-8 8H48a8 8 0 0 1-8-8V40a8 8 0 0 1 8-8h64a8 8 0 0 1 0 16H56v160h56a8 8 0 0 1 8 8Zm109.66-93.66-40-40a8 8 0 0 0-11.32 11.32L204.69 120H112a8 8 0 0 0 0 16h92.69l-26.35 26.34a8 8 0 0 0 11.32 11.32l40-40a8 8 0 0 0 0-11.32Z"/></svg>';

  async function signOut(btn) {
    btn.disabled = true;
    setLabel(btn, 'Signing out…');
    try {
      await fetch('/api/auth/logout', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' }, body: '{}'
      });
    } catch { /* the reload below still drops the in-memory session */ }
    location.assign('/');
  }

  function setLabel(btn, text) {
    btn.querySelector('span').textContent = text;
  }

  function addItem(popup) {
    if (popup.querySelector(`[${ITEM_ATTR}]`)) return;
    const box = popup.firstElementChild;
    if (!box) return;
    const sample = box.querySelector(':scope > button');
    if (!sample) return;
    const sep = document.createElement('div');
    sep.className = 'h-px bg-border-subtle mx-2';
    sep.setAttribute('aria-hidden', 'true');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute(ITEM_ATTR, '');
    btn.className = sample.className;
    btn.innerHTML = `${ICON}<span>${LABEL}</span>`;
    let armed = false;
    btn.addEventListener('mousedown', (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!armed) { armed = true; setLabel(btn, CONFIRM); return; }
      signOut(btn);
    });
    box.append(sep, btn);
  }

  function scan() {
    document.querySelectorAll('[data-testid="board-menu-popup"]').forEach(addItem);
  }

  function init() {
    const start = () => {
      scan();
      new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
    };
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  }

  return { init };
})();
