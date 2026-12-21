// Invite a friend to a table (task 13).
// 1. In the table view, next to the site's "Add a bot" (open seats row `.es-tbl-seat.es-tbl-open > .es-tbl-acts`),
//    an "Invite friend" button opens a modal with the friends list (GET /api/friends): online first, then by name,
//    with a search by nickname. "Invite" sends the friend a direct message with the table link
//    (POST /api/messages/with/<userId> {body}); the link is the site's invite link /join/<invite_code>
//    (GET /api/lobbies/<id>), or /lobby/<id> if the table has no code.
//    On open the DMs are checked (GET /api/messages/conversations, then /api/messages/with/<id> for friends with a
//    conversation): a friend I already sent a link to this table is marked "Invited" (button "Re-invite").
// 2. In any chat (`.es-chat-log .es-msg-t`, the text is plain), a received message (not `.es-msg-mine`) with a link
//    to a table gets a "Join" button:
//    React Router is moved with history.pushState + popstate, as in board-menu.js.
// 3. An incoming DM with such a link (socket `DM_MESSAGE`, forwarded by hook.js) also shows a toast bottom right,
//    next to the site's "<name> sent you a message": "<name> invites you to a table", "Join" and a hide button, 60 s.
//    With it the site's attention sound plays (task 17, src/sound.js; volume "Invite sound" in the Helper panel).
window.EndstepFriendInvite = (() => {
  const BTN_ATTR = 'data-esh-invite';
  const JOIN_CLASS = 'esh-join';
  const LINK_RE = /https?:\/\/(?:www\.)?endstep\.cc(\/(?:join\/[A-Za-z0-9]{4,16}|lobby\/[0-9a-f-]{36}))\b/i;

  async function api(path, opts = {}, retry = true) {
    const init = { credentials: 'include', ...opts, headers: { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) } };
    const r = await fetch(`/api${path}`, init);
    if (r.status === 401 && retry) {
      await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' }).catch(() => {});
      return api(path, opts, false);
    }
    if (!r.ok) {
      let msg = `HTTP ${r.status}`;
      try { const j = await r.json(); msg = j.error || j.message || msg; } catch (_) { /* not json */ }
      throw new Error(msg);
    }
    return r.status === 204 ? null : r.json();
  }

  function lobbyId() {
    const m = location.pathname.match(/^\/lobby\/([^/]+)/);
    return m ? m[1] : null;
  }

  async function tableLink() {
    const id = lobbyId();
    if (!id) throw new Error('No table');
    let lobby = null;
    try { lobby = await api(`/lobbies/${encodeURIComponent(id)}`); } catch (_) { /* fall back to the page */ }
    const code = (lobby && lobby.invite_code)
      || (document.querySelector('.es-tbl-code')?.textContent || '').trim();
    const url = /^[A-Za-z0-9]{4,16}$/.test(code)
      ? `${location.origin}/join/${encodeURIComponent(code)}`
      : `${location.origin}/lobby/${id}`;
    const paths = [`/lobby/${id}`];
    if (/^[A-Za-z0-9]{4,16}$/.test(code)) paths.push(`/join/${code}`);
    return { url, name: (lobby && lobby.name) || '', paths: paths.map((x) => x.toLowerCase()) };
  }

  // Friends (ids) whom I already sent a link to this table, by the DMs: only those with a conversation are read,
  // the last THREAD_LIMIT messages of each, MAX_PARALLEL at a time.
  const THREAD_LIMIT = 50;
  const MAX_PARALLEL = 4;
  async function invitedFriends(friendIds, paths) {
    const conv = await api('/messages/conversations?limit=100');
    const withDm = new Set(((conv && conv.conversations) || []).map((c) => c.user && c.user.id).filter(Boolean));
    const ids = friendIds.filter((id) => withDm.has(id));
    const found = new Set();
    let i = 0;
    const worker = async () => {
      while (i < ids.length) {
        const id = ids[i++];
        try {
          const t = await api(`/messages/with/${encodeURIComponent(id)}?limit=${THREAD_LIMIT}`);
          const msgs = (t && t.messages) || (Array.isArray(t) ? t : []);
          const hit = msgs.some((m) => {
            const from = m.senderId ?? (m.from && m.from.id);
            if (from === id) return false; // theirs, not mine
            const l = String(m.body || '').match(LINK_RE);
            return !!l && paths.includes(l[1].toLowerCase());
          });
          if (hit) found.add(id);
        } catch (_) { /* skip this friend */ }
      }
    };
    await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL, ids.length) }, worker));
    return found;
  }

  // Online first, then by name (case-insensitive).
  function sortFriends(list) {
    return list.slice().sort((a, b) => (b.online ? 1 : 0) - (a.online ? 1 : 0)
      || String(a.username).localeCompare(String(b.username), undefined, { sensitivity: 'base' }));
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // --- modal ---
  let modal = null;

  function closeModal() {
    if (!modal) return;
    modal.remove();
    modal = null;
    document.removeEventListener('keydown', onKey, true);
  }

  function onKey(e) {
    if (e.key === 'Escape' && modal) {
      e.preventDefault();
      e.stopPropagation();
      closeModal();
    }
  }

  function activityText(f) {
    if (!f.online) return 'Offline';
    const k = f.activity && f.activity.kind;
    if (k && k !== 'idle') return `Online · ${k}`;
    return 'Online';
  }

  async function openModal() {
    closeModal();
    modal = el('div', 'esh-inv-ov');
    modal.setAttribute(BTN_ATTR, 'modal');
    const box = el('div', 'esh-inv-box');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'Invite a friend');
    const head = el('div', 'esh-inv-head');
    head.append(el('div', 'esh-inv-title', 'Invite a friend'));
    const x = el('button', 'esh-inv-x', '×');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', closeModal);
    head.append(x);
    const search = el('input', 'esh-inv-search');
    search.type = 'search';
    search.placeholder = 'Search by nickname';
    search.setAttribute('aria-label', 'Search friends by nickname');
    const list = el('ul', 'esh-inv-list');
    const status = el('div', 'esh-inv-status', 'Loading…');
    box.append(head, search, status, list);
    modal.append(box);
    modal.addEventListener('mousedown', (e) => { if (e.target === modal) closeModal(); });
    document.addEventListener('keydown', onKey, true);
    document.body.append(modal);
    search.focus();

    let friends = [];
    let link = null;
    const sent = new Set();
    const invited = new Set(); // from the DMs, before this modal

    const render = () => {
      const q = search.value.trim().toLowerCase();
      const shown = friends.filter((f) => !q || String(f.username).toLowerCase().includes(q));
      list.replaceChildren();
      status.textContent = !friends.length ? 'No friends yet.' : (!shown.length ? 'Nobody found.' : '');
      status.hidden = !status.textContent;
      for (const f of shown) {
        const li = el('li', 'esh-inv-row');
        li.dataset.online = f.online ? 'true' : 'false';
        const was = invited.has(f.id) && !sent.has(f.id);
        if (was) li.dataset.invited = 'true';
        const who = el('div', 'esh-inv-who');
        who.append(el('span', 'esh-inv-dot'), el('span', 'esh-inv-name', f.username));
        if (was) who.append(el('span', 'esh-inv-badge', 'Invited'));
        who.append(el('span', 'esh-inv-act', activityText(f)));
        const b = el('button', 'es-btn es-btn-outline es-btn-sm esh-inv-send', sent.has(f.id) ? 'Sent' : (was ? 'Re-invite' : 'Invite'));
        if (was) b.title = 'Already invited to this table';
        b.type = 'button';
        b.disabled = sent.has(f.id);
        b.addEventListener('click', async () => {
          b.disabled = true;
          b.textContent = 'Sending…';
          try {
            if (!link) link = await tableLink();
            const body = link.name ? `Join my table "${link.name}": ${link.url}` : `Join my table: ${link.url}`;
            await api(`/messages/with/${encodeURIComponent(f.id)}`, { method: 'POST', body: JSON.stringify({ body }) });
            sent.add(f.id);
            b.textContent = 'Sent';
          } catch (err) {
            b.disabled = false;
            b.textContent = 'Retry';
            b.title = String(err && err.message || err);
          }
        });
        li.append(who, b);
        list.append(li);
      }
    };
    search.addEventListener('input', render);

    try {
      const data = await api('/friends');
      friends = sortFriends(Array.isArray(data) ? data : (data && data.friends) || []);
      render();
    } catch (err) {
      status.textContent = `Could not load friends: ${err.message || err}`;
      return;
    }
    if (!friends.length) return;
    const box0 = modal;
    try {
      if (!link) link = await tableLink();
      const found = await invitedFriends(friends.map((f) => f.id), link.paths);
      if (modal !== box0 || !found.size) return;
      for (const id of found) invited.add(id);
      render();
    } catch (_) { /* no marks */ }
  }

  // --- button next to "Add a bot" ---
  function addInviteButton() {
    if (!lobbyId()) return;
    for (const acts of document.querySelectorAll('.es-tbl-seat.es-tbl-open .es-tbl-acts')) {
      if (acts.querySelector(`[${BTN_ATTR}]`)) continue;
      const bot = [...acts.querySelectorAll('button')].find((b) => /add a bot/i.test(b.textContent));
      if (!bot) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = bot.className;
      b.setAttribute(BTN_ATTR, 'button');
      b.innerHTML = '<span class="es-bl-w"><span class="es-bl">Invite friend</span></span>';
      b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openModal(); });
      bot.after(b);
    }
  }

  // --- "Join" in chats ---
  function goTo(path) {
    history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
    setTimeout(() => { if (location.pathname !== path && !location.pathname.startsWith('/lobby/')) location.assign(path); }, 800);
  }

  function addJoinButtons() {
    for (const t of document.querySelectorAll('.es-chat-log .es-msg-t')) {
      // Only for the invited side: my own messages (`li.es-msg-mine`) get no button.
      const mine = !!t.closest('.es-msg-mine');
      const m = mine ? null : (t.textContent || '').match(LINK_RE);
      const next = t.nextElementSibling;
      const has = next && next.classList.contains(JOIN_CLASS);
      if (!m) { if (has) next.remove(); continue; }
      if (has && next.dataset.path === m[1]) continue;
      if (has) next.remove();
      const b = el('button', JOIN_CLASS, 'Join');
      b.type = 'button';
      b.dataset.path = m[1];
      b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); goTo(b.dataset.path); });
      t.after(b);
    }
  }

  function scan() {
    addInviteButton();
    addJoinButtons();
  }

  // --- invite toast for the invited side ---
  // The site shows "<name> sent you a message" as `[data-testid="toast"]` in a fixed column bottom right
  // (`div.fixed.bottom-20…flex.flex-col`); our toast goes into the same column (or one of our own in the same place)
  // and stays TOAST_MS (paused while hovered), with "Join" and a close button.
  const TOAST_MS = 60000;
  const seenMessages = new Set();
  let myName = null;

  function loadMe() {
    api('/auth/me').then((j) => { myName = (j && j.user && j.user.username) || null; }).catch(() => {});
  }

  function toastColumn() {
    const site = document.querySelector('[data-testid="toast"]')?.parentElement?.parentElement;
    if (site) return site;
    let own = document.querySelector('.esh-toasts');
    if (!own) {
      own = el('div', 'esh-toasts');
      document.body.append(own);
    }
    return own;
  }

  function showInviteToast(from, path) {
    const wrap = el('div', 'pt-2 pointer-events-none esh-inv-toast-wrap');
    const t = el('div', 'relative flex items-center gap-2.5 px-3.5 py-2.5 border border-border-default rounded-lg shadow-lg bg-elevated/95 backdrop-blur-md text-sm text-text-primary pointer-events-auto esh-inv-toast');
    t.setAttribute('role', 'status');
    t.setAttribute('data-esh-invite-toast', path);
    const icon = el('span', 'esh-inv-toast-ic', '✉');
    icon.setAttribute('aria-hidden', 'true');
    const text = el('span', 'flex-1 min-w-0 break-words font-serif leading-snug', `${from} invites you to a table`);
    const join = el('button', JOIN_CLASS, 'Join');
    join.type = 'button';
    const close = el('button', 'esh-inv-toast-x', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Hide');
    close.title = 'Hide';
    t.append(icon, text, join, close);
    wrap.append(t);
    toastColumn().append(wrap);

    let left = TOAST_MS;
    let started = Date.now();
    let timer = null;
    // the site's column is React's: when its own toast goes, the column may go with ours inside — move ours back
    const keep = setInterval(() => { if (!wrap.isConnected) toastColumn().append(wrap); }, 300);
    const hide = () => { clearTimeout(timer); clearInterval(keep); wrap.remove(); };
    const run = () => { started = Date.now(); timer = setTimeout(hide, left); };
    t.addEventListener('mouseenter', () => { clearTimeout(timer); left -= Date.now() - started; });
    t.addEventListener('mouseleave', run);
    join.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); hide(); goTo(path); });
    close.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); hide(); });
    run();
  }

  function onSocketMessage(e) {
    const d = e.data;
    if (e.source !== window || !d || !d.__betterEndstep || d.dir !== 'in' || !d.msg || d.msg.type !== 'DM_MESSAGE') return;
    const m = d.msg.payload && d.msg.payload.message;
    if (!m || seenMessages.has(m.id)) return;
    seenMessages.add(m.id);
    const from = (m.from && m.from.username) || '';
    if (!from || from === myName) return; // my own message (sent from another tab)
    const link = String(m.body || '').match(LINK_RE);
    if (!link || location.pathname === link[1]) return;
    window.EndstepSound?.play();
    // let the site draw its "sent you a message" toast first, so ours lands in the same column
    setTimeout(() => showInviteToast(from, link[1]), 300);
  }

  function init() {
    window.addEventListener('message', onSocketMessage);
    loadMe();
    const start = () => {
      scan();
      let queued = false;
      new MutationObserver(() => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => { queued = false; scan(); });
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    };
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  }

  return { init, sortFriends, LINK_RE };
})();
