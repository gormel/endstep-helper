// Keeps a copy of the game state built from GAME_STATE snapshots and GAME_DELTA patches.
// Protocol notes (observed December 2026, protocolVersion 1):
//   in  GAME_STATE  {matchId, seq, payload: {phase, step, turnNumber, activePlayerId,
//                    priorityPlayerId, players[], stack[], pendingAction, ...}}
//   in  GAME_DELTA  {payload: {baseSeq, stateHash, patch: {state: {...partial}}, pendingAction}}
//   in  GAME_EVENT  {payload: {type: TURN_PHASE | LAND_PLAYED | CARD_ZONE_CHANGE | ...}}
//   out GAME_ACTION {payload: {type: PASS_PRIORITY | PLAY_CARD | CHOOSE_TARGETS | ..., promptVersion}}
// The opponent's hand arrives as "Hidden card" placeholders: only handSize is real.
window.EndstepState = (() => {
  let state = null;
  let matchId = null;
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
    if (m.matchId && m.matchId !== matchId) {
      matchId = m.matchId;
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
    me() {
      if (!state) return null;
      // The viewer is the player whose hand is not hidden.
      return state.players.find((p) => (p.hand || []).every((c) => !c.faceDown)) || state.players[0];
    },
    opponents() {
      const me = api.me();
      return state ? state.players.filter((p) => p !== me) : [];
    },
    hasPriority() {
      const me = api.me();
      return !!(state && me && String(state.priorityPlayerId) === String(me.id));
    },
    // Cards the server currently lets me play (from pendingAction.cardOptions).
    playable() {
      const pa = state?.pendingAction;
      return pa?.type === 'PRIORITY' ? pa.cardOptions || [] : [];
    }
  };
  return api;
})();
