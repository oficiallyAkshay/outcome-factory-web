// Pausing: the stop sign on one outcome (its card or Home), one workstream (a lane), or every workstream at once.
import { S, invalidate } from '../core/store.js';
import { optional } from '../core/api.js';
import { send } from '../core/save.js';
import { register } from '../core/dispatch.js';
import { KEYS, getJson, setJson } from '../core/persist.js';
import { load } from './load.js';
import { LINK_ERR_MS, DOUBLE_CLICK_MS } from '../core/timing.js';
import { derive } from '../core/model.js';

const enc = encodeURIComponent;
const reason = err => err?.message ?? 'no reason given';

// The stop sign on one outcome (PUT /api/tickets/:id/sign { signed }): on parks the outcome in Backlog and holds it and every card
// after it; off lets them go on. how: 'on' | 'off'. The sign shows at once: the outcome is marked on the page before the engine
// answers (a busy engine took 5 to 12 s for the write and the full read after it, so a click looked lost and was clicked again),
// stays through a full read that lands before the engine answers, takes the engine's answer, and goes back as it was when the engine
// refuses. A refusal shows on Home and on the graph.
function mark(id, fields) {
  if (!S.tickets?.some(t => t.id === id)) return;
  S.tickets = S.tickets.map(t => (t.id === id ? { ...t, ...fields } : t)); derive(); invalidate();
}
export async function outcomePause(id, how) {
  const signed = how === 'on';
  if (S.signs[id]?.signed === signed) return; // the same write is on its way: a second click sends nothing more
  const was = S.tickets?.find(t => t.id === id);
  S.signs[id] = { signed, holdsWork: signed && !!was?.holdsWork }; // a full read that lands before the engine answers keeps it
  mark(id, S.signs[id]);
  try {
    const t = await send(`tickets/${enc(id)}/sign`, { signed }, 'PUT');
    if (typeof t?.signed === 'boolean' && S.signs[id]?.signed === signed) mark(id, { signed: t.signed, holdsWork: !!t.holdsWork }); // a later click wins
  } catch (err) {
    if (was && S.signs[id]?.signed === signed) mark(id, { signed: was.signed, holdsWork: was.holdsWork });
    const msg = `Could not ${signed ? 'put the sign on' : 'take the sign off'} ${id}: ${reason(err)}`;
    S.hmsg = msg;
    if (S.r.view === 'graph') { S.linkErr = msg; S.linkWhy = 'sign_failed'; setTimeout(() => { if (S.linkErr === msg) { S.linkErr = null; invalidate(); } }, LINK_ERR_MS); } // the graph's own notice, as a refused line
  } finally { if (S.signs[id]?.signed === signed) delete S.signs[id]; }
  await load(); invalidate();
}
// The graph's Stop sign mode: the toolbar button starts it, a click on an outcome card puts the sign there and ends it, Esc or the
// button again ends it. A click on a ticket card, a line or the empty canvas does nothing. The mode ends on the page at once, and the
// rest of a double-click on the card (its second click, its dblclick) opens nothing: justSigned() says so to the graph's pick and open.
let signedAt = -Infinity;
export const justSigned = () => performance.now() - signedAt < DOUBLE_CLICK_MS;
export function signMode(on = !S.gsign) { // Stop sign and Move cards are never on together: turning this one on ends the other (graph.js endArrange does the same to S.garr)
  S.gsign = !!on;
  if (S.gsign && S.garr.on) S.garr = { scope: null, on: false, undo: S.garr.undo };
  invalidate();
}
export function signPick(n) {
  if (n?.kind !== 'outcome') return;
  S.gsign = false; signedAt = performance.now(); invalidate();
  return n.card?.signed ? undefined : outcomePause(n.key, 'on');
}

// Pause all / Resume all on Home: every workstream at once, so the top button and the cards always agree.
// Resume also lifts the factory-wide pause; Pause sets each workstream off. A workstream that fails does not stop the others,
// and the message names the ones that did not change (SM5).
const keepStopped = ids => { setJson(KEYS.pauseAll, ids); }; // no storage: Resume all resumes every one
const stopped = () => getJson(KEYS.pauseAll, []);
export async function pauseAll(how) { // how: 'pause' | 'resume'
  const mode = how === 'pause' ? 'off' : 'live', all = S.laneCfg?.lanes ?? [], failed = [];
  // Resume all brings back only what Pause all stopped: a workstream paused on its own stays paused. With no record, it resumes every one.
  let ids = all.map(l => l.id);
  if (how === 'pause') { ids = all.filter(l => l.mode !== 'off').map(l => l.id); if (ids.length) keepStopped(ids); }
  else { const was = stopped().filter(id => ids.includes(id)); if (was.length) ids = was; }
  let first = null;
  // The new state shows on the click, as for one workstream; a lane the engine refuses goes back to what it was.
  const was = new Map(all.map(l => [l.id, l.mode])), setModes = f => { S.laneCfg = { ...S.laneCfg, lanes: S.laneCfg.lanes.map(f) }; };
  if (S.laneCfg?.lanes) setModes(l => (ids.includes(l.id) ? { ...l, mode } : l));
  S.pending.pause = true; S.hmsg = null; invalidate();
  if (mode === 'live' && S.config?.paused) { try { await send('config', { paused: false }, 'POST'); } catch (err) { first ??= err; failed.push('the factory pause'); } }
  for (const l of ids) { try { await send(`lanes/${enc(l)}`, { mode }, 'POST'); } catch (err) { first ??= err; failed.push(l); } }
  if (failed.length) S.hmsg = `Could not ${how} all: ${reason(first)}. Not ${how === 'pause' ? 'paused' : 'resumed'}: ${failed.join(', ')}.`;
  // The button is free once the engine has answered; the full read that follows can take long on a big board.
  if (S.laneCfg?.lanes) setModes(l => (failed.includes(l.id) ? { ...l, mode: was.get(l.id) } : l));
  delete S.pending.pause; invalidate();
  S.config = await optional('config').catch(() => S.config); await load(); invalidate();
}

// Pause or resume one workstream through its lane mode (POST /api/lanes/:id { mode }), which changes that lane alone; a whole-lanes
// save would drop each lane's outcome lists.
export async function pauseLane(how, id) {
  if (!S.laneCfg?.lanes?.some(l => l.id === id)) return;
  const key = `ws:${id}`, mode = how === 'pause' ? 'off' : 'live', was = S.laneCfg.lanes.find(l => l.id === id).mode;
  if (S.pending[key] || was === mode) return; // the same write is on its way: a second click sends nothing more
  const setMode = m => { S.laneCfg = { ...S.laneCfg, lanes: S.laneCfg.lanes.map(l => (l.id === id ? { ...l, mode: m } : l)) }; };
  setMode(mode); S.pending[key] = true; S.hmsg = null; invalidate(); // the new state shows on the click, before the engine answers
  try { await send(`lanes/${enc(id)}`, { mode }, 'POST'); }
  catch (err) { if (S.laneCfg?.lanes?.find(l => l.id === id)?.mode === mode) setMode(was); S.hmsg = `Could not ${how} ${id}: ${reason(err)}`; }
  delete S.pending[`ws:${id}`]; invalidate(); // free the button before the full read, as Pause all does
  await load(); invalidate();
}

register('opause', ({ e, args: [id, how] }) => { e.preventDefault(); e.stopPropagation(); return outcomePause(id, how); });
register('gsign', ({ e }) => { e.preventDefault(); signMode(); });
// The plus a card shows under the pointer puts its sign on at once; the click opens nothing (justSigned says so to the graph's pick and open).
register('gsignadd', ({ e, args: [id] }) => { e.preventDefault(); e.stopPropagation(); signedAt = performance.now(); return outcomePause(id, 'on'); });
register('ws', ({ e, args: [how, id] }) => { e.preventDefault(); return how === 'all' ? pauseAll(id) : pauseLane(how, id); });
