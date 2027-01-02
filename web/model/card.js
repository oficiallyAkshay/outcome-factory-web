// The card's data, pure: cardModel(o, outById, { place, depth, ctx }) turns an outcome from model/outcomes.js outcomes() into what the card shows.
// No module state. What the page knows and the outcome does not (the open questions, the answers being read, a paused factory)
// comes in as `ctx` = { asking: Set|null, reading: Map, paused: bool }, the same shape model/cells.js cellOf takes.
import { waitingFor } from './waiting.js';
import { machineWait } from './machine-wait.js';
import { plainAct } from './agent-act.js';
import { prFacts } from './ci.js';
import { waitIds } from './rules.js';
import { FILED_SHOW_MS } from '../core/timing.js';
import { cellOf, holderOf, cellWord, noCtx, forYou, onMerge, STAGE_WORD } from './cells.js';
import { cap } from './words.js';
import { plain, bareTitle, namedTickets, proofNow, finalReview } from './outcomes.js';
import { deepKids, outcomesBelow } from './tree.js';
import { isCancelled } from './tickets.js';

// The step a run is on, in words, when the engine sends no label for it.
const STEPS = { 'build/make': 'Making the change', 'build/push': 'Pushing the branch', 'build/pr': 'Opening the pull request', 'build/arm': 'Setting up the merge',
  'build/merged': 'Waiting for the merge', 'build/report': 'Writing the report', 'review/review': 'Checking the done-when lines', 'review/children': 'Filing tickets',
  'review/apply': 'Applying the review', 'review/filing': 'Filing', 'filing/review': 'Planning the tickets', 'filing/filing': 'Filing', 'filing/apply': 'Filing the tickets',
  'build/pagebrief': 'Writing the page brief', 'build/check': 'Running the checks', 'build/pagereview': 'Reviewing the page change', 'build/pagecheck': 'Checking the page method',
  'build/look': 'Waiting for your look', 'build/land': 'Getting the change merged', 'build/landed': 'Checking the merge', 'build/deployed': 'Waiting for the deploy', 'build/live-check': 'Checking it live',
  'design/brief': 'Writing the design brief', 'design/draw': 'Drawing the look', 'design/review': 'Reviewing the drawing', 'design/seal': 'Saving the reviewed pictures', 'design/ask': 'Asking you',
  'design/build': 'Building the picked look', 'design/check': 'Running the checks', 'design/match': 'Checking the built page', 'design/matched': 'Comparing the page with the look', 'design/look': 'Waiting for your look',
  'design/land': 'Getting the change merged', 'design/landed': 'Checking the merge', 'design/deployed': 'Waiting for the deploy', 'design/report': 'Writing the report',
  'proof-check/read': 'Reading the proof', 'proof-check/why': 'Finding why the proof is not met', 'proof-check/explain': 'Finding why the proof is not met', 'audit/read': 'Reading the repository', 'audit/report': 'Writing the report' };
export const stepName = id => (id ? STEPS[id] ?? String(id).split('/').pop().replace(/^./, c => c.toUpperCase()) : null);
// A step that says no more than "Running" does: once the agent says what it does this moment, that takes its place.
const PLAIN_STEP = STEPS['build/make'];

// A ticket cancelled on the tracker is not work: it shows nowhere. Only a stopped ticket that was not cancelled failed.
const live = ks => ks.filter(k => !isCancelled(k));
const liveKids = x => live(x.kids);
// Every ticket below an outcome, through its child outcomes, at any depth; and the outcome with every outcome under it.
const leaves = (o, outById) => deepKids(o, { byOut: outById, kids: liveKids });
const below = (o, outById, post = false) => outcomesBelow(o, { byOut: outById, kids: liveKids, post });
// An outcome in review: its head has a live run once its tickets settle. Stage 'running' alone also covers a run that waits to start again.
const reviewsNow = x => !!(x.head && !x.head.synthetic && x.kids.length && (x.live ?? []).some(l => l.t.id === x.head.id));
// How many outcomes under this one (at any depth) are in review.
const inReview = (o, outById) => below(o, outById).filter(x => x !== o && reviewsNow(x)).length;
// Answers sent and not yet read by the engine (ticket id -> { at }): the question count drops at once for them, and the card's badge says
// the answer's progress as one live line, with the steps on hover, the way the review's line shows.
export const READING_LINE = cellWord('a'); // the reading cell's word, so the badge and the cell say it the same way
export const READING_STEPS = ['Your answer is in', 'It reads it at its next check', 'Back to work'];
const asks_ = (k, ctx) => cellOf(k, ctx) === 'q';
// While the whole factory is paused nothing merges or runs, so no card says Merging.
const merges = (k, ctx) => !ctx.paused && onMerge(k.why) && (k.stage === 'held' || (k.stage === 'waiting' && !!ctx.asking && !ctx.asking.has(k.id) && !ctx.reading?.has(k.id))); // the page turns a waiting ticket that no open question holds into 'held'
// The questions outcomes ask in their own name: the head of this outcome and of each outcome under it. A head with tickets under it
// asks only when the engine lists its question (it may wait on its review or a merge); one with none asks like any ticket.
function headAsks(o, outById, ctx) {
  return below(o, outById, true).flatMap(x => {
    const h = x.head ?? {};
    return h.stage === 'waiting' && !h.synthetic && !ctx.reading.has(h.id) && (x.kids.length ? !!ctx.asking?.has(h.id) : asks_(h, ctx)) ? [h] : [];
  });
}
// The head tickets of an outcome and of every outcome under it, at any depth (a head can wait on its own merge).
const headsBelow = (o, outById) => below(o, outById).map(x => x.head).filter(h => h && !h.synthetic);
// Built once per outcome map (a WeakMap keyed by the map itself, so it is still a pure function of its input): every ticket by id,
// and every live run by its ticket. Each card looks things up here instead of walking every outcome again (graphData was O(outcomes²)).
const indexes = new WeakMap();
function indexOf(outById) {
  let x = indexes.get(outById);
  if (!x) {
    const outs = Object.values(outById);
    x = { tickets: new Map(outs.flatMap(t => [t.head, ...t.kids]).filter(Boolean).map(t => [t.id, t])), live: new Map(outs.flatMap(t => (t.live ?? []).map(l => [l.t.id, l]))) };
    indexes.set(outById, x);
  }
  return x;
}
// Every open blocker of a ticket, each made by named(id, via): its own blockers that are not done; with none, the hold of the outcome it
// sits in, or of an outcome above that one (via: that outcome). The card's held cells and the Plan tab's held ticket nodes both read it.
export function openWaits(k, lookup, named) {
  // A ticket whose only wait is its outcome's is a queued ticket: the wait shows once, on the outcome.
  const all = waitsWithOutcome(k, lookup, named);
  return all.length && all.every(w => w.via) ? [] : all;
}
function waitsWithOutcome(k, lookup, named) {
  // The engine's own list of what holds it (`blockedBy`) comes first: it also names a wait that left no blocker link. A blocker of an
  // outcome above the ticket says it came from there.
  const said = (k.blockedBy ?? []).filter(b => lookup(b)?.stage !== 'done');
  if (said.length) return said.map(b => {
    let via;
    for (let up = (k.blockers ?? []).includes(b) ? null : lookup(k.parent), n = 0; up && !via && n < 8; up = lookup(up.parent), n++) if ((up.blockers ?? []).includes(b)) via = up.id;
    return { ...named(b, via), blocked: true };
  });
  const own = (k.blockers ?? []).filter(b => lookup(b)?.stage !== 'done');
  if (own.length) return own.map(b => named(b));
  for (let up = lookup(k.parent), n = 0; up && n < 8; up = lookup(up.parent), n++) {
    const b = (up.blockers ?? []).filter(id => lookup(id)?.stage !== 'done' && lookup(id)?.parent !== up.id);
    if (b.length) return b.map(id => named(id, up.id));
  }
  return [];
}
// The cell a ticket shows on its outcome's card, by id: the letter cardModel gives it (a run the engine has going is 'r'). null when no
// outcome holds the ticket. The header's cell strip (slot-cells.js) shows it on each cell that holds a run.
export function ticketCell(id, outById = {}, ctx = noCtx()) {
  const idx = indexOf(outById), t = idx.tickets.get(id);
  return t ? cellOf(t, { ...ctx, live: { has: x => idx.live.has(x) } }) : null;
}
// What the engine says a running ticket does now, for the header's list of cells: { step, label, who, holder, act }, or null when the board does not hold
// the ticket or says nothing of a run. who is the holder's name; act is its status line, never a raw command.
export function ticketNow(id, outById = {}) {
  const t = indexOf(outById).tickets.get(id), n = t?.now;
  return n ? { step: n.step ?? null, label: n.label ?? null, who: holderOf(t, 'r')?.word ?? null, holder: holderOf(t, 'r'), act: plainAct(n.act) } : null;
}
const own = o => ({ tickets: new Map([o.head, ...o.kids].filter(Boolean).map(t => [t.id, t])), live: new Map((o.live ?? []).map(l => [l.t.id, l])) });
// Why a Done-when line no ticket serves has none, from its outcome's lines: Watched, After the lines it waits on or After your pick
// (a muted row, the reason on hover), else Not filed or Review not reached. A line the engine gives a reason (not fully filed, its work
// stream off) says that reason first, so Review not reached is left only to a filed line whose review has not run. A met line says nothing here. Lines and child rows share it.
const lineName = (lines, n) => { const l = lines[n - 1]; return l ? cap(l.label ?? plain(l.text)) : `line ${n}`; };
function whyOf(lines, l) {
  if (l.met) return {};
  if (l.reasonSay) return { say: l.reasonSay };
  if (l.watch) return { say: 'Watched' };
  const w = l.waits;
  if (w === 'owner' || (Array.isArray(w) && w.includes('owner'))) return { after: 'After your pick' };
  const ns = Array.isArray(w) ? w.filter(Number.isInteger) : [];
  if (ns.length) { const ws = ns.map(n => lineName(lines, n)); return { after: `After ${ws.length > 1 ? `${ws.slice(0, -1).join(', ')} and ${ws.at(-1)}` : ws[0]}` }; }
  return { say: l.state === 'not met' ? 'Not filed' : 'Review not reached' };
}

// The card's lines as a tree: a line sits under the first line it depends on (`parents`), right after it;
// a line with no parent keeps its order at the top level. Each row of a tree gets `tree` = { d: its depth, rails: the levels whose
// guide runs on through it (an ancestor with a later sibling), more: a later sibling follows, down: it has children }, and a line with
// two or more parents lists the others as `needs`. ns[i] is row i's line number (null for a row of loose tickets). With no parent
// on any row the rows come back as they were.
// What a line's hover card shows besides its own words: its proof as the engine gives it, the lines
// it needs (its parents) and the lines it unlocks (the lines that name it as a parent), each with what draws its mark. `what` is the
// line's own sentence (its detail without a Proof or After row), which says what its target counts. `next` is its next check: the
// scheduler's (`kind`, with `lineText`, the words of the line a proof-met event names), else from an older engine its time alone
// (`kind` clock), else null. `checkIns` is null when the engine sent none. `reason` is the engine's words for the proof's state.
export const bareDetail = d => (d ? d.replace(/(^|\s)(?:Proof|After):\s[^\n]*/g, '').trim() : '');
function nextOf(lines, l) {
  if (l.nextKind === undefined) return Number.isFinite(l.nextCheck) ? { kind: 'clock', at: l.nextCheck } : null;
  const x = l.nextKind, i = x?.line ? lines.findIndex(y => y.key === x.line) : -1;
  return x ? { ...x, ...(x.line ? { lineText: i >= 0 ? lineName(lines, i + 1) : x.line } : {}) } : null;
}
// The engine's optional facts of a line (model/outcomes.js), carried to its panel only when it sent them.
const EXTRA = ['waitsOn', 'baseline', 'stalled', 'goalDate', 'pick'];
const extraOf = l => Object.fromEntries(EXTRA.filter(k => l[k] !== undefined).map(k => [k, l[k]]));
const lineRef = (lines, n) => { const l = lines[n - 1]; return l ? { text: lineName(lines, n), proof: l.proof ?? null, ok: !!l.met } : null; };
export function lineCard(lines, n) {
  const l = lines[n - 1] ?? {}, ps = (l.parents ?? []).filter(p => p !== n);
  const kids = lines.map((x, i) => ((x.parents ?? []).includes(n) && i + 1 !== n ? i + 1 : null)).filter(Boolean);
  return { spec: l.spec ?? null, checkIns: l.checkIns === undefined ? [] : l.checkIns, edits: l.edits ?? [], waitsFor: l.waitsFor ?? 0, next: nextOf(lines, l),
    what: bareDetail(l.detail), metAt: l.metAt ?? null, reason: l.reason ?? null, ...extraOf(l),
    needs: ps.map(p => lineRef(lines, p)).filter(Boolean), unlocks: kids.map(k => lineRef(lines, k)) };
}

export function nestLines(rows, ns, lines) {
  const at = new Map(ns.map((n, i) => [n, i]).filter(([n]) => n != null));
  const up = i => { const p = lines[ns[i] - 1]?.parents?.[0]; return ns[i] != null && at.has(p) ? at.get(p) : null; };
  const parent = rows.map((_, i) => { const seen = new Set(); for (let x = up(i); x != null; x = up(x)) { if (x === i) return null; if (seen.has(x)) break; seen.add(x); } return up(i); }); // a line in a loop goes to the top
  if (parent.every(p => p == null)) return rows;
  const kids = rows.map(() => []), roots = [];
  parent.forEach((p, i) => (p == null ? roots : kids[p]).push(i));
  const out = [];
  const walk = (i, d, rails, more) => {
    const others = (lines[ns[i] - 1]?.parents ?? []).slice(1).filter(n => n !== ns[i]).map(n => lineName(lines, n));
    out.push({ ...rows[i], tree: { d, rails, more, down: kids[i].length > 0 }, ...(others.length ? { needs: others } : {}) });
    const next = d && more ? [...rails, d] : rails;
    kids[i].forEach((k, j) => walk(k, d + 1, next, j < kids[i].length - 1));
  };
  roots.forEach(i => walk(i, 0, [], false));
  return out;
}

export function cardModel(o, outById = {}, { place = {}, depth = 0, ctx = noCtx() } = {}) {
  const idx = indexOf(outById); let mineIdx = null; const me = () => (mineIdx ??= own(o)); // this outcome's own, for one not in the map
  const all = leaves(o, outById), head = o.head ?? {};
  const heads = headAsks(o, outById, ctx);
  const asks = all.filter(k => asks_(k, ctx)).length + heads.length;
  const stopped = all.some(k => k.stage === 'stopped');
  // The urgent fixes under this card (model/urgent.js, from ctx): how many, and the tickets they went ahead of. Absent when none runs.
  const ug = (ctx.urgent?.fixes ?? []).filter(f => all.some(k => k.id === f.id));
  const urgent = ug.length ? { n: ug.length, jumped: [...new Set(ug.flatMap(f => f.jumped))] } : null;
  // Running means the engine has a run going on it now: stage 'running' alone also covers a run that waits to start again.
  const isLive = id => idx.live.has(id) || me().live.has(id);
  const running = all.filter(k => k.stage === 'running' && isLive(k.id)).length;
  // Work with CI or GitHub (a merge or a check) keeps the card open like a run does.
  const ci = [...all, ...headsBelow(o, outById)].some(k => merges(k, ctx));
  const open = !(o.reached && !o.ongoing) && !o.finalWait;
  const unmet = (o.lines ?? []).filter(l => l.proof && l.proof !== 'met');
  // Waits for proof: a line's proof is not met yet, whatever its tickets do, or every ticket is done and a Done-when line is not met.
  // Its lines show without a click, like CI work.
  // An outcome behind an earlier one, with nothing running, waits its turn: its unmet proofs do not open it.
  const behind = !running && (!!o.held || (head.blockers ?? []).some(b => outById[b] && !outById[b].reached));
  const proof = !behind && open && (unmet.length > 0 || (all.length > 0 && all.every(k => k.stage === 'done') && (o.lines ?? []).some(l => !l.met)));
  // The review runs on the head once its tickets settle: its step names what it does now.
  const inReviewBelow = inReview(o, outById);
  // The badge says the review's live line itself, never a count "in review"; one below this outcome says its own line.
  const review = reviewsNow(o) ? head.now?.label ?? 'Checking the done-when lines' : inReviewBelow ? 'Checking the done-when lines' : null;
  // The reviews running now, this outcome's own and those below it: their hover shows each one's live step.
  const reviews = review ? below(o, outById).filter(reviewsNow).map(x => x.head).map(h => ({ id: h.id, title: cap(plain(h.title ?? h.id)), c: 'r', steps: [...new Set([h.now?.label].filter(Boolean))], act: plainAct(h.now?.act)?.replace(/^Bash: /, '') ?? null, since: (me().live.get(h.id) ?? idx.live.get(h.id))?.run?.started ?? h.updated ?? null })) : [];
  const mine = new Set([...all.map(k => k.id), ...below(o, outById).map(x => x.head?.id).filter(Boolean)]);
  const reads = [...ctx.reading].filter(([id]) => mine.has(id));
  const readings = reads.map(([id, r]) => ({ id, title: `Your answer to ${id}`, c: 'r', steps: READING_STEPS, since: r.at }));
  const lineNow = reviews.find(r => r.steps.length)?.steps[0] ?? review ?? (reads.length ? READING_LINE : null);
  // The line under an open card's title, the outcome review: running, its place in line, else its next time.
  // null (an engine that sends no nextReview, or none planned): no line.
  const finalNow = () => finalReview(head.explain, reviews.find(r => r.id === head.id)?.since, head.hereLine);
  const nextReview = () => {
    if (head.nextReview === undefined) return null;
    const run = finalNow(); if (run.state === 'running') return run;
    const here = finalReview(null, null, head.hereLine); if (here.state === 'line') return here;
    const at = head.nextReview?.at;
    return Number.isFinite(at) ? { state: 'set', at } : null;
  };
  const next = open ? nextReview() : null;
  // The new outcomes this outcome's tickets filed (the engine lists them on the ticket that filed them).
  const filers = [head, ...all, ...below(o, outById).map(x => x.head).filter(Boolean)];
  const filed = [...new Map(filers.flatMap(t => t.filed ?? []).map(f => [f.id, f])).values()].sort((a, b) => a.at - b.at);
  const last = filed.at(-1), until = last ? last.at + FILED_SHOW_MS : 0;
  const recent = until > (ctx.now ?? Date.now()) ? filed.filter(f => f.at > last.at - FILED_SHOW_MS) : [];
  const justFiled = recent.length ? { text: recent.length > 1 ? `Filed ${last.id} and ${recent.length - 1} more` : `Filed new outcome ${last.id}`, until } : null;
  const subs = live(o.kids).filter(k => outById[k.id] && outById[k.id] !== o);
  // A to-do cell's number is its place in the run order of the whole workstream (passed in as `place`), a waiting one too; a ticket the order does not hold has no number.
  // What a ticket waits on: a blocker that is not done, looked up across every outcome (a ticket may wait on another outcome's).
  const lookup = id => me().tickets.get(id) ?? idx.tickets.get(id);
  const openBlocker = k => waitIds(k).find(b => lookup(b)?.stage !== 'done');
  // Every open blocker of a to-do ticket, by number, title and stage (its cell's word). With none of its own, the hold of the outcome
  // it sits in, or of an outcome above that one: the engine starts no ticket under an outcome that waits (model/tickets.js), so that hold shows too.
  // The open pull request of a ticket, as GitHub reports it (ctx.ci): its hover, and the hover of a ticket that waits on it, name it.
  const prOf = id => { const pr = prFacts(ctx.ci?.[id]); return pr ? { pr } : {}; };
  const named = (b, via) => { const t = lookup(b); return { id: b, title: t ? cap(plain(t.title ?? b)) : null, stage: t ? cellOf(t, { ...ctx, live: { has: isLive } }) : null, ...(via ? { via } : {}), ...prOf(b), ...restOf(t) }; };
  // What a blocker itself waits on, followed to the last ticket of the chain: that ticket's title and its pull request.
  const restOf = t => {
    let at = t; const seen = new Set([t?.id]);
    for (let n = 0; at && !isLive(at.id) && n < 8; n++) { const next = lookup(openWaits(at, lookup, id => ({ id }))[0]?.id); if (!next || seen.has(next.id)) break; seen.add(next.id); at = next; }
    if (!at) return {};
    if (at === t) return isLive(t.id) ? { step: t.now?.label || stepName(t.now?.step) || null, from: began.get(t.id) ?? null } : {};
    return { last: { title: cap(plain(at.title ?? at.id)), ...prOf(at.id) } };
  };
  const waitsOf = k => openWaits(k, lookup, named);
  // When each running ticket's run began: the outcomes' live runs carry it.
  const began = { get: id => (idx.live.has(id) ? idx.live.get(id) : me().live.get(id))?.run?.started };
  const cell = k => {
    const c = cellOf(k, { ...ctx, live: { has: isLive } }), act = c === 'r' ? plainAct(k.now?.act) : null;
    const steps = [k.now?.label || stepName(k.now?.step)].filter(x => x && !(act && x === PLAIN_STEP));
    const waits = c === 'n' || (c === 'p' && k.blockedBy?.length) ? waitsOf(k) : [], open = waits[0]?.id ?? null;
    // A ticket marked in progress with no job: why no slot is free for it (ctx.slotWait, from the factory's and its card's stream's slots), else null.
    const wait = c === 'p' && !open ? ctx.slotWait?.(head.lane ?? k.lane ?? null) ?? null : null;
    return { id: k.id, holder: holderOf(k, c), wait, why: k.stage === 'held' && !open ? k.why ?? null : null, mach: k.stage === 'held' && !open ? machineWait(k.why, ctx.machines) : null, fy: c === 'd' ? null : forYou(k, ctx), asked: c === 'd' && !!forYou(k, ctx), title: cap(plain(k.title ?? k.id)), c, place: c === 'n' ? place[k.id] ?? null : null, now: steps[0] ?? null, steps, act,
      since: c === 'r' ? began.get(k.id) ?? k.updated ?? null : c === 'a' ? ctx.reading.get(k.id)?.at ?? null : c === 'q' || c === 'g' || c === 'x' || (c === 'p' && k.stage === 'held') ? k.updated ?? null : null, at: c === 'd' ? k.updated ?? null : null, after: open, waits, ...('gpx'.includes(c) && !open ? prOf(k.id) : {}) };
  };
  // A child row's one word, for a child whose tickets are all idle (to do or done) or that has none: its cells alone do not say where it
  // stands. null when a cell already says it (running, needs you, merging, failed), or a mark beside the title does (review, merge).
  const kidWord = (c, k) => {
    if (c.reached) return { word: 'Done' };
    if (k.cells.some(x => 'raqgx'.includes(x.c))) return { word: null };
    if (k.q) return { word: STAGE_WORD.waiting };
    if (k.cells.length && (k.rev || k.mg)) return { word: null };
    const h = c.head ?? {};
    if (isLive(h.id)) return { word: 'Running' };
    if (h.stage === 'stopped' && !isCancelled(h)) return { word: STAGE_WORD.stopped };
    const places = k.cells.map(x => !x.after && x.place).filter(Boolean); // a row whose tickets all wait says what it waits on
    if (places.length) return { word: `#${Math.min(...places)} in line` };
    const todo = k.cells.filter(x => x.c === 'n' || x.after);
    if (k.cells.length) { const waits = openBlocker(h) ?? (todo.length && todo.every(x => x.after) ? todo[0].after : null); return { word: waits ? `Waits on ${waits}` : 'Ready' }; }
    // A child with no tickets follows a Done-when line with none: when it waits (on an open blocker, or on its lines that wait on an
    // earlier line or on the owner) it is a muted row whose hover says why; else it reads Not filed.
    const b = openBlocker(h);
    const after = b ? `After ${named(b).title ?? b}` : (c.lines ?? []).map(l => whyOf(c.lines, l).after).find(Boolean);
    return after ? { word: null, after } : { word: 'Not filed' };
  };
  // What a line no ticket serves says, once. A paused, signed or held outcome adds nothing: its sign
  // or the pause already says it. A line that waits on other lines or on your pick is muted, and its hover says what it waits on.
  const quiet = ctx.paused || o.held || head.signed;
  const why = l => (quiet ? {} : whyOf(o.lines, l));
  // A line the review marked met is checked on its own, apart from its tickets' ticks; a ticket still open on it (one that joined after
  // the verdict) reopens it, so the check goes.
  const row = (l, cells, n) => { const proof = proofNow(l), card = lineCard(o.lines, n);
    if (proof && proof !== 'met' && !l.met) { let w = waitingFor(o.id, n);
      // Until the line's own answer is written, its open tickets are what it waits on.
      const left = w?.pending ? cells.filter(c => c.c !== 'd') : [];
      if (left.length) w = { pending: false, blocked: false, rows: left.map(c => ({ what: c.title, url: null, ticket: c.id, line: null, expected: null, exact: false, resolves: [] })) };
      if (w) card.waiting = { ...w, rows: w.rows.map(r => { const k = r.ticket && lookup(r.ticket); return k ? { ...r, cell: cell(k) } : r; }).filter(r => r.cell?.c !== 'd')
        .sort((a, b) => !!a.ticket - !!b.ticket || (b.expected ?? 0) - (a.expected ?? 0)) }; }
    return { n, text: cap(l.label ?? plain(l.text)), met: l.met, ok: !!l.met && cells.every(c => c.c === 'd'), proof, cells, card, ...(cells.length ? {} : why(l)) }; };
  // A ticket serves a line when the engine says so (ticket.line), else when the line names it.
  const byLine = new Map();
  for (const k of live(o.kids)) for (const n of [].concat(k.line ?? [])) if (Number.isInteger(n)) (byLine.get(n) ?? byLine.set(n, []).get(n)).push(k);
  // The ids can sit in the line's indented detail row, not only its title.
  const serving = (l, n, keep = () => true) => {
    const on = (byLine.get(n) ?? []).filter(keep);
    return on.length ? on : live(namedTickets(`${l.text} ${l.detail ?? ''}`, o, outById) ?? []).filter(keep);
  };
  let lines = null, kids = null, byN = null; // byN: every line's row by its number, when the card shows only some (the panel's hover reads it)
  if (subs.length && depth < 8) {
    kids = subs.map(k => {
      const c = outById[k.id], ls = leaves(c, outById);
      const row = { id: c.id, title: cap(bareTitle(c.title)), cells: ls.map(cell), run: ls.filter(x => x.stage === 'running' && isLive(x.id)).length, q: ls.filter(k => asks_(k, ctx)).length + headAsks(c, outById, ctx).length, mg: ls.filter(k => merges(k, ctx)).length + headsBelow(c, outById).filter(h => merges(h, ctx) && !ls.includes(h)).length,
        x: ls.some(x => x.stage === 'stopped'), done: c.reached, holds: c.kids.some(x => outById[x.id]),
        rev: reviewsNow(c) || inReview(c, outById) ? 'Reviewing' : null };
      return { ...row, ...kidWord(c, row) };
    });
    // Every line shows, with the child outcomes that serve it (by the child's `line`, as a ticket does) and the tickets right under it
    // that are not outcomes (by their `line`, else the line that names them). Loose tickets go in one row after the lines; a child that
    // serves no line adds no row, as the card already draws every child in its own block.
    const loose = live(o.kids).filter(k => !outById[k.id]), ids = new Set(loose.map(k => k.id)), used = new Set();
    const kidsOn = n => kids.filter(r => { const k = subs.find(s => s.id === r.id); return [].concat(k?.line ?? []).includes(n); });
    byN = o.lines.map((l, i) => {
      const ts = serving(l, i + 1, k => ids.has(k.id));
      ts.forEach(k => used.add(k.id));
      const ks = kidsOn(i + 1);
      return { ...row(l, ts.map(cell), i + 1), ...(ks.length ? { kidRows: ks.map(r => r.id) } : {}) };
    });
    lines = nestLines(byN, byN.map(l => l.n), o.lines);
    const rest = loose.filter(k => !used.has(k.id));
    if (rest.length) lines.push({ text: lines.length ? 'Not tied to a line' : 'Its own tickets', met: rest.every(k => k.stage === 'done'), cells: rest.map(cell), loose: !!lines.length });
  } else {
    const used = new Set();
    lines = o.lines.map((l, i) => {
      const ts = serving(l, i + 1);
      ts.forEach(k => used.add(k.id));
      return row(l, ts.map(cell), i + 1);
    });
    lines = nestLines(lines, lines.map((_, i) => i + 1), o.lines);
    const rest = live(o.kids).filter(k => !used.has(k.id));
    if (rest.length) lines.push({ text: o.lines.length ? 'Not tied to a line' : 'Tickets', met: false, cells: rest.map(cell), loose: true });
  }
  return { id: o.id, ...(urgent ? { urgent } : {}), title: cap(bareTitle(o.title)), done: o.reached && !o.ongoing, finalWait: !!o.finalWait && !o.ongoing, finalReview: o.finalWait && !o.ongoing ? finalNow() : null, doneAt: o.reached ? (o.updated || null) : null,
    fy: forYou(head.synthetic ? null : head, ctx), asks, askId: all.find(k => asks_(k, ctx))?.id ?? heads[0]?.id ?? null, stopped, running, ci, proof, nextReview: next, review: lineNow, lines, ...(byN ? { byN } : {}), kids, reviews: [...reviews, ...readings], held: !!o.held, signed: !!head.signed, holdsWork: !!head.holdsWork, filed: filed.length, justFiled };
}
