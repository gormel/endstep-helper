// Board menu: adds "Main menu" to the in-game menu (the "Menu" button on the board, Esc, right-click).
// The site draws the menu as a portal `[data-testid="board-menu-popup"]` on each open; the game screen has
// no header, so there is no way back to the lobby (for example after the opponent left the match).
// The item leaves the game screen for "/" without signing out and without conceding: React Router is moved
// with history.pushState + popstate (no page reload); if the route did not change, the page is loaded at "/".
window.EndstepBoardMenu = (() => {
  const ITEM_ATTR = 'data-esh-main-menu';
  const LABEL = 'Main menu';
  const ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" class="shrink-0 text-text-secondary">'
    + '<path d="M120 216a8 8 0 0 1-8 8H48a8 8 0 0 1-8-8V40a8 8 0 0 1 8-8h64a8 8 0 0 1 0 16H56v160h56a8 8 0 0 1 8 8Zm109.66-93.66-40-40a8 8 0 0 0-11.32 11.32L204.69 120H112a8 8 0 0 0 0 16h92.69l-26.35 26.34a8 8 0 0 0 11.32 11.32l40-40a8 8 0 0 0 0-11.32Z"/></svg>';

  function goToLobby() {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    history.pushState({}, '', '/');
    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
    setTimeout(() => {
      if (document.querySelector('.wr-game-grid, [data-testid="board-menu-trigger"]')) location.assign('/');
    }, 800);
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
    btn.addEventListener('mousedown', (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      goToLobby();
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
