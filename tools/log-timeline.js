#!/usr/bin/env node
// Prints a bug log saved with Alt+L (or sent to Telegram) as a timeline, rebuilding the game state with src/state.js.
// Usage: node tools/log-timeline.js endstep-log-XXXX.json [--from SECONDS] [--to SECONDS] [--all]
//   --all     also print GAME_EVENT lines and every panel change (by default: actions, prompts, panel, anomalies)
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
if (!file) { console.error('Usage: node tools/log-timeline.js <log.json> [--from s] [--to s] [--all]'); process.exit(1); }
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? Number(args[i + 1]) : null; };
const from = opt('--from'), to = opt('--to'), all = args.includes('--all');

const raw = fs.readFileSync(file);
// Logs over 49 MB arrive from Telegram gzipped (.json.gz).
const log = JSON.parse((raw[0] === 0x1f && raw[1] === 0x8b ? require('zlib').gunzipSync(raw) : raw).toString('utf8'));
const ctx = { window: {}, console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'state.js'), 'utf8'), ctx);
const S = ctx.window.EndstepState;

const t0 = log.entries[0]?.t || 0;
const pa = (p) => p ? `${p.type} v${p.promptVersion} "${String(p.message || '').slice(0, 50)}"` : 'none';
const out = [];
console.log(`match ${log.matchId} · me=${log.myId} · ${log.entries.length} entries · exported ${log.exportedAt}`);
if (log.comment) console.log(`note: ${log.comment}`);

for (const e of log.entries) {
  if (e.k === 'in' || e.k === 'out') S.onMessage(e.k, e.m);
  const s = (e.t - t0) / 1000;
  if ((from != null && s < from) || (to != null && s > to)) continue;
  const st = S.state;
  const head = `${s.toFixed(3).padStart(9)}s ${e.k.padEnd(7)}`;
  const ctxs = st ? `T${st.turnNumber} ${st.step || st.phase} act=${st.activePlayerId} prio=${st.priorityPlayerId} stack=${st.stack?.length ?? 0} me=${S.myId()} pending=${pa(st.pendingAction)}` : '';
  if (e.k === 'in') {
    const m = e.m, p = m.payload || {};
    if (m.type === 'GAME_EVENT') { if (all) out.push(`${head} EVENT ${p.type} ${p.message || ''}`); continue; }
    if (m.type === 'GAME_STATE' || m.type === 'GAME_DELTA') {
      const keys = m.type === 'GAME_DELTA' ? Object.keys(p.patch?.state || {}).join(',') : 'full';
      out.push(`${head} ${m.type} [${keys}${'pendingAction' in p ? ',pendingAction' : ''}] → ${ctxs}`);
    } else out.push(`${head} ${m.type} ${JSON.stringify(p).slice(0, 120)}`);
  } else if (e.k === 'out') {
    const p = e.m.payload || {};
    out.push(`${head} ${e.m.type} ${p.type || ''} ${JSON.stringify({ ...p, type: undefined, matchId: undefined, actionId: undefined }).slice(0, 120)}`);
  } else if (e.k === 'dom') {
    out.push(`${head} PANEL "${e.text.slice(0, 90)}" buttons=[${e.buttons.map((b) => b.t + (b.dis ? '(off)' : '')).join(' | ')}] chip="${e.chip}"`);
  } else if (e.k === 'input') {
    out.push(`${head} ${e.click ? `click ${e.button ? `button "${e.button}"` : ''} zone=${e.zone || '-'} card=${e.card || '-'}` : `key ${e.ctrl ? 'Ctrl+' : ''}${e.alt ? 'Alt+' : ''}${e.key}`}`);
  } else if (e.k === 'anomaly' || e.k === 'mark') {
    const ss = e.state || {};
    out.push(`${head} *** ${e.k.toUpperCase()}: ${e.reason || e.text}\n${' '.repeat(18)}snapshot: T${ss.turnNumber} ${ss.step} act=${ss.activePlayerId} prio=${ss.priorityPlayerId} me=${e.myId} pending=${pa(ss.pendingAction)}\n${' '.repeat(18)}panel: "${e.dom?.text}" buttons=[${(e.dom?.buttons || []).map((b) => b.t).join(' | ')}]`);
  } else {
    out.push(`${head} ${e.text || e.m?.type || ''} ${e.m?.code != null ? 'code=' + e.m.code : ''}`);
  }
}
console.log(out.join('\n'));
