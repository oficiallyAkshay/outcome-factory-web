// Tickets: their stages, why one does not start, the run order, Find, the read merges, the page bar figures, a new outcome as
// engine events. Pure.
import { openQuestion } from './questions.js';
import { forYou } from './cells.js';
import { isOpen, waitIds } from './rules.js';
import { rowOf, slotSum } from './lanes.js';
import { stageWord, DAY } from './words.js';


// The engine says `stopped` both for a run that failed and for a ticket cancelled on the tracker. A cancelled ticket is
// not work: it gets its own stage, `cancelled`, and leaves every list, graph and count. `stopped` then means failed.
export const isCancelled = t => t?.stage === 'stopped' && t.intent === 'cancelled';
export const asCancelled = t => (isCancelled(t) ? { ...t, stage: 'cancelled' } : t);

// Which lane a ticket goes to: a lane that names its job or outcome wins over a catch-all; then rank (router.mjs laneFor).
export function laneFor(lanes, t) {
  const specific = l => (l.jobs?.length ? 2 : 0) + (l.outcomes?.length ? 1 : 0);
  return [...lanes].sort((a, b) => specific(b) - specific(a) || b.rank - a.rank)
    .find(l => (!l.outcomes?.length || l.outcomes.includes(t.outcome)) && (!l.jobs?.length || l.jobs.includes(t.job))) ?? null;
}

// Why a ticket does not start, in one line. `ctx`: { byId, lanes, next, slots, paused }. Null when it is running or done.
export function whyNot(t, entries, ctx) {
  const { byId = {}, lanes = [], next = [], slots = null, paused = false } = ctx;
  if (t.stage === 'running' || t.stage === 'done') return null;
  if (t.stage === 'cancelled') return { tone: 'neutral', text: 'Cancelled on the tracker. It is not work, so it shows nowhere else.' };
  if (t.stage === 'stopped') return { tone: 'bad', text: 'Its run failed. It starts again only when an event or a person moves it back to ready.' };
  const q = openQuestion(entries);
  if (q) return { tone: 'ask', text: `It waits for your answer to question ${q.round}.` };
  if (!t.job) return { tone: 'warn', text: 'No job is set, so no run can start.' };
  const open = waitIds(t).filter(b => byId[b]?.stage !== 'done');
  if (open.length) return { tone: 'warn', text: `It waits on ${open.map(b => `${b}${byId[b] ? ` (${stageWord(byId[b].stage)})` : ' (unknown)'}`).join(', ')}.` };
  const n = next.find(x => x.ticket === t.id);
  if (n) return { tone: 'ok', text: paused ? `Starts next in ${n.lane} when Outcome Factory is no longer paused.` : `Starts next in ${n.lane}.` };
  const lane = laneFor(lanes, t);
  if (!lane) return { tone: 'bad', text: `No workstream takes job ${t.job}${t.outcome ? ` for outcome ${t.outcome}` : ''}.` };
  if (lane.running >= lane.max) return { tone: 'neutral', text: `Lane ${lane.id} is full (${lane.running} of ${lane.max}).` };
  if (slots && slots.used >= slotSum(slots)) return { tone: 'neutral', text: `All ${slotSum(slots)} slots are in use.` };
  const ahead = next.filter(x => x.lane === lane.id).length;
  return { tone: 'neutral', text: ahead ? `${ahead} higher-ranked ${ahead === 1 ? 'ticket goes' : 'tickets go'} first in ${lane.id}.` : 'Ready. It starts at the next check.' };
}

// Page bar figures, from one source each: lanes for slots, tickets for what was done this week.
export function summary(tickets = [], lanes = [], stats = null, now = Date.now()) {
  tickets = tickets ?? []; lanes = lanes ?? [];
  const used = stats?.slots?.used ?? lanes.reduce((a, l) => a + (l?.running ?? 0), 0);
  const total = slotSum(stats?.slots) ?? (lanes.reduce((a, l) => a + (l?.max ?? 0), 0) || null);
  const week = tickets.filter(t => t?.stage === 'done' && now - (t.updated ?? 0) < 7 * DAY).length;
  const h = stats?.heat; // the engine's heat cap: the app shows it and never works out heat itself
  if (h?.reason === 'hot' && h.total < h.settings) return { used, total: h.total + (total ?? 0) - (stats?.slots?.total ?? 0), week, settings: h.settings, why: 'hot' };
  return { used, total, week };
}

// The bar's slot figure, and the note that names heat as why the total is under the Settings total ('' with no cap).
export const heatNote = s => (s?.why === 'hot' ? `${s.total} of ${s.settings} slots: Mac is hot` : '');
export const slotsText = s => `Slots ${s.used} of ${s.total}${s.why === 'hot' ? ': Mac is hot' : ''}`;

// One read path: a fresh read of some tickets is merged into the one list every view derives from (card, tip, rail, outcome page),
// so no view can hold an older copy than another. A ticket the read did not return stays as it was.
export function mergeFresh(tickets = [], details = {}) {
  return tickets.map(t => {
    const d = details[t.id]; if (!d || d.error) return t;
    const { entries, ...rest } = d, { blockedBy, ...was } = t; // the engine leaves blockedBy out once nothing holds the ticket
    return { ...was, ...rest };
  });
}

// The list route of an engine older than API 0.10.1 sends a line without its typed proof (state, lock, check-ins, edits: GET
// /api/tickets/:id typedProof). A full read keeps what the ticket's own read gave for each such line whose proof is still the same
// one, so a card does not lose its check-ins, or a saved edit its count, on every poll; the list's own fields win. A line the list sends
// with its typed proof keeps the list's fields, but the list cuts its check-ins to the newest few: for the same proof, the ticket's
// own read, and the rows shown before this one (`shown`), give the older ones (joinChecks), so a card counts the same before and after
// a poll. An empty list stays empty.
const sameProof = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
// The older check-ins of an earlier read, then the list's. The two join only where they overlap (the earlier read holds the list's
// oldest one): with a hole between them the count would be wrong, so the list stays alone and the card says it is cut. (The list wins from its oldest on; check-ins that share that time are
// kept up to the number the read had.) Over a window an older one no longer counts once the count restarted after it (mark.from).
function joinChecks(line, read) {
  const list = line.typedProof.checkIns, kept = read.typedProof.checkIns;
  if (!list?.length || !Array.isArray(kept) || !kept.some(c => c.made === list[0].made)) return line;
  const first = list[0].made, from = line.typedProof.proof?.window ? line.mark?.from : null;
  const tie = kept.filter(c => c.made === first), more = Math.max(0, tie.length - list.filter(c => c.made === first).length);
  const older = [...kept.filter(c => c.made < first), ...tie.slice(0, more)].map(c => (typeof from === 'number' && c.made <= from ? { ...c, counts: false } : c));
  return older.length ? { ...line, typedProof: { ...line.typedProof, checkIns: [...older, ...list] } } : line;
}
export function withLineReads(tickets = [], details = {}, shown = []) {
  const was = new Map((shown ?? []).map(t => [t.id, t]));
  return tickets.map(t => {
    const reads = [was.get(t.id), details[t.id]].map(d => (d && !d.error && Array.isArray(d.lines) ? new Map(d.lines.map(l => [l.line, l])) : null));
    if (!Array.isArray(t.lines) || !reads.some(Boolean)) return t;
    return { ...t, lines: t.lines.map(l => {
      const same = m => { const x = m?.get(l.line); return x?.typedProof && sameProof(x.typedProof.proof, l.typedProof ? l.typedProof.proof : l.proof) ? x : null; };
      if (!l.typedProof) { const x = same(reads[1]); return x ? { ...x, ...l, typedProof: x.typedProof } : l; }
      // The list never sends a line's reason (why nothing of it runs): it comes from the ticket's own read, for the same proof, so a card
      // shows it whether the read came before or after the list.
      return reads.map(same).reduce((line, x) => (x ? { ...joinChecks(line, x), ...(line.reason === undefined && x.reason !== undefined ? { reason: x.reason } : {}) } : line), l);
    }) };
  });
}

// The ids to read when one ticket is acted on: itself and every parent above it.
export function withParents(ids, tickets = []) {
  const by = new Map(tickets.map(t => [t.id, t])), out = new Set();
  for (const id of ids.filter(Boolean)) { out.add(id); let t = by.get(id); for (let i = 0; t?.parent && i < 8; i++) { out.add(t.parent); t = by.get(t.parent); } }
  return [...out];
}

// The place in line of every to-do cell: 1, 2, 3 ... with no gap in each workstream, over its whole work tree, in the order the
// engine takes work (router.mjs): what it can start now, then what that frees, and so on; each of those by Urgent, then the outcome's order, then
// rank, then id. What starts only after the owner acts (held, paused, no job, unplaced work, a question, a failed run) comes after all of that.
// /api/next, when it lists any, heads the line. A ticket that shows no number takes none: an outcome (a row, not a cell), a For you cell (it
// carries a dot), a ticket the engine says is blocked, a ticket outside every outcome.
export function runOrder(tickets = [], next = [], lanes = null) {
  const by = new Map(tickets.map(t => [t.id, t])), kids = new Map();
  for (const t of tickets) if (t.parent) (kids.get(t.parent) ?? kids.set(t.parent, []).get(t.parent)).push(t);
  const up = new Map(tickets.map(t => {
    const out = [], seen = new Set([t.id]);
    for (let p = t.parent; by.has(p) && !seen.has(p); p = by.get(p).parent) { seen.add(p); out.push(by.get(p)); }
    return [t.id, out];
  }));
  const top = t => up.get(t.id).at(-1) ?? t;
  // A parent the page does not hold (cancelled, or not pulled): the graph gives such a stub no lane, so it sits in the catch-all.
  const broken = t => { const h = top(t); return !!h.parent && !by.has(h.parent); };
  const stream = t => { const lane = broken(t) ? null : top(t).lane ?? t.lane ?? null; return lanes ? rowOf(lanes, { lane }) : lane ?? t.lane ?? ''; };

  // The engine sends an order for a top outcome only. A child outcome has none: the engine files each new outcome last, so it goes
  // after the top outcomes of its lane that are older than it (a smaller ticket number).
  const num = id => Number(String(id).match(/\d+$/)?.[0] ?? 0);
  const heads = tickets.filter(t => Number.isFinite(t.order)), turns = new Map();
  const turnOf = t => {
    const key = t.outcome ?? t.parent ?? t.id;
    if (!turns.has(key)) {
      const own = by.get(key)?.order;
      turns.set(key, Number.isFinite(own) ? [own, 0] : !heads.length ? [0, 0] : [heads.reduce((m, h) => (h.lane === t.lane && num(h.id) < num(key) ? Math.max(m, h.order) : m), -1) + 0.5, num(key)]);
    }
    return turns.get(key);
  };
  // An open Urgent ticket's blockers and parents go as Urgent too.
  const urgent = new Set();
  const lift = t => { if (!t || urgent.has(t.id) || t.stage === 'done' || t.stage === 'stopped') return; urgent.add(t.id); for (const b of t.blockers ?? []) lift(by.get(b)); lift(by.get(t.parent)); };
  for (const t of tickets) if (t.priority === 1) lift(t);
  const first = new Map((next ?? []).map((x, i) => [x.id ?? x.ticket, i]));
  const turn = (a, b) => (first.get(a.id) ?? Infinity) - (first.get(b.id) ?? Infinity) || urgent.has(b.id) - urgent.has(a.id)
    || turnOf(a)[0] - turnOf(b)[0] || turnOf(a)[1] - turnOf(b)[1] || (b.rank ?? 0) - (a.rank ?? 0) || String(a.id).localeCompare(String(b.id));

  // A running ticket and one that waits on a check finish by themselves.
  const done = new Set(tickets.filter(t => ['done', 'running', 'held'].includes(t.stage)).map(t => t.id));
  const needsOwner = t => !['ready', 'new'].includes(t.stage) || !isOpen(t) || !t.job || t.kind === 'gate'
    || [t, ...up.get(t.id)].some(a => a.signed || /^\s*(parent:\s*)?unplaced work\b/i.test(a.title ?? ''));
  // The engine's waits: its own blockers, the blockers of every outcome above it, and its own open child tickets.
  const free = t => {
    if (waitIds(t).some(b => !done.has(b))) return false;
    const path = new Set([t.id]);
    for (const a of up.get(t.id)) { path.add(a.id); if ((a.blockers ?? []).some(b => !path.has(b) && by.get(b)?.parent !== a.id && !done.has(b))) return false; }
    return !(kids.get(t.id) ?? []).some(k => k.kind !== 'gate' && k.stage !== 'stopped' && !done.has(k.id));
  };
  const line = [];
  let left = tickets.filter(t => !done.has(t.id)).sort(turn), acted = false;
  while (left.length) {
    let wave = left.filter(t => (acted || !needsOwner(t)) && free(t));
    if (!wave.length && !acted) { // nothing more starts by itself: from here on, as if the owner had acted
      acted = true;
      for (const t of tickets) { if (t.stage === 'waiting' || t.stage === 'stopped') done.add(t.id); for (const b of waitIds(t)) if (!by.has(b)) done.add(b); }
      left = left.filter(t => !done.has(t.id));
      continue;
    }
    if (!wave.length) wave = [left[0]]; // a loop of waits
    const taken = new Set(wave.map(t => t.id));
    for (const t of wave) { line.push(t); done.add(t.id); }
    left = left.filter(t => !taken.has(t.id));
  }
  // Tickets under a finished or missing outcome may show nowhere, so they take the last numbers and leave no gap before them.
  const hidden = t => broken(t) || up.get(t.id).some(a => a.stage === 'done');
  const out = {}, count = new Map();
  for (const t of [...line.filter(t => !hidden(t)), ...line.filter(hidden)]) {
    if (!['ready', 'new'].includes(t.stage) || !t.parent || kids.has(t.id) || forYou(t) || t.blockedBy?.length) continue; // a blocked ticket is in no line
    const s = stream(t);
    count.set(s, (count.get(s) ?? 0) + 1);
    out[t.id] = count.get(s);
  }
  return out;
}

// Find: every ticket and outcome at every depth, by id with or without its prefix ("34", "OSS-34") and by title words (all of them, any order).
// The Find box shows this many results; the arrow keys move through them.
export const FIND_ROWS = 6;
// A row says the whole title, its state as a cell, then its id, the outcome it sits in, its work stream and its priority.
// The engine's priority is Linear's: 1 Urgent to 4 Low, 0 none.
const PRIORITY_WORD = { 1: 'Urgent', 2: 'High', 3: 'Medium', 4: 'Low' };
// The likely one first: an id match, then open before finished, then the open work stream's (ws, by its top outcome's lane) before others', then newest.
export function findTickets(tickets = [], q = '', limit = 8, { ws = null, lanes = null } = {}) {
  const words = String(q).trim().toLowerCase().split(/\s+/).filter(Boolean); if (!words.length) return [];
  const by = new Map(tickets.map(t => [t.id, t]));
  const top = t => { for (let i = 0; by.has(t.parent) && i < 20; i++) t = by.get(t.parent); return t; };
  const lane = t => { const l = top(t).lane ?? t.lane ?? null; return lanes ? rowOf(lanes, { lane: l }) : l; };
  const num = t => Number(String(t.id).match(/\d+$/)?.[0] ?? 0);
  const rank = t => { const id = String(t.id).toLowerCase(), n = id.replace(/^[a-z]+-/, ''); return words.length === 1 && (id === words[0] || n === words[0]) ? 0 : id.startsWith(words[0]) || n.startsWith(words[0]) ? 1 : 2; };
  const shut = t => t.stage === 'done' || t.stage === 'cancelled' || t.intent === 'cancelled';
  const away = t => (ws ? lane(t) !== ws : false);
  return tickets.filter(t => { const hay = `${t.id} ${t.title ?? ''}`.toLowerCase(); return words.every(w => hay.includes(w)); })
    .sort((a, b) => rank(a) - rank(b) || shut(a) - shut(b) || away(a) - away(b) || num(b) - num(a) || String(a.id).localeCompare(String(b.id)))
    .slice(0, limit).map(t => ({ key: t.id, title: t.title ?? t.id, stage: t.stage, intent: t.intent ?? null, out: by.get(t.parent)?.title ?? null, ws: lane(t), priority: PRIORITY_WORD[t.priority] ?? null }));
}

// The ids from the top of the tree down to a ticket: [top, ..., parent, id].
export function pathTo(tickets = [], id) {
  const by = new Map(tickets.map(t => [t.id, t])), path = [];
  for (let k = id, i = 0; k && by.has(k) && i < 20; k = by.get(k).parent, i++) path.unshift(k);
  return path;
}

// The sheet as one plan of the ticket door (POST /api/filing): the outcome with its Done-when lines, and each plan step as a ticket
// on its line, each waiting on the step before it unless it names its own "after" steps. The door checks the plan before any write
// and files it in the tracker; nothing here makes up an id. A step's line is the number of its row in the sheet (line 1 when it names
// none); an empty row is left out, and the numbers follow the rows that are kept. The ticket's Done-when list is its line's title.
export const PLAN_HEAD = 'Parent: ';
const stepKey = n => `step-${n}`;
export function filingPlan(f) {
  const rows = (f.lines ?? []).map(l => String(l ?? '').trim()), kept = rows.flatMap((l, i) => (l ? [i + 1] : []));
  const lines = kept.map(n => rows[n - 1]), title = String(f.title ?? '').trim();
  const goal = [title, f.ongoing ? 'Ongoing: yes' : null, f.limits?.length ? `Limits\n${f.limits.map(l => `- ${l}`).join('\n')}` : null].filter(Boolean).join('\n\n');
  const steps = (f.plan ?? []).filter(p => p.text?.trim());
  const tickets = steps.map((p, i) => {
    const line = kept.indexOf(Number.isInteger(p.line) ? p.line : 1) + 1 || null;
    return { key: stepKey(i + 1), title: p.text.trim(), body: p.text.trim(), done: line ? [lines[line - 1].split('\n')[0]] : [], repo: String(f.repo ?? '').trim(), line,
      blockers: (p.after ?? (i ? [i] : [])).filter(n => n >= 1 && n <= steps.length && n !== i + 1).map(stepKey) };
  });
  return { ...(f.key ? { key: f.key } : {}), outcome: { title: /^\s*parent:/i.test(title) ? title : `${PLAN_HEAD}${title}`, goal, lines }, tickets };
}
// Where a fault of the door sits in the sheet: the outcome (and its line, when it names one) or a plan step by its row number.
export function faultRows(faults = []) {
  return faults.map(f => {
    const step = /^plan:step-(\d+)$/.exec(String(f.ticket ?? ''))?.[1];
    return { at: step ? `Ticket ${step}` : f.line ? `Line ${f.line}` : 'The outcome', text: String(f.text ?? f.rule ?? '') };
  });
}
