// The graph as data: nodes, links and columns for one outcome or for all of them. Pure: the drawing is in web/graph/.
import { waitIds } from './rules.js';
import { plain, namedTickets, lineShown, topOf } from './outcomes.js';
import { homeData } from './home.js';
import { forYou, cellOf, noCtx, STAGE_WORD } from './cells.js';
import { DAY, cap } from './words.js';
import { cardModel, openWaits } from './card.js';
import { rowOf, laneModel } from './lanes.js';

// Two levels. All outcomes: one node per outcome, a link where one outcome waits on another (an outcome link).
// One outcome: its tickets placed by stage, left to right in the order work flows, with the blocker links.

const GRAPH_STAGES = ['done', 'running', 'held', 'waiting', 'ready', 'stopped'].map(k => [k, STAGE_WORD[k]]);

const stageCol = t => (t.stage === 'new' ? 'ready' : t.stage);

// What a ticket card shows besides its title, read from the ticket itself: a kind tag from a short title prefix
// ("Spike: ...", "Hand-over: ..."), pictures in its body, its pull request, the question it asks, what it waits on,
// its checklist, and how long its run has gone.
const KINDS = [[/^(hand[- ]?over|hand step|owner)/i, 'hand'], [/review|audit/i, 'review'], [/logo|site|design|screenshot|picture|visual|readme/i, 'visual'],
  [/release|ship|publish|gate/i, 'release'], [/spike|verify|check/i, 'spike'], [/fix|bug/i, 'fix']];

// An outcome's card model, kept while everything it is built from is the same object: the outcome, the list of outcomes, the order of the
// line, what is being asked or read, a pause, the urgent fixes and the slot answer. A frame made for a hover, a pick or a stream message
// that moved none of these draws the same cards, so it takes them from here and never builds a card again.
const CARDS = new WeakMap();
// The slot answer is not one of them: a card keeps the lanes it asked about and the words it was given, and is built again only when one of
// those words changed, so a slot count written for one stream builds the cards of that stream and no other.
function cardOf(o, outs, outById, place, ctx) {
  const sig = [outs, place, ctx?.asking, ctx?.reading, ctx?.paused, ctx?.urgent, ctx?.machines, !!ctx?.slotWait], hit = CARDS.get(o);
  if (hit && hit.sig.every((v, i) => v === sig[i]) && hit.asked.every(([lane, said]) => (ctx?.slotWait?.(lane) ?? null) === said)) return hit.card;
  const asked = [], seen = ctx?.slotWait && { ...ctx, slotWait: lane => { const said = ctx.slotWait(lane) ?? null; asked.push([lane, said]); return said; } };
  const card = cardModel(o, outById, { place, ctx: seen ?? ctx });
  CARDS.set(o, { sig, asked, card });
  return card;
}

export function ticketFace(k, { byId = {}, run = null, now = 0 } = {}) {
  const body = String(k.body ?? ''), raw = plain(k.title ?? k.id);
  const m = raw.match(/^([A-Za-z][\w -]{0,18}?):\s+(.+)$/);
  const tag = m && m[1].split(' ').length <= 3 ? m[1] : null, title = tag ? m[2] : raw;
  const kind = (KINDS.find(([re]) => re.test(tag ?? raw)) ?? [null, 'build'])[1];
  const pics = [...body.matchAll(/!\[[^\]]*\]\(<?([^)\s>]+)>?\)/g)].map(x => x[1]);
  const prs = [...body.matchAll(/github\.com\/[^/\s]+\/([^/\s]+)\/pull\/(\d+)/g)];
  const pr = prs.length ? { repo: prs.at(-1)[1], n: Number(prs.at(-1)[2]) } : null;
  const ask = k.stage === 'waiting' ? (body.split('\n').map(l => plain(l.replace(/^[#>*\-\s]+/, ''))).filter(l => l.endsWith('?')).at(-1) ?? null) : null;
  const wait = k.stage !== 'done' ? waitIds(k).map(b => byId[b]).find(b => b && b.stage !== 'done') : null;
  const box = [...body.matchAll(/^\s*[-*] \[( |x|X)\]/gm)];
  const checks = box.length >= 2 ? { d: box.filter(x => x[1] !== ' ').length, n: box.length } : null;
  const since = run?.started && now ? run.started : null; // the page counts the minutes (a time never lives in markup)
  return { tag, title, kind, pics: pics.slice(0, 3), picsMore: Math.max(0, pics.length - 3), pr, ask, waits: wait ? { id: wait.id, title: plain(wait.title ?? wait.id) } : null, checks, since };
}

// A finished outcome stays on the graph as a done card: while anything open still waits on it (in every workstream),
// and for a week after it finished.
function finishedKept(outs, now) {
  const waitedOn = new Set(outs.filter(x => !x.reached).flatMap(x => x.head?.blockers ?? []));
  const waited = o => waitedOn.has(o.id) || o.kids.some(k => waitedOn.has(k.id));
  return { waited, recentlyDone: o => o.reached && (waited(o) || (now && now - (o.updated ?? 0) < 7 * DAY)) };
}

// The first `max` picture addresses in the text of the tickets. A card shows three, so the text of the tickets after the third picture is never
// read: with 6,400 tickets of many kilobytes each, scanning and listing every picture of every ticket for each rebuild was memory the window held onto.
const PIC = /!\[[^\]]*\]\(<?([^)\s>]+)>?\)/g;
export function firstPics(kids, max = 3) {
  const out = [];
  for (const k of kids) {
    const body = k.body;
    if (typeof body !== 'string' || !body.includes('![')) continue;
    PIC.lastIndex = 0;
    for (let m; out.length < max && (m = PIC.exec(body));) out.push(m[1]);
    if (out.length >= max) break;
  }
  return out;
}

export function graphData(outs = [], { filter = 'open', hideDone = false, show = null, focus = null, now = 0, nest = false, odeps = null, proposed = null, lanes = null, ws = null, place = {}, ctx = undefined } = {}) {
  const isProp = (a, b) => !!proposed?.[b]?.includes(a); // a wait from the local proposal, not the tracker
  const outById = Object.fromEntries(outs.map(x => [x.id, x]));
  if (!focus && nest) return nestData(outs, { filter, hideDone, now, ctx });
  if (focus) {
    const o = outs.find(x => x.id === focus);
    if (!o) return { nodes: [], links: [], columns: [] };
    const owner = {};
    for (const x of outs) for (const k of x.kids) owner[k.id] = x;
    const live = new Map(o.live.map(l => [l.t.id, l.run])), byId = {};
    for (const x of outs) for (const k of x.kids) byId[k.id] = k;
    // A ready ticket held by a blocker that is not done (its own, or its outcome's): every such blocker by number, title and stage, as on the card.
    const all = new Map(outs.flatMap(x => [x.head, ...x.kids]).filter(Boolean).map(t => [t.id, t])), lookup = id => all.get(id);
    const running = new Set(outs.flatMap(x => (x.live ?? []).map(l => l.t.id))), cx = { ...(ctx ?? noCtx()), live: running };
    const named = (b, via) => { const t = lookup(b); return { id: b, title: t ? cap(plain(t.title ?? b)) : null, stage: t ? cellOf(t, cx) : null, ...(via ? { via } : {}) }; };
    const holds = k => (k.stage === 'ready' || k.stage === 'new' || (k.stage === 'held' && k.blockedBy?.length)) && !live.has(k.id) ? openWaits(k, lookup, named) : [];
    const nodes = o.kids.map(k => ({ id: k.id, kind: 'ticket', key: k.id, outcome: o.id, fy: forYou(k, ctx), title: plain(k.title ?? k.id), stage: live.has(k.id) ? 'live' : k.stage, why: k.stage === 'held' ? k.why ?? null : null, now: k.now ?? null, reading: k.stage === 'waiting' && !!cx.reading?.has(k.id), col: stageCol(k), repo: k.repo ?? null, lane: k.lane ?? null, job: k.job ?? null, roles: k.roles ?? null,
      face: ticketFace(k, { byId, run: live.get(k.id), now }), holds: holds(k) }));
    const have = new Set(nodes.map(n => n.id)), links = [];
    for (const k of o.kids) for (const b of k.blockers ?? []) {
      if (!have.has(b)) { // a blocker in another outcome: a small stub, so the wait is visible
        const other = owner[b], t = other?.kids.find(x => x.id === b);
        nodes.push({ id: b, kind: 'external', key: b, outcome: other?.id ?? null, title: plain(t?.title ?? b), where: other?.title ?? null, stage: t?.stage ?? 'ready', col: t ? stageCol(t) : 'ready' });
        have.add(b);
      }
      const from = o.kids.find(x => x.id === b);
      if (!(k.stage === 'done' && from?.stage === 'done')) links.push({ source: b, target: k.id, kind: isProp(b, k.id) ? 'proposed' : 'blocks' }); // two done tickets: history, not a wait
    }
    // One start node: every ticket of this outcome that waits on nothing starts from it, so the first column is what can begin.
    links.splice(0, links.length, ...reduceLinks(links)); // inside an outcome too: no wire a longer path already implies
    const fed = new Set(links.map(l => l.target)), roots = o.kids.filter(k => !fed.has(k.id)); // no wire comes in (a wait between two done tickets draws none)
    if (roots.length && o.kids.length > 1) {
      nodes.unshift({ id: '__start', kind: 'start', key: '__start', outcome: o.id, title: 'Start', stage: 'done', col: 'done' });
      for (const k of roots) links.push({ source: '__start', target: k.id, kind: 'start' });
    }
    const used = new Set(nodes.filter(n => n.kind !== 'start').map(n => n.col));
    return { nodes, links, columns: GRAPH_STAGES.filter(([k]) => used.has(k)).map(([key, label]) => ({ key, label, n: nodes.filter(n => n.col === key && n.kind !== 'external').length })) };
  }
  const { waited, recentlyDone } = finishedKept(outs, now);
  const keep = o => !(hideDone && o.reached) && (filter === 'all' || (filter === 'open' ? !o.reached || recentlyDone(o) : !o.reached && (o.asks.length || o.live.length)));
  // An outcome whose head has a parent outcome is folded into its top ancestor: it gets no card of its own, and the
  // ancestor's card counts it as a member. Wires to or from it, or any ticket in it, attach to that ancestor.
  const oid = new Map(outs.map(o => [o.id, o])), top = topOf(outs);
  // The catch-all (unplaced) workstream holds open outcomes only: a finished one leaves it, unless open
  // work still waits on it. A cancelled one is never an outcome (model/outcomes.js).
  const unplaced = lanes?.lanes.find(l => l.catchAll)?.id;
  const closed = o => unplaced && o.reached && !waited(o) && rowOf(lanes, { lane: o.head?.lane ?? null }) === unplaced;
  const shown = outs.filter(o => top(o) === o && (o.id === show || (keep(o) && !closed(o)))), owner = {}; // show: the outcome Find went to
  for (const o of outs) { const t = top(o).id; owner[o.id] = t; for (const k of o.kids) owner[k.id] ??= t; }
  const nodes = shown.map(o => ({ id: `o:${o.id}`, kind: 'outcome', key: o.id, title: o.title, stage: o.asks.length ? 'waiting' : o.live.length ? 'running' : o.reached ? 'done' : 'open', running: o.running.length, prog: o.running.slice(0, 4).map(k => ({ id: k.id, title: k.title ?? k.id })),
    ongoing: o.ongoing, sample: o.sample, n: o.n, d: o.d, asks: o.asks.length, status: o.status,
    // A line written "**Label** · sentence" shows only its label on the card; the engine still judges the sentence.
    lines: o.lines.slice(0, 3).map(l => { const ts = namedTickets(l.text, o, outById); return { text: l.label ?? lineShown(plain(l.text)), met: l.met, cnt: ts ? { d: ts.filter(k => k.stage === 'done').length, n: ts.length } : null }; }), more: Math.max(0, o.lines.length - 3), allMet: o.lines.length > 0 && o.lines.every(l => l.met), live: o.live.map(l => ({ id: l.t.id, title: plain(l.t.title ?? l.t.id), mins: l.run?.started && now ? Math.max(0, Math.round((now - l.run.started) / 60000)) : null })),
    left: o.lines.filter(l => !l.met).map(l => l.label ?? lineShown(plain(l.text))), met: o.met, nl: o.lines.length, seg: o.seg, askId: o.asks[0]?.id ?? null, repo: o.head.repo ?? o.kids.find(k => k.repo)?.repo ?? null,
    lane: o.head.lane ?? null, order: o.head.order ?? null, team: o.head.team ?? null,
    pics: firstPics(o.kids), card: cardOf(o, outs, outById, place, ctx) }));
  // Columns by what waits on what (an outcome sits right of the one it waits on); within a column, the ones that need you first.
  const rank = { waiting: 0, running: 1, open: 2, done: 3 };
  nodes.sort((a, b) => rank[a.stage] - rank[b.stage] || b.n - a.n);
  nodes.forEach((n, i) => { n.num = i + 1; });
  const w = {};
  // A wire between two outcomes comes only from an outcome link: the outcome ticket of one waits on the other outcome. A ticket
  // of one that waits on a ticket of the other is a wait of that ticket, not of the whole outcome, and draws no wire.
  const vis = new Set(shown.map(o => o.id));
  for (const o of outs) { const to = top(o).id; if (!vis.has(to)) continue;
    for (const b of o.head?.blockers ?? []) {
      const from = oid.has(b) ? owner[b] : null;
      if (from && from !== to && vis.has(from)) w[`${from}>${to}`] = (w[`${from}>${to}`] ?? 0) + 1;
    } }
  const links = Object.entries(w).map(([k, n]) => { const [a, b] = k.split('>'); return { source: `o:${a}`, target: `o:${b}`, kind: 'blocks', n }; });
  const ids = new Set(shown.map(o => o.id));
  for (const [b, as] of Object.entries(odeps ?? {})) for (const a of as) // proposed: outcome b waits on outcome a
    if (ids.has(a) && ids.has(b) && !w[`${a}>${b}`]) links.push({ source: `o:${a}`, target: `o:${b}`, kind: 'proposed' });
  // Only the wires that say something: a wait already implied by a longer path (A→B→C makes A→C redundant) is not drawn.
  const kept = reduceLinks(links);
  // With the lane model from the engine: rows are lanes (workstreams), each a node graph (lanes.js). Wires stay the
  // real blockers; a wait between two workstreams is its own kind of link, 'cross'.
  if (!lanes) return { nodes, links: kept, columns: [] };
  // The dropdown's open count and paused mark are Home's, read from one tally, whatever the graph's filter.
  return splitStreams(nodes, kept, lanes, ws, homeData(outs, { laneCfg: lanes }).streams);
}

// Transitive reduction: drop a link a→b when b is still reachable from a by another path. Order kept.
export function reduceLinks(links) {
  const out = new Map();
  for (const l of links) (out.get(l.source) ?? out.set(l.source, []).get(l.source)).push(l.target);
  const reach = (from, to, skip) => {
    const stack = (out.get(from) ?? []).filter(x => x !== skip), seen = new Set();
    while (stack.length) { const x = stack.pop(); if (x === to) return true; if (seen.has(x)) continue; seen.add(x); stack.push(...(out.get(x) ?? [])); }
    return false;
  };
  return links.filter(l => !reach(l.source, l.target, l.target));
}

// Workstreams: the engine's lanes. streams lists each one with its counts (for the switcher). With ws, the graph
// holds that workstream's outcomes only; an outcome in another workstream that one of them waits on, or that waits
// on one of them, comes in as a portal node (kind 'portal', its workstream named) joined by a 'cross' link. `out` marks a
// portal of work that waits on this workstream: it sits right of the card that holds it up.
// home: model/home.js homeData streams; with it, each stream's open count and pause are Home's.
export function splitStreams(all, allLinks, lanes, ws = null, home = null) {
  const row = new Map(all.map(n => [n.id, rowOf(lanes, { lane: n.lane })]));
  // A card in no work stream (there is no catch-all to hold it) is on no graph, and no wire reaches it.
  const nodes = all.filter(n => row.get(n.id) !== null);
  const links = allLinks.filter(l => row.get(l.source) !== null && row.get(l.target) !== null);
  // Its counts say what Home says: open outcomes only, then how many run and how many wait on another outcome.
  const byId = new Map(nodes.map(n => [n.id, n]));
  const blocked = new Set(links.filter(l => l.kind === 'blocks' && byId.get(l.source) && byId.get(l.source).stage !== 'done').map(l => l.target));
  // Its questions are the ones its cards show: a card counts every outcome folded into it (a scheduled audit's weekly audit, at any depth).
  const asks = n => n.card?.asks ?? n.asks ?? 0;
  // What an open outcome holds up in other streams: the open outcomes there that wait on it by an outcome link, read from the
  // other end. blocksOut: source id => [{ key, title, stage, ws }].
  // blocksIn, the other way: target id => the open outcomes in other streams it waits on.
  const blocksOut = new Map(), blocksIn = new Map();
  for (const l of links) {
    const a = byId.get(l.source), b = byId.get(l.target);
    if (l.kind !== 'blocks' || !a || !b || a.stage === 'done' || b.stage === 'done' || row.get(a.id) === row.get(b.id)) continue;
    const xs = blocksOut.get(a.id) ?? blocksOut.set(a.id, []).get(a.id);
    if (!xs.some(x => x.key === b.key)) xs.push({ key: b.key, title: b.title, stage: b.stage, ws: row.get(b.id) });
    const ys = blocksIn.get(b.id) ?? blocksIn.set(b.id, []).get(b.id);
    if (!ys.includes(a)) ys.push(a);
  }
  // The title card's handles: one for each outcome at the other end, with its summary and the outcomes of this stream it is joined to.
  const ends = (mine, far) => {
    const by = new Map();
    for (const n of mine) for (const x of far(n)) {
      const e = by.get(x.key) ?? by.set(x.key, { key: x.key, title: x.title, stage: x.stage, ws: row.get(x.id), met: x.met ?? 0, lines: x.nl ?? 0, left: x.left ?? [], mine: [] }).get(x.key);
      e.mine.push(n.title);
    }
    return [...by.values()].sort((a, b) => String(a.ws).localeCompare(String(b.ws)));
  };
  const byKey = new Map(nodes.map(n => [n.key, n]));
  const count = l => {
    const mine = nodes.filter(n => row.get(n.id) === l.id), open = mine.filter(n => n.stage !== 'done');
    const outs = ends(mine, n => (blocksOut.get(n.id) ?? []).map(x => byKey.get(x.key))), ins = ends(mine, n => blocksIn.get(n.id) ?? []);
    const h = home?.find(s => s.id === l.id);
    return { id: l.id, n: mine.length, open: h ? h.open : open.length, asks: mine.filter(asks).length, questions: mine.reduce((a, n) => a + asks(n), 0), off: h ? h.own : l.mode === 'off',
      running: open.filter(n => n.stage === 'running').length, waits: open.filter(n => n.stage === 'open' && blocked.has(n.id)).length, blocksOut: outs.length, blocksIn: ins.length, outs, ins, ...(h ? { group: h.group } : {}) };
  };
  const streams = lanes.lanes.map(count).filter(x => x.n || home?.some(s => s.id === x.id) || (x.id === ws && lanes.lanes.some(l => l.id === ws && l.catchAll))); // an empty unplaced workstream stays itself, never all of them
  const crossing = l => row.get(l.source) !== row.get(l.target);
  if (!ws || !streams.some(x => x.id === ws)) {
    const all = links.map(l => (crossing(l) && l.kind === 'blocks' ? { ...l, kind: 'cross' } : l));
    return { nodes, links: all, columns: [], streams, ws: null, lanes: laneModel(lanes, nodes.map(n => ({ id: n.id, key: n.key, lane: n.lane, order: n.order }))) };
  }
  // A wait on another workstream comes in from that workstream's base node (kind 'portal', in the root's column),
  // one per workstream, which lists the outcomes it holds. An open wait the other way (theirs on ours) goes out to that
  // workstream's own node on the right (`out`), drawn the same way.
  const by = new Map(nodes.map(n => [n.id, n])), mine = nodes.filter(n => row.get(n.id) === ws), portals = new Map(), out = [];
  // An outcome of another stream that waits on a card here and also holds up a card here is one chip between them (`both`): a
  // line comes in on its left and goes out on its right, and its list names the outcome once.
  const mineIds = new Set(mine.map(n => n.id)), heldKeys = new Set(mine.flatMap(n => (blocksOut.get(n.id) ?? []).map(x => x.key)));
  const shared = new Set(mine.flatMap(n => (blocksIn.get(n.id) ?? []).map(x => x.key)).filter(k => heldKeys.has(k)));
  const base = (n, target) => {
    const w = row.get(n.id), both = shared.has(n.key), id = both ? `both:${n.key}` : `ws:${w}`;
    if (!portals.has(id)) portals.set(id, { id, kind: 'portal', key: both ? id : w, ws: w, title: w, stage: 'open', items: [], ...(both ? { both: true } : {}) });
    const p = portals.get(id);
    if (!(both ? p.items.length : p.items.some(x => x.key === n.key && x.for === target.key))) p.items.push({ key: n.key, title: n.title, stage: n.stage, ...(n.why ? { why: n.why } : {}), for: target.key });
    if (n.stage === 'waiting' || n.stage === 'running') p.stage = n.stage;
    return id;
  };
  const seen = new Set();
  for (const l of links) {
    const a = row.get(l.source) === ws, b = row.get(l.target) === ws;
    if (a && b) out.push(l);
    else if (b) { const src = base(by.get(l.source), by.get(l.target)), k = `${src}>${l.target}`; if (!seen.has(k)) { seen.add(k); out.push({ ...l, kind: 'cross', source: src }); } }
  }
  for (const n of mine) for (const x of blocksOut.get(n.id) ?? []) {
    if (shared.has(x.key)) { const id = `both:${x.key}`; if (!out.some(l => l.source === n.id && l.target === id)) out.push({ source: n.id, target: id, kind: 'cross' }); continue; }
    const id = `to:${x.ws}`, p = portals.get(id) ?? portals.set(id, { id, kind: 'portal', out: true, key: id, ws: x.ws, title: x.ws, stage: 'open', items: [] }).get(id);
    p.items.push({ key: x.key, title: x.title, stage: x.stage, for: n.key });
    if (x.stage === 'waiting' || x.stage === 'running') p.stage = x.stage;
    if (!out.some(l => l.source === n.id && l.target === id)) out.push({ source: n.id, target: id, kind: 'cross' });
  }
  // One connected graph: the workstream is the root, wired to each own outcome that has no other incoming wire.
  // Unplaced work (the catch-all lane) never runs, so its root wires to nothing: its outcomes stack beside it.
  const parked = !!lanes.lanes.find(l => l.id === ws)?.catchAll;
  // The same holds for an "Unplaced work" outcome inside a workstream: it is parked under the root, unwired.
  for (const n of mine) if (/^unplaced work$/i.test(String(n.title ?? '').trim())) n.parked = true;
  // Parked work has no wire at all: a wait on it moves no card (a card it alone fed hangs from the root).
  const idle = new Set(mine.filter(n => n.parked).map(n => n.id));
  for (let i = out.length - 1; i >= 0; i--) if (idle.has(out[i].source) || idle.has(out[i].target)) out.splice(i, 1);
  for (const id of [...portals.keys()]) if (!out.some(l => l.source === id || l.target === id)) portals.delete(id); // a portal with no wire left says nothing
  const fed = new Set(out.map(l => l.target)), root = { id: '__start', kind: 'start', key: '__start', title: ws, stage: 'done', parked };
  const roots = parked ? [] : mine.filter(n => !fed.has(n.id) && !n.parked).map(n => ({ source: root.id, target: n.id, kind: 'start' }));
  if (!mine.length) return { nodes: [...portals.values()], links: out, columns: [], streams, ws };
  return { nodes: [root, ...portals.values(), ...mine], links: [...out, ...roots], columns: [], streams, ws, parked };
}

// A card in a frame of the work stream gets no start wire: it would cross the other frames and read as a link
// between groups. A card in no frame keeps its own; real waits are never touched. frames: [{ members: [cardId] }], the stored ones.
export function unframedStarts(links, frames = []) {
  const held = new Set(frames.flatMap(f => f.members ?? []));
  return held.size ? links.filter(l => l.kind !== 'start' || !held.has(l.target)) : links;
}

// The frames the start node draws a line to: a frame
// none of whose cards waits on a card outside it. A wait from another work stream's stub (cross) or a proposed one does not count.
export function startFrames(links, frames = []) {
  const waits = links.filter(l => l.kind !== 'start' && l.kind !== 'cross' && l.kind !== 'proposed');
  return frames.filter(f => { const in_ = new Set(f.members ?? []); return !waits.some(l => in_.has(l.target) && !in_.has(l.source)); });
}

// All outcomes with their tickets inside: one frame per outcome, its tickets as small nodes laid out by what
// waits on what, and wires for every wait, inside a frame or across two. Read only.
export function nestData(outs = [], { filter = 'open', hideDone = false, now = 0, ctx = undefined } = {}) {
  const { recentlyDone } = finishedKept(outs, now);
  const keep = o => !(hideDone && o.reached) && (filter === 'all' || (filter === 'open' ? !o.reached || recentlyDone(o) : !o.reached && (o.asks.length || o.live.length)));
  const rank = o => (o.asks.length ? 0 : o.live.length ? 1 : o.reached ? 3 : 2);
  const shown = outs.filter(keep).sort((a, b) => rank(a) - rank(b) || b.n - a.n), byId = {};
  for (const o of outs) for (const k of o.kids) byId[k.id] = k;
  const frames = [], nodes = [], have = new Set();
  shown.forEach((o, i) => {
    const live = new Map(o.live.map(l => [l.t.id, l.run]));
    frames.push({ id: o.id, num: i + 1, title: o.title, d: o.d, n: o.n, asks: o.asks.length, live: o.live.length, running: o.running.length, reached: o.reached,
      stage: o.asks.length ? 'waiting' : o.live.length ? 'running' : o.reached ? 'done' : 'open' });
    for (const k of o.kids) {
      if (have.has(k.id)) continue;
      have.add(k.id);
      nodes.push({ id: k.id, kind: 'ticket', key: k.id, outcome: o.id, frame: o.id, fy: forYou(k, ctx), title: plain(k.title ?? k.id), stage: live.has(k.id) ? 'live' : k.stage, reading: k.stage === 'waiting' && !!ctx?.reading?.has(k.id), repo: k.repo ?? null, job: k.job ?? null, roles: k.roles ?? null,
        face: ticketFace(k, { byId, run: live.get(k.id), now }) });
    }
  });
  const links = [];
  for (const n of nodes) for (const b of byId[n.id]?.blockers ?? []) {
    if (!have.has(b)) continue;
    if (n.stage === 'done' && byId[b]?.stage === 'done') continue; // two done tickets: history, not a wait
    links.push({ source: b, target: n.id, kind: 'blocks' });
  }
  return { nodes, links, frames, columns: [] };
}
