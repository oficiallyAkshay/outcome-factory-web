// The workstream tally: for each workstream (a lane of the engine's lane model) with outcomes, its open outcomes, questions, ideas, stop
// signs that hold work, and its own pause. Home reads the signs and ideas (ctl/home.js), and the graph's workstream picker reads the open count and
// the paused mark (model/graph-data.js), so both say the same. The hours and the order of work are model/home-plan.js. Pure: data in, data out.
import { rowOf } from './lanes.js';
import { topOf } from './outcomes.js';
import { wsName } from './words.js';

// outs: outcomes() rows. laneCfg: { lanes: [{ id, slots, used, catchAll }] } or null.
// paused: the factory-wide pause.
export function homeData(outs = [], { laneCfg = null, paused = false } = {}) {
  const has = !!laneCfg?.lanes?.length;
  const lanes = has ? laneCfg.lanes : [{ id: null, slots: 0, used: 0 }];
  const by = new Map(lanes.map(l => [l.id, []]));
  // A compound outcome's child outcomes are not tickets of the parent. They are folded into its card, as on the graph: a stream
  // holds the outcomes whose top card sits in it, and counts its open cards. The dropdown reads this same count (graph-data.js).
  const top = topOf(outs);
  for (const o of outs) by.get(has ? rowOf(laneCfg, { lane: top(o).head?.lane ?? null }) : null)?.push(o);
  const streams = lanes.map(l => {
    const list = by.get(l.id) ?? [];
    // Open: not reached, in an open card. cards: the open cards alone, one per card on the stream's graph.
    const open = list.filter(o => !o.reached && !top(o).reached), cards = open.filter(o => top(o) === o);
    // An idea: an open outcome with no tickets yet, so nothing in it can run.
    const ideas = open.filter(o => !o.kids.length).length;
    const asks = open.reduce((n, o) => n + o.asks.length, 0);
    const running = open.reduce((n, o) => n + o.live.length, 0);
    const slots = l.slots ?? 0;
    // A workstream's own pause is its lane mode 'off' (slots 0 on an engine without modes).
    const own = has && (l.mode ? l.mode === 'off' : slots === 0);
    const isPaused = paused || own;
    const state = isPaused ? 'paused' : asks ? 'needs' : running ? 'running' : 'idle';
    // The group ignores the factory pause: the header says that once.
    // A question still waits under a pause, and runs already going finish, so those two come first.
    const group = asks ? 'needs' : running ? 'running' : own ? 'paused' : open.length ? 'queued' : 'done';
    // Each stop sign in it that holds work: the row names it and offers Remove sign (one per sign).
    const signs = list.filter(o => o.head?.holdsWork).map(o => ({ id: o.id, title: o.title }));
    return { signs, id: l.id, name: l.id == null ? 'All work' : (wsName(l.id) || 'All work'), state, group, slots, own, open: cards.length, asks, ideas, running, total: list.length };
  }).filter(s => s.total > 0); // in the engine's lane order, the owner's order
  return { streams, paused, lanes: has };
}

