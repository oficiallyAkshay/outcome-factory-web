// Outcomes: an outcome is a parent ticket; its children are the work. Data in, data out: no DOM, no clock (the time comes in as `now`).
import { segOf, STAGE_WORD } from './cells.js';
import { unlink, natural } from './text.js';
import { isDoneHeading } from './rules.js';
import { briefText } from './words.js';

// An outcome is a parent ticket; its children are the work. An engine with no parents groups by the `outcome` field.
// An outcome is ongoing (never done, kept true) when its job is `ongoing` or its body says `Ongoing: yes`.

const ONGOING = /^\s*ongoing\s*:\s*yes\b/im;

export const isOngoing = t => t?.job === 'ongoing' || ONGOING.test(t?.body ?? '');

// The done-when lines in a body: a "Done when" (or "Kept true when") heading, then "- [x] line", "- [ ] line" or "- line".
// "(now 2.7%)" at its end is its value. Whether a line is watched is the engine's call (its line state `wait`), never the words.
// Tracker text arrives as Markdown. Shown as plain text: links keep their words, marks go, a final stop goes
// (the page adds its own punctuation).
// A title is plain-ed on every draw and is the same string each time, so the answers are kept (the map is cleared when it grows large).
const PLAIN = new Map();
export function plain(text = '') {
  const key = typeof text === 'string' ? text : null;
  if (key !== null && PLAIN.has(key)) return PLAIN.get(key);
  const out = plainOf(text);
  if (key !== null) { if (PLAIN.size > 20000) PLAIN.clear(); PLAIN.set(key, out); }
  return out;
}
function plainOf(text) {
  return unlink(String(text ?? '').replace(/!\[[^\]]*\]\([^)]*\)/g, ''))
    .replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/(^|\W)[*_](\S(?:.*?\S)?)[*_](?=\W|$)/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ').trim().replace(/[.。]+$/, '');
}

// A line record's words (the engine keeps them as the tracker wrote them), shown like the lines of the body.
const shown = v => (v == null ? null : plain(v));

export function doneWhen(body = '') {
  const lines = String(body ?? '').split('\n');
  const at = lines.findIndex(isDoneHeading);
  if (at < 0) return [];
  const out = [];
  for (const l of lines.slice(at + 1)) {
    if (/^\s*#/.test(l) || (out.length && !l.trim())) break;
    const m = l.match(/^\s*[-*]\s*(\[( |x|X)\]\s*)?(.+?)\s*$/);
    // An indented row under an item, not an item itself, is that line's detail: the title stays short, the detail says it in full.
    // A Proof or After row is the line's proof and order, read from the engine's record; it is no part of the words.
    if (!m) { if (out.length && /^\s+\S/.test(l) && !/^\s+(Proof|After):/.test(l)) { const d = plain(l.trim()); out.at(-1).detail = out.at(-1).detail ? `${out.at(-1).detail} ${d}` : d; } continue; }
    out.push({ ...words(m[3]), met: /x/i.test(m[2] ?? '') });
  }
  return out;
}

// One line's words: "(now 2.7%)" at its end is its value, and "**Label** · sentence" gives the card its label.
function words(raw = '') {
  let text = String(raw ?? ''), now = null;
  const v = text.match(/\s*\(now ([^)]+)\)\s*$/i);
  if (v) { now = unlink(v[1]); text = text.slice(0, v.index); }
  const label = unlink(text.match(/^\s*\*\*(.+?)\*\*\s*[·:—-]\s*\S/)?.[1] ?? '') || null;
  return { text: plain(text), ...(label ? { label } : {}), now };
}

// A line with the engine's record laid over its words: met, at wait (watched), its value, its date (ms), and for a wait
// its next look (ms) and the method the next look measures by. A record that is missing leaves the line open.
// A line judged not met with no ticket carries why it waits (`waits`): the other line numbers it waits on, or your pick.
const num = v => (Number.isFinite(v) ? v : null);
// A proof line's state is the engine's alone, one of PROOF_STATES: the typed proof's state (GET /api/tickets/:id typedProof), else the
// line's own mark (the list, which has no lock: the card model locks it on its open tickets). null for a line with no proof.
export const PROOF_STATES = ['locked', 'waiting', 'met', 'not met'];
// The state a line's mark draws: the engine's own, never one made from its open tickets.
export const proofNow = l => l.proof ?? null;
const proofOf = r => { if (!r?.proof) return null; const s = r.typedProof?.state ?? (r.state === 'met' ? 'met' : r.locked ? 'locked' : 'waiting'); return PROOF_STATES.includes(s) ? s : 'waiting'; };
// What a line's card reads, as the engine gives it (src/proof-typed.mjs typedView): the typed proof { target, window, trigger, source,
// readOn }, its newest check-ins oldest first ({ kind: value | skipped | unread, value?, reason?, made, counts }; null when the engine
// sends none: an engine older than API 0.10.1 lists no check-ins), the count of open build tickets its lock waits for, the engine's
// reason for its state, when it is checked next (ms), the scheduler's next check (`next`: { kind: running | due | clock | daily | event,
// at, event?, line? }, null for a met or locked proof; undefined from an older engine), and its edits ({ by, at, changes }, oldest
// first). `typed`: the engine sent the lock. `metAt`: when a review marked the line met (ms).
const proofData = r => (r?.proof ? { spec: r.typedProof?.proof ?? r.proof, checkIns: Array.isArray(r.typedProof?.checkIns) ? r.typedProof.checkIns : null, edits: Array.isArray(r.typedProof?.edits) ? r.typedProof.edits : [],
  waitsFor: r.typedProof?.lock?.waitsFor ?? r.waitsFor ?? 0, typed: !!r.typedProof || typeof r.locked === 'boolean', reason: r.typedProof?.reason ?? null, nextCheck: num(r.nextCheck),
  ...(r.typedProof && 'next' in r.typedProof ? { nextKind: r.typedProof.next } : {}), metAt: r.state === 'met' ? num(r.at) : null } : {});
// Why nothing of a line runs, in the engine's `reason` (src/filing-check.mjs).
export const REASON_WORDS = { 'not-filed': 'Not fully filed', 'stream-off': 'Work stream is off: nothing starts until it is on' };
// The lines the engine holds until they are refiled: the ticket read names each (`held`), the list only in `explain`.
const heldNumbers = t => new Set((/^needs refiling: lines? ([\d, ]+)/.exec(String(t?.explain?.text ?? t?.explain ?? ''))?.[1] ?? '').split(',').map(Number));
function fromRecord(l, r = {}) {
  const wait = r?.state === 'wait';
  return { ...l, ...(r?.key ? { key: r.key } : {}), met: r?.state === 'met', watch: wait, state: r?.state ?? null, proof: proofOf(r), ...proofData(r), ...extraOf(r), waits: r?.waits ?? null, reasonSay: REASON_WORDS[r?.reason?.code] ?? null, now: briefText(shown(r?.value)) ?? l.now, detail: shown(r?.detail) ?? l.detail ?? null,
    date: num(r?.due), ...(wait ? { next: num(r?.next), method: shown(r?.method) } : {}) };
}
// The fields a newer engine adds to a line, each passed through as sent and only when sent (an older engine sends none): why the
// proof waits, the value it started from, a value that has not moved, a date its words hold (typedProof), and the owner's answer
// that settled the line (`pick`, on the line itself).
const PROOF_EXTRA = ['waitsOn', 'baseline', 'stalled', 'goalDate'];
const extraOf = r => ({ ...Object.fromEntries(PROOF_EXTRA.filter(k => r?.typedProof?.[k] !== undefined).map(k => [k, r.typedProof[k]])), ...(r?.pick ? { pick: r.pick } : {}) });
// The lines a line depends on, by number: the engine's `parents` (a ticket read), else the keys its After row names (`after`, the list),
// as the engine's lineTree reads them. A refused row (`after: { reason }`) has none. Only a line with parents carries the field.
function withParents(lines, recs) {
  const num = new Map(recs.filter(r => r.key).map(r => [r.key, r.line]));
  return lines.map((l, i) => {
    const r = recs[i] ?? {};
    const ps = (Array.isArray(r.parents) ? r.parents : Array.isArray(r.after) ? r.after.map(k => num.get(k)) : []).filter(n => Number.isInteger(n) && n !== i + 1);
    return ps.length ? { ...l, parents: ps } : l;
  });
}

// The outcome whose card holds o: an outcome whose head has a parent outcome is folded into its top ancestor, so it has no card of
// its own (the graph and Home both count cards by this). outs: outcomes() rows. Returns o => its top outcome.
export function topOf(outs) {
  const oid = new Map(outs.map(o => [o.id, o]));
  return o => { const seen = new Set(); while (o.head?.parent && oid.has(o.head.parent) && !seen.has(o.id)) { seen.add(o.id); o = oid.get(o.head.parent); } return o; };
}

export function outcomes(tickets = [], { now = 0, avgMs = null, slots = 1, runs = [], cancelled = new Set() } = {}) {
  // A ticket with an engine run in progress right now; stage 'running' alone can come from the tracker.
  const liveRun = new Map(runs.filter(r => r.state === 'running').map(r => [r.ticket, r]));
  const byId = new Map(tickets.map(t => [t.id, t]));
  const kids = {};
  for (const t of tickets) if (t.parent) (kids[t.parent] ??= []).push(t);
  // A parent the engine does not hold (another team, or not pulled yet) still heads its children, so they are not lost.
  const stub = (id, ks) => ({ id, title: id, outcome: id, stage: ks.every(k => k.stage === 'done') ? 'done' : 'ready', updated: Math.max(...ks.map(k => k.updated ?? 0)), body: '', synthetic: true });
  // A cancelled outcome is not work: it is no outcome at all, never a stub that reads as Reached once its tickets are done.
  let groups = Object.keys(kids).filter(id => !cancelled.has(id)).map(id => ({ head: byId.get(id) ?? stub(id, kids[id]), kids: kids[id] }));
  // Top-level tickets that declare done-when lines are outcomes too, even before they have children.
  for (const t of tickets) if (!t.parent && !kids[t.id] && doneWhen(t.body).length) groups.push({ head: t, kids: [] });
  if (!groups.length) {
    const by = {};
    for (const t of tickets) if (t.outcome) (by[t.outcome] ??= []).push(t);
    groups = Object.entries(by).map(([o, ks]) => ({ head: { id: o, title: o, outcome: o, stage: ks.every(k => k.stage === 'done') ? 'done' : 'running', updated: Math.max(...ks.map(k => k.updated ?? 0)), body: '', synthetic: true }, kids: ks }));
  }
  return groups.map(({ head, kids: ks }) => {
    const sorted = planOrder(ks);
    const d = ks.filter(k => k.stage === 'done').length, n = ks.length;
    const asks = ks.filter(k => k.stage === 'waiting').concat(head.stage === 'waiting' && !head.synthetic ? [head] : []);
    const running = ks.filter(k => k.stage === 'running');
    const live = ks.concat(head.synthetic ? [] : [head]).filter(k => liveRun.has(k.id)).map(k => ({ t: k, run: liveRun.get(k.id) }));
    const open = ks.filter(k => k.stage !== 'done');
    const held = open.length > 0 && !running.length && open.every(k => (k.blockers ?? []).some(b => { const x = byId.get(b); return x && x.stage !== 'done' && x.parent !== head.id; }));
    // An engine that keeps Done-when line records sends them on the head: the words, met and the value come from those (the
    // engine has already taken the line's key off), never from the tracker's text. With no records (an older engine, the demo,
    // an outcome not yet read) the text is all there is.
    const recs = Array.isArray(head.lines) ? head.lines : null;
    const lines = recs?.length ? withParents(recs.map(r => fromRecord({ ...words(r.text), met: false, ...(r.held || heldNumbers(head).has(r.line) ? { held: true } : {}) }, r)), recs) : doneWhen(head.body).map(l => (recs ? fromRecord(l) : l));
    const ongoing = isOngoing(head);
    // Every ticket done and every line met is not yet closed: the engine closes an outcome (head stage done) only after its final
    // review. `reached` means closed; `finalWait` means all met and the review still to come. A head that is no real ticket
    // (synthetic) or comes from an engine that keeps no line records cannot close by a review, so for those all met is reached.
    const allMet = n > 0 && d === n && lines.every(l => l.met);
    const finalWait = !ongoing && head.stage !== 'done' && allMet && !head.synthetic && !!recs;
    const reached = !ongoing && (head.stage === 'done' || (allMet && !finalWait));
    // A time left is shown only while the engine has a run going; otherwise there is no honest clock to read.
    const left = live.length && open.length && avgMs ? Math.ceil((open.length * avgMs) / Math.max(1, slots)) : null;
    const updated = Math.max(head.updated ?? 0, ...ks.map(k => k.updated ?? 0));
    return { id: head.id, title: bareTitle(head.title || head.id), head, kids: sorted, d, n, seg: segOf(sorted), asks, running, live, held, lines, sample: head.source === 'sample',
      met: lines.filter(l => l.met).length, ongoing, reached, finalWait, left, updated, status: status({ asks, running, live, held, reached, finalWait, ongoing, open, n, byId, now, updated }) };
  }).sort((a, b) => Number(a.reached) - Number(b.reached) || Number(a.ongoing) - Number(b.ongoing) || b.asks.length - a.asks.length || b.live.length - a.live.length || b.running.length - a.running.length || b.updated - a.updated);
}

// One line under an outcome's name in the rail. The question count and the done of total are drawn apart, so they are not repeated here.
// A ticket named on a card: its id, then its title.
const tref = t => t.title && t.title !== t.id ? `${t.id} ${t.title}` : t.id;

export const FINAL_WAIT = 'All lines met, waiting for final review';
// When the final review of an outcome with every line met runs: { at, state } for a time the engine knows (its start while it runs, or
// the next look of a watched outcome), { why } for what holds it, else { state: 'next' }. A review with no time set starts at once
// when nothing holds it, so no time is made up for it. explain: the engine's own reason on the head's row.
// here: the engine's `hereLine` on the head's row ({ job, place }); a review waiting for a slot reads "#n in line" after running and set, before held.
export function finalReview(explain, started = null, here = null) {
  if (Number.isFinite(started)) return { state: 'running', at: started };
  const text = String((typeof explain === 'object' ? explain?.text : explain) ?? '').trim();
  const look = /^Watching until (\d{4}-\d\d-\d\d) (\d\d:\d\d) UTC$/.exec(text);
  if (look) return { state: 'set', at: Date.parse(`${look[1]}T${look[2]}:00Z`) };
  if (/^running now/i.test(text)) return { state: 'running' };
  if (here?.job === 'review' && Number.isInteger(here.place) && here.place > 0) return { state: 'line', place: here.place };
  const why = text.replace(/^held: /, '');
  return why && !/^(ready|starts )/i.test(why) ? { state: 'held', why } : { state: 'next' };
}
function status({ asks = [], running, live = [], held, reached, finalWait = false, ongoing, open, n = 0, byId, now, updated }) {
  if (reached) return 'Reached'; // the card says when, from the outcome's own updated time
  if (ongoing) return running.length ? 'Checking now' : 'Holding';
  if (live.length) return `Running ${tref(live[0].t)}`;
  if (finalWait) return FINAL_WAIT;
  if (held) { const b = open.flatMap(k => k.blockers ?? []).map(id => byId.get(id)).find(t => t && t.stage !== 'done'); return b ? `${STAGE_WORD.held}: ${tref(b)}` : STAGE_WORD.held; }
  if (asks.length) return ''; // the card names its questions
  if (running.length) return `${tref(running[0])} marked in progress, no run`; // marked in the tracker, no engine run
  if (!n) return 'No tickets yet';
  return open.length === n ? 'Not started' : ''; // the card shows done of total, so no "to go" here
}

// Plan order: a ticket comes after what it waits on; then rank, then id.
export function planOrder(ks) {
  const col = columnsOf(ks);
  return ks.slice().sort((a, b) => col.get(a.id) - col.get(b.id) || (b.rank ?? 0) - (a.rank ?? 0) || natural(a.id, b.id));
}

// Each ticket's column in the plan map: one more than the deepest sibling it waits on. Cycles stop at their first repeat.
// Worked out in maps: a read of 6,400 tickets builds the order for every outcome, and an object of each outcome's ids was most of what it allocated.
function columnsOf(ks) {
  const by = new Map(ks.map(k => [k.id, k])), memo = new Map(), seen = new Set();
  const depth = id => {
    const m = memo.get(id);
    if (m != null) return m;
    if (seen.has(id)) return 0;
    seen.add(id);
    let deepest = -1;
    for (const b of by.get(id)?.blockers ?? []) if (by.has(b)) deepest = Math.max(deepest, depth(b));
    const d = deepest + 1;
    memo.set(id, d);
    return d;
  };
  const out = new Map();
  for (const k of ks) { seen.clear(); out.set(k.id, depth(k.id)); }
  return out;
}
export const planColumns = ks => Object.fromEntries(columnsOf(ks));

// A title without its kind prefix ("Parent: ", "Epic: ", "Outcome: ").
export const bareTitle = t => plain(t ?? '').replace(/^(parent|epic|outcome):\s*/i, '');

// A done-when line without the child ids it ends with: "Gamma (G-23)" reads "Gamma". The id still matches.
export const lineShown = t => String(t ?? '').replace(/\s*\(\s*\[?[A-Z][A-Z0-9]{1,9}-\d+\]?(\([^)]*\))?(\s*,\s*\[?[A-Z][A-Z0-9]{1,9}-\d+\]?(\([^)]*\))?)*\s*\)\s*$/, '') || String(t ?? '');

// The tickets of a done-when line that names child ids. A named child that is itself an outcome stands for its own
// tickets (the grandchildren), so "Alpha (A-21)" counts Alpha's tickets. Null when the line names no child.
const lineIds = line => String(line ?? '').match(/\b[A-Z][A-Z0-9]{1,9}-\d+\b/g) ?? [];

export function namedTickets(line, o, outById = {}) {
  const ids = new Set(lineIds(line)), named = o.kids.filter(k => ids.has(k.id));
  return named.length ? named.flatMap(k => outById[k.id]?.kids?.length ? outById[k.id].kids : [k]) : null;
}

// The one child outcome a line stands for, when it names exactly one: its label links there.
export function lineOutcome(line, o, outById = {}) {
  const ids = new Set(lineIds(line)), named = o.kids.filter(k => ids.has(k.id) && outById[k.id]);
  return named.length === 1 ? named[0].id : null;
}
