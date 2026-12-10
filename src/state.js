// Keeps a copy of the game state built from GAME_STATE snapshots and GAME_DELTA patches.
// Protocol notes (observed December 2026, protocolVersion 1):
//   in  GAME_STATE  {matchId, seq, payload: {phase, step, turnNumber, activePlayerId,
//                    priorityPlayerId, players[], stack[], pendingAction, ...}}
//   in  GAME_DELTA  {payload: {baseSeq, stateHash, patch: {state: {...partial}}, pendingAction}}
//   in  ATTACH      {payload: {matchId, fromSeq, headSeq, frames: [GAME_STATE ...]}} after a reconnect
//   in  GAME_EVENT  {payload: {type: TURN_PHASE | LAND_PLAYED | CARD_ZONE_CHANGE | ...}}
//   out GAME_ACTION {payload: {type: PASS_PRIORITY | PLAY_CARD | CHOOSE_TARGETS | ..., promptVersion}}
// The opponent's hand arrives as "Hidden card" placeholders: only handSize is real.
window.EndstepState = (() => {
  let state = null;
  let matchId = null;
  let myId = null; // remembered once known: before the deal both hands are empty
  const events = [];
  const listeners = new Set();

  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  function merge(target, patch) {
    for (const [k, v] of Object.entries(patch)) {
      if (isObj(v) && isObj(target[k])) merge(target[k], v);
      else target[k] = v;
    }
    return target;
  }

  function emit() { for (const fn of listeners) fn(api); }

  function onMessage(dir, m) {
    // On (re)attach the server replays the game as ATTACH {matchId, fromSeq, headSeq, frames: [GAME_STATE | ...]}.
    if (dir === 'in' && m.type === 'ATTACH' && Array.isArray(m.payload?.frames)) {
      for (const f of m.payload.frames) if (f && typeof f === 'object') onMessage(dir, f);
      return;
    }
    if (m.matchId && m.matchId !== matchId) {
      matchId = m.matchId;
      myId = null;
      events.length = 0;
    }
    if (dir === 'in' && m.type === 'GAME_STATE') {
      state = m.payload;
    } else if (dir === 'in' && m.type === 'GAME_DELTA' && state) {
      const p = m.payload || {};
      if (p.patch?.state) merge(state, p.patch.state);
      if ('pendingAction' in p) state.pendingAction = p.pendingAction;
    } else if (dir === 'in' && m.type === 'GAME_EVENT') {
      const e = m.payload || {};
      events.push({ t: Date.now(), type: e.type, text: e.message || '', raw: e });
      if (events.length > 300) events.shift();
    } else if (dir === 'in' && m.type === 'GAME_OVER') {
      events.push({ t: Date.now(), type: 'GAME_OVER', text: 'Game over' });
    }
    emit();
  }

  const api = {
    onMessage,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    get state() { return state; },
    get events() { return events; },
    get matchId() { return matchId; },
    // The viewer is the player who holds visible cards in hand (the opponent's come as faceDown).
    myId() {
      if (!state) return myId;
      const p = (state.players || []).find((x) => (x.hand || []).some((c) => !c.faceDown));
      if (p) myId = String(p.id);
      return myId;
    },
    me() {
      const id = api.myId();
      return (state && id != null && state.players.find((p) => String(p.id) === id)) || null;
    },
    opponents() {
      const me = api.me();
      return state ? state.players.filter((p) => p !== me) : [];
    },
    // True only when the server is waiting for this player to act or pass
    // (priorityPlayerId alone also points at a player during mulligans and other choices).
    hasPriority() {
      const id = api.myId();
      return !!(state && id != null && state.pendingAction?.type === 'PRIORITY'
        && String(state.priorityPlayerId) === id);
    },
    // Cards the server currently lets me play (from pendingAction.cardOptions).
    playable() {
      const pa = state?.pendingAction;
      return pa?.type === 'PRIORITY' ? pa.cardOptions || [] : [];
    },
    // Library search that can't take just any card: the choice comes from the library and the server
    // also sent the rest of it as contextCards (shown in the modal as not eligible). Otherwise false.
    partialLibrarySearch() {
      const pa = state?.pendingAction;
      if (!pa || (pa.type !== 'CHOOSE_CARDS' && pa.type !== 'CHOOSE_TARGETS')) return false;
      const isLib = (c) => /^library$/i.test(c?.zone || '');
      const opts = pa.cardOptions || [];
      const ids = new Set(opts.map((c) => c.id));
      return opts.some(isLib) && (pa.contextCards || []).some((c) => isLib(c) && !ids.has(c.id));
    }
  };
  return api;
})();
