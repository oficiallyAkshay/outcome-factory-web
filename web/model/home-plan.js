// How long the factory runs with no answer from the owner, from the live tickets. Pure: data in, data out.
// It plays the queue forward: the engine's order (rank, high first), each workstream's slots, the factory's slots and what waits on
// what. Each ticket takes the typical slot time of its job. So every hour here is an estimate, and it moves as work finishes.

// Slot hours a finished ticket took: the time its agent steps ran, all its runs added, each step cut at 2 h so a step that only
// waited does not count as work. Measured on a live board over 7 days.
import { lineProof } from './proof-time.js';
export const HOURS = { build: 0.34, review: 0.23 };
const WORK = new Set(Object.keys(HOURS));

// Expected work: one row for each unmet Done-when line of an open outcome, `each` agent-hours long, the later tickets a line brings.
// It waits for the line's own open tickets, since reviews and proofs file their fixes after those; with none, for the outcome's open
// tickets. With none of those only a proof can file it (`late`): it is drawn with the stream's first work, since alone between two proofs it read as
// real work, but it takes no slot from what can run and does not keep the factory busy.
// It is a ticket of the outcome, so the outcome closes after it.
function expectedRows(tickets, each) {
  const kids = new Map(), out = [], shut = t => ['done', 'stopped', 'cancelled'].includes(t.stage) || t.intent !== 'open';
  for (const t of tickets) if (t.parent && t.kind !== 'gate') (kids.get(t.parent) ?? kids.set(t.parent, []).get(t.parent)).push(t);
  for (const o of tickets) {
    if (o.parent || !kids.has(o.id) || shut(o)) continue;
    const open = kids.get(o.id).filter(k => !shut(k));
    for (const l of o.lines ?? []) {
      if (l.state === 'met') continue;
      const own = open.filter(k => [k.line].flat().includes(l.line)), first = own.length ? own : open;
      out.push({ id: `${o.id}#${l.line}`, parent: o.id, lane: o.lane, job: 'build', stage: o.stage === 'new' ? 'new' : 'ready', intent: 'open', rank: -Infinity, priority: o.priority,
        blockers: first.map(k => k.id), soon: each, late: !first.length });
    }
  }
  return out;
}
// What keeps a ticket from its slot in the next turn, in the engine's own words (the row's `explain`): { sign } under a stop sign, which only the
// owner takes off; { from } the hour of its next try or its next look; { from: turn } it needs this machine, whose slots are taken for a turn.
// The engine's own fields come first: `wait: { turn: true, service, kind: 'pr.new', since, until, ms, problem, cause: 'queue'|'refusal'|null }`
// (the WaitForTurn schema of its OpenAPI; times in epoch ms). The sentence is the fallback for an older engine, which sent `kind: 'turn'`.
export const LONG_WAIT = 0.5; // hours: with no `problem` from the engine, a wait for a turn longer than this is a problem
export const TURN_CAUSE = { queue: 'the engine paces new pull requests', refusal: 'GitHub refused a write' };
export function turnWait(t, clock) {
  const w = t?.wait;
  if (!w || (w.turn !== true && w.kind !== 'turn')) return null;
  const at = typeof w.until === 'number' ? w.until : Date.parse(w.until);
  if (!Number.isFinite(at)) return null;
  const from = Math.max(0, (at - clock) / 36e5);
  const since = typeof w.since === 'number' ? w.since : Date.parse(w.since);
  const length = Number.isFinite(w.ms) ? w.ms / 36e5 : Number.isFinite(since) ? (at - since) / 36e5 : null; // hours the wait lasts in all
  const cause = w.cause ? (TURN_CAUSE[w.cause] ?? String(w.cause)) : null;
  const long = typeof w.problem === 'boolean' ? w.problem : (length ?? from) > LONG_WAIT;
  return { at, from, length, cause, long };
}
const span = h => { const m = Math.round(h * 60); return m >= 120 ? `${Math.round(m / 60)} h` : `${m} min`; };
// What the card says of a wait for a turn: a short wait in its own words, a long one as a problem with its cause.
export function turnWords(t, clock) {
  if (!t?.wait) return null; // no wait: the clock is not read
  const w = turnWait(t, clock ?? Date.now());
  if (!w) return null;
  const hhmm = new Date(w.at).toISOString().slice(11, 16), len = w.length != null ? ` (${span(w.length)} wait)` : '';
  return w.long ? `waits too long for its turn, until ${hhmm} UTC${len}${w.cause ? `: ${w.cause}` : ''}` : `waits for its turn at ${hhmm} UTC${len}`;
}
export function holdNow(t, clock, turn) {
  if (t.stage === 'running') return {};
  const w = turnWait(t, clock);
  if (w) return w.long ? { from: w.from, turn: true, problem: w.cause ?? 'a long wait for its turn' } : { from: w.from, turn: true };
  const e = String((typeof t.explain === 'object' ? t.explain?.text : t.explain) ?? '');
  if (/^held: the stop sign/.test(e)) return { sign: true };
  const day = /(\d{4}-\d\d-\d\d) (\d\d:\d\d) UTC/.exec(e);
  if (/^Watching until/.test(e) && day) { const from = Math.max(0, (Date.parse(`${day[1]}T${day[2]}Z`) - clock) / 36e5); return from > 168 ? { far: true } : { from }; } // a watch past a week is no work of this plan
  const time = /(?:next try is at|looks again at) (\d\d):(\d\d) UTC/.exec(e);
  if (time) { const d = new Date(clock); d.setUTCHours(+time[1], +time[2], 0, 0); const h = (d - clock) / 36e5; return { from: h < -12 ? h + 24 : Math.max(0, h) }; }
  return /only on this machine|free slot on this machine/.test(e) ? { from: turn } : {};
}
// The scheduler's order, for the page's own play: what runs now holds its slot, then urgent work and all it needs, then the outcome's turn.
export function boardOrder(rows) {
  const byId = new Map(rows.map(t => [t.id, t])), urgent = new Set(), head = t => byId.get(t.outcome ?? t.parent ?? t.id) ?? t, on = t => t.stage === 'running', cmp = (a, b) => (a === b ? 0 : a - b);
  const lift = t => { if (!t || urgent.has(t.id) || ['done', 'stopped'].includes(t.stage)) return; urgent.add(t.id); for (const b of t.blockers ?? []) lift(byId.get(b)); lift(byId.get(t.parent)); };
  for (const t of rows) if (t.priority === 1) lift(t);
  return (a, b) => on(b) - on(a) || urgent.has(b.id) - urgent.has(a.id) || cmp(head(a).order ?? Infinity, head(b).order ?? Infinity) || cmp(head(a).created ?? 0, head(b).created ?? 0) || cmp(b.rank ?? 0, a.rank ?? 0) || String(a.id).localeCompare(String(b.id));
}

// each: the hours of expected work a line brings (null: the plan of filed work alone, as before). hours: slot hours by job.
// tickets: GET /api/tickets rows. asking: Set of ticket ids with an open question. lanes: [{ id, slots, off }]. total: slots.
export function homePlan(filed, { asking = new Set(), lanes = [], total = 1, now: clock = Date.now(), each = null, hours = HOURS } = {}) {
  const tickets = each ? [...filed, ...expectedRows(filed, each)] : filed, H = t => t.soon ?? hours[t.job], known = l => l.filter(t => t.soon === undefined);
  const holds = new Map(each == null ? [] : filed.map(t => [t.id, holdNow(t, clock, hours.build)])), from = t => holds.get(t.id)?.from ?? 0;
  const byId = new Map(tickets.map(t => [t.id, t])), kids = new Map(), lane = new Map(lanes.map(l => [l.id, l]));
  for (const t of tickets) if (t.parent) (kids.get(t.parent) ?? kids.set(t.parent, []).get(t.parent)).push(t);
  const shut = t => !t || t.stage === 'done' || t.stage === 'cancelled' || t.intent === 'cancelled' || t.intent === 'closed';
  const kidsOf = id => (kids.get(id) ?? []).filter(k => !shut(k));
  // An outcome's review is work while tickets under it are open, and it runs after them. After that only its proofs are left.
  const outcome = t => !t.parent && ((t.lines?.length ?? 0) > 0 || kids.has(t.id));
  const work = tickets.filter(t => !shut(t) && t.intent === 'open' && WORK.has(t.job) && lane.has(t.lane) && (!outcome(t) || known(kidsOf(t.id)).length));
  // What a ticket waits on: its open blockers; an outcome is closed when its own tickets are.
  const own = t => (t.blockers ?? []).filter(b => !(t.closedBlockers ?? []).includes(b) && !shut(byId.get(b)));
  // A ticket also waits on what its outcome waits on.
  const waited = new Map(), waits = t => waited.get(t.id) ?? waited.set(t.id, [...new Set([...own(t), ...(t.parent && byId.has(t.parent) ? own(byId.get(t.parent)) : [])])].filter(b => b !== t.id && b !== t.parent)).get(t.id);
  const proofs = new Map(); // outcome → the soonest each unmet line's proof can be met
  const proofsOf = t => proofs.get(t.id) ?? proofs.set(t.id, (t.lines ?? []).map(l => ({ line: l, ...lineProof(l, clock, known(kidsOf(t.id)).length > 0) }))).get(t.id);
  const stuck = (t, off) => t.intent !== 'open' || !!(holds.get(t.id)?.sign || holds.get(t.id)?.far || holds.get(t.id)?.problem) || t.stage === 'stopped' || t.stage === 'new' || t.job === 'owner' || (WORK.has(t.job) && !off && !!lane.get(t.lane)?.off);
  // The questions a ticket waits on, itself included, through everything before it; null when something else holds it for good.
  const memo = new Map();
  const roots = id => {
    if (memo.has(id)) return memo.get(id);
    memo.set(id, null); // a circle holds itself
    const t = byId.get(id); let out = new Set();
    if (shut(t)) { memo.set(id, out); return out; }
    if (asking.has(id)) out.add(id); else if (stuck(t)) return null;
    const before = [...waits(t), ...((WORK.has(t.job) && !outcome(t)) || asking.has(id) ? [] : (kids.get(id) ?? []).filter(k => !shut(k)).map(k => k.id))];
    for (const b of before) { const r = roots(b); if (!r) return null; for (const x of r) out.add(x); }
    memo.set(id, out); return out;
  };
  const can = work.filter(t => roots(t.id)), alone = can.filter(t => !roots(t.id).size), freed = can.filter(t => roots(t.id).size);
  const order = each != null ? boardOrder(tickets) : (a, b) => (b.rank ?? 0) - (a.rank ?? 0) || String(a.id).localeCompare(String(b.id));

  // One pass of the queue: when each ticket starts and ends.
  function play(list, slotsOf, all) {
    const inPlay = new Set(list.map(t => t.id)), end = new Map(), at = new Map(), used = new Map(), left = [...list].sort(order), on = [];
    let now = 0, busy = 0; // busy: the slots taken
    // The hour an outcome closes: { built, at, line } with the last proof it waits on; at is null while its work is open.
    const closes = new Map();
    const close = t => {
      if (closes.has(t.id)) return closes.get(t.id);
      const ks = kidsOf(t.id); if (inPlay.has(t.id) ? !end.has(t.id) : ks.some(k => !end.has(k.id))) return { at: null };
      const built = inPlay.has(t.id) ? end.get(t.id) : Math.max(0, ...ks.map(k => end.get(k.id)));
      let at = built, line = null;
      for (const p of proofsOf(t)) { const x = p.at ?? built + p.after; if (x > at) { at = x; line = p.line; } }
      const c = { built, at, line }; closes.set(t.id, c); return c;
    };
    const open = (id, seen = new Set()) => { // still open at `now`: an outcome whose last proof is not met, work that has not ended, or a ticket that holds some
      if (seen.has(id)) return false; seen.add(id);
      const t = byId.get(id); if (shut(t)) return false;
      if (outcome(t)) { const c = close(t); return c.at == null || c.at > now + 1e-9; }
      if (inPlay.has(id)) return !(end.get(id) <= now + 1e-9);
      return !WORK.has(t.job) && (waits(t).some(b => open(b, seen)) || kidsOf(id).some(k => open(k.id, seen)));
    };
    const ready = t => !waits(t).some(b => open(b)) && !(outcome(t) && kidsOf(t.id).some(k => open(k.id)));
    while (left.length || on.length) {
      for (let i = 0; i < left.length;) {
        const t = left[i], k = t.late ? `${t.lane}#late` : t.lane;
        if ((!t.late && busy >= all) || (used.get(k) ?? 0) >= slotsOf(t.lane) || from(t) > now + 1e-9 || !ready(t)) { i++; continue; }
        left.splice(i, 1); const e = now + H(t); at.set(t.id, now); end.set(t.id, e); on.push([e, t]); used.set(k, (used.get(k) ?? 0) + 1); if (!t.late) busy++;
      }
      // The next hour something changes: a run ends, or a proof can be met.
      const next = Math.min(...on.map(x => x[0]), ...left.map(from).filter(h => h > now + 1e-9), ...new Set(left.flatMap(waits).map(b => byId.get(b)).filter(outcome).map(t => close(t).at).filter(x => x != null && x > now + 1e-9)));
      if (!Number.isFinite(next)) break; // what is left can never start
      now = next; on.sort((a, b) => a[0] - b[0]);
      while (on.length && on[0][0] <= now + 1e-9) { const [, t] = on.shift(), k = t.late ? `${t.lane}#late` : t.lane; used.set(k, used.get(k) - 1); if (!t.late) busy--; }
    }
    const why = t => waits(t).map(b => byId.get(b)).filter(outcome).map(o => ({ o, ...close(o) })).filter(c => c.at != null);
    // What t waited for last, and the hour that came: a wait past it is a wait for a slot.
    const after = t => [...waits(t), ...(outcome(t) ? kidsOf(t.id).map(k => k.id) : [])].map(b => byId.get(b)).map(b => ({ b, at: outcome(b) ? close(b).at ?? 0 : end.get(b.id) ?? 0 })).sort((a, b) => b.at - a.at)[0] ?? { b: null, at: 0 };
    // dry: the first hour nothing runs, though work may still wait on a proof.
    let dry = 0; for (const [id, x] of [...at].filter(([id]) => !byId.get(id).late).sort((a, b) => a[1] - b[1])) { if (x > dry + .25) break; dry = Math.max(dry, end.get(id)); }
    return { at, end, why, after, close, dry, hours: Math.max(0, ...end.values()) };
  }
  const slotsOf = id => lane.get(id)?.slots ?? 0;
  const first = play(alone, slotsOf, total), then = play(can, slotsOf, total);
  const sum = l => l.reduce((n, t) => n + H(t), 0), last = (l, p) => Math.max(0, ...l.map(t => p.end.get(t.id) ?? 0));

  const streams = lanes.map(l => {
    const mine = alone.filter(t => t.lane === l.id), more = freed.filter(t => t.lane === l.id);
    // A paused workstream shows what it would run on its own slots.
    if (l.off) {
      const list = work.filter(t => t.lane === l.id && !asking.has(t.id) && !stuck(t, true)), h = l.slots ? sum(known(list)) / l.slots : 0;
      return { id: l.id, off: true, n: known(list).length, peak: 0, work: sum(known(list)), hours: h, run: h ? [[0, h]] : [], waits: [], asks: [], add: 0 };
    }
    const whyWait = (t, x) => { const a = first.after(t); if (from(t) > .02 && x <= from(t) + .02) return { why: 'later' }; return x > a.at + .02 || !a.b ? { why: 'slot' } : { why: 'work', on: { id: a.b.soon === undefined ? a.b.id : a.b.parent, title: (a.b.soon === undefined ? a.b : byId.get(a.b.parent))?.title ?? '' } }; };
    // The stretches it works, and for each pause between two what ended just before the next one could start.
    const spans = mine.filter(t => first.at.has(t.id)).map(t => [first.at.get(t.id), first.end.get(t.id), t]).sort((a, b) => a[0] - b[0]);
    const run = [], parts = [], gaps = [], min = Math.max(.5, Math.min(first.hours, 48) / 12); // a shorter pause is finer than the estimate: the stretch goes on
    for (const [x, y, t] of spans) {
      const p = run.at(-1);
      const by = waits(t).map(b => byId.get(b)).filter(b => b && Math.abs((first.end.get(b.id) ?? -1) - x) < 1e-6 && b.lane !== l.id)[0];
      const c = first.why(t).find(c => c.line && Math.abs(c.at - x) < 1e-6);
      const least = c ? Math.max(.25, first.hours / 100) : by ? .25 : min; // a pause that a proof or another workstream causes always shows
      const add = () => { const b = parts.at(-1); b.all += y - x; if (t.soon === undefined) b.n++; else b.soon += y - x; };
      if (p && x - p[1] < least) { p[1] = Math.max(p[1], y); add(); continue; }
      const shown = p || x >= (each == null ? least : .02); // with expected work every blank has its reason, however short
      if (shown) {
        gaps.push({ from: p?.[1] ?? 0, to: x, after: c ? null : by?.lane ?? null, proof: c ? { id: c.o.id, title: c.o.title, lane: c.o.lane, line: c.line.text, built: c.built } : null, ...(c || by ? {} : whyWait(t, x)) });
      }
      run.push([shown ? x : 0, y]); parts.push({ all: 0, soon: 0, n: 0 }); add();
    }
    const held = new Map(); // question's workstream → agent-hours of this one it holds
    for (const t of more) { const ls = new Set([...roots(t.id)].map(q => byId.get(q)?.lane)); const k = ls.has(l.id) ? l.id : [...ls][0]; held.set(k, (held.get(k) ?? 0) + H(t)); }
    const end = run.at(-1)?.[1] ?? 0;
    // Work a question holds may also wait on a running proof of another workstream (its tickets are all done): the longest one shows
    // after the last stretch, before the question.
    const far = new Map();
    for (const t of more) for (const c of then.why(t)) if (c.line && c.o.lane !== l.id && !kidsOf(c.o.id).length && c.at > end + .25) { const f = far.get(c.o.id) ?? far.set(c.o.id, { ...c, n: 0, h: 0 }).get(c.o.id); if (t.soon === undefined) f.n++; f.h += H(t); }
    const longest = [...far.values()].sort((a, b) => b.at - a.at)[0];
    if (longest) gaps.push({ from: end, to: longest.at, after: null, proof: { id: longest.o.id, title: longest.o.title, lane: longest.o.lane, line: longest.line.text, built: longest.built, n: longest.n, work: longest.h } });
    // The proofs that run now with no ticket left under them: each has its line, one after the other, in a wait for a proof or after the last
    // stretch. No work is drawn between them.
    if (each != null) {
      const own = []; for (const o of tickets) if (o.lane === l.id && outcome(o) && !shut(o) && !stuck(o) && roots(o.id)?.size === 0 && !known(kidsOf(o.id)).length) for (const p of proofsOf(o)) if (p.at > 0 && p.line.proof) own.push({ to: p.at, proof: { id: o.id, title: o.title, lane: o.lane, line: p.line.text, built: 0 } });
      own.sort((a, b) => a.to - b.to);
      const chain = (from, till) => { const out = []; for (const p of own) { const at = out.at(-1)?.to ?? from; if (p.to > at + .25 && p.to < till - .25) out.push({ from: at, to: p.to, after: null, proof: p.proof }); } return out; };
      for (let i = 0; i < gaps.length; i++) if (gaps[i].proof) { const c = chain(gaps[i].from, gaps[i].to); if (c.length) { gaps[i].from = c.at(-1).to; gaps.splice(i, 0, ...c); i += c.length; } }
      gaps.push(...chain(Math.max(end, ...gaps.map(g => g.to)), Infinity));
    }
    const add = Math.max(0, last([...mine, ...more], then) - end), all = [...held.values()].reduce((a, b) => a + b, 0);
    // The most of its slots it fills at once: fewer than its slots with tickets to spare means its own tickets wait on each other.
    const peak = Math.max(0, ...spans.map(([x]) => spans.filter(([a, b]) => a <= x + 1e-9 && x < b - 1e-9).length));
    // Each stretch: its filed work first, and its expected work as the end of it, by their share of its agent-hours.
    const cut = i => run[i][1] - (run[i][1] - run[i][0]) * (parts[i].all ? parts[i].soon / parts[i].all : 0);
    const solid = run.map(([x], i) => [x, cut(i), parts[i].n, parts[i].all - parts[i].soon]).filter((_, i) => parts[i].n), soon = run.map(([, y], i) => [cut(i), y, parts[i].soon]).filter(q => q[2] > 0);
    return { id: l.id, off: false, n: known(mine).length, peak, work: sum(known(mine)), hours: end, run, filed: solid, soon, more: mine.filter(t => t.soon !== undefined).reduce((n, t) => n + t.soon, 0), lines: mine.filter(t => t.soon !== undefined).length, waits: gaps, add,
      asks: [...held].map(([from, h]) => ({ from, work: h, hours: all ? Math.min(add, all / Math.max(1, l.slots)) * h / all : 0 })) };
  });
  // One line for each pair of work streams where an open outcome of one waits on an open outcome of the other (the outcome links of the graph, the
  // blockers of the outcome's own ticket), also when the held stream has other work. It starts where the blocking outcome ends in the plan (`at`, null
  // while a question or a stopped ticket holds it: no time is made up). A pair a pause or a proof already draws gets no second line.
  const pairs = new Map();
  for (const h of tickets) {
    if (!outcome(h) || shut(h) || h.parent || h.intent !== 'open' || !lane.has(h.lane)) continue;
    for (const b of own(h)) {
      const bt = byId.get(b), o = bt && (bt.parent ? byId.get(bt.parent) : bt);
      if (!o || o === h || shut(o) || !outcome(o) || o.parent || o.lane === h.lane || !lane.has(o.lane)) continue;
      const k = `${o.lane}>${h.lane}`, p = pairs.get(k) ?? pairs.set(k, { from: o.lane, to: h.lane, blocker: null, at: null, held: [] }).get(k), c = then.close(o).at;
      if (!p.held.some(x => x.id === h.id)) p.held.push({ id: h.id, title: h.title ?? h.id });
      if (!p.blocker || (c != null && (p.at == null || c < p.at))) { p.blocker = { id: o.id, title: o.title ?? o.id }; p.at = c; }
    }
  }
  const drawn = (p) => { const s = streams.find(x => x.id === p.to); return !!s?.waits?.some(w => w.after === p.from || (w.proof && w.proof.lane === p.from)); };
  const holdLines = [...pairs.values()].filter(p => !drawn(p));
  // All open work, split once: runs without you (`work`), waits for an answer (`freed`), and what no answer frees: its workstream is paused,
  // or something stopped holds it. The four add up to all open work (`open`).
  const rest = work.filter(t => !roots(t.id)), parked = { paused: sum(known(rest).filter(t => lane.get(t.lane)?.off)), stopped: sum(known(rest).filter(t => !lane.get(t.lane)?.off)) };
  const problems = filed.filter(t => holds.get(t.id)?.problem && !shut(t)).map(t => ({ id: t.id, cause: holds.get(t.id).problem }));
  return { streams, holdLines, parked, problems, all: sum(known(work)), spans: [...first.at].map(([id, x]) => [x, first.end.get(id)]), hours: first.hours, dry: first.dry, add: Math.max(0, then.dry - first.dry), work: sum(known(alone)), freed: sum(known(freed)), freedMore: sum(freed) - sum(known(freed)), n: known(alone).length,
    held: known(work).length - known(can).length, open: known(work).length };
}
