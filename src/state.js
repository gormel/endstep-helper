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

  // --- Mana check (task 2) ---
  const COLORS = ['W', 'U', 'B', 'R', 'G'];
  const BASIC = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G' };
  const POOL_KEY = { W: 'W', WHITE: 'W', U: 'U', BLUE: 'U', B: 'B', BLACK: 'B', R: 'R', RED: 'R', G: 'G', GREEN: 'G', C: 'C', COLORLESS: 'C' };

  // "{2}{R}{R}" -> {generic: 2, colored: [Set{'R'}, Set{'R'}]}; null when the text has no mana cost at all.
  function parseCost(text) {
    if (!text || /no cost/i.test(text)) return null;
    const syms = text.match(/\{[^}]+\}/g);
    if (!syms) return /\S/.test(text) ? { generic: 0, colored: [] } : null; // a non-mana cost ("Exile a blue card")
    const cost = { generic: 0, colored: [] };
    for (const raw of syms) {
      const s = raw.slice(1, -1).toUpperCase();
      if (/^\d+$/.test(s)) cost.generic += +s;
      else if (s === 'X' || s === 'Y' || s === 'Z' || s.includes('P')) continue; // X = 0, Phyrexian: life
      else if (s === 'C') cost.colored.push(new Set(['C']));
      else if (s === 'S') cost.generic += 1;
      else {
        const parts = s.split('/');
        const set = new Set(parts.filter((x) => COLORS.includes(x)));
        if (set.size) cost.colored.push(set); // hybrid {R/W}; {2/W} is counted as {W}
        else cost.generic += 1;
      }
    }
    return cost;
  }

  // What one permanent taps for: a list of mana units, each a Set of colors it can be ('C' = colorless).
  function sourceUnits(card) {
    if (card.tapped || card.isPhasedOut) return [];
    const isLand = (card.types || []).includes('Land');
    if (!isLand && (card.types || []).includes('Creature') && card.hasSummoningSickness) return [];
    const text = String(card.oracleText || '');
    const set = new Set((card.subtypes || []).map((t) => BASIC[t]).filter(Boolean));
    let count = 1;
    for (const m of text.matchAll(/\{T\}[^.:]*:\s*Add ([^.]*)/gi)) {
      const clause = m[1];
      if (/any (one )?colou?r|any type/i.test(clause)) COLORS.forEach((c) => set.add(c));
      const syms = (clause.match(/\{[WUBRGC]\}/gi) || []).map((x) => x[1].toUpperCase());
      syms.forEach((c) => set.add(c));
      if (!/\bor\b/i.test(clause) && syms.length > 1) count = Math.max(count, syms.length);
    }
    if (!set.size) {
      if (!isLand) return [];
      if (text.trim()) return []; // a land with rules text but no {T}: Add (fetch land and the like)
      set.add('C');
    }
    return Array.from({ length: count }, () => set);
  }

  function manaUnits(me) {
    if (!me) return [];
    const units = [];
    for (const c of me.battlefield || []) units.push(...sourceUnits(c));
    for (const [k, n] of Object.entries(me.manaPool || {})) {
      const c = POOL_KEY[String(k).toUpperCase()];
      for (let i = 0; i < (+n || 0) && c; i++) units.push(new Set([c]));
    }
    return units;
  }

  // Colored symbols are matched to distinct units (backtracking, narrowest first), the rest pays generic.
  function canPay(cost, units) {
    if (!cost) return true;
    if (cost.colored.length + cost.generic > units.length) return false;
    const reqs = [...cost.colored].sort((a, b) => a.size - b.size);
    const used = new Array(units.length).fill(false);
    const fits = (req, u) => [...req].some((c) => u.has(c));
    const go = (i) => {
      if (i === reqs.length) return true;
      for (let j = 0; j < units.length; j++) {
        if (used[j] || !fits(reqs[i], units[j])) continue;
        used[j] = true;
        if (go(i + 1)) return true;
        used[j] = false;
      }
      return false;
    };
    return go(0);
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
    // Cards from playable() that the visible mana can pay for (task 2): untapped mana sources on my battlefield
    // plus my mana pool against the card's mana cost, colors included. Simple check: no cost reductions,
    // no commander tax, X counts as 0, Phyrexian mana counts as paid with life. Cards without a mana cost
    // (lands) and abilities of permanents are kept as the server sent them.
    castable() {
      const opts = api.playable();
      if (!opts.length) return opts;
      const units = manaUnits(api.me());
      return opts.filter((c) => {
        if (!/^hand$/i.test(c.zone || 'hand')) return true;
        const costs = [c.manaCost, ...(c.playableAbilities || []).map((a) => a?.cost)].filter((x) => typeof x === 'string');
        if (!costs.length) return true;
        return costs.some((x) => canPay(parseCost(x), units));
      });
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
