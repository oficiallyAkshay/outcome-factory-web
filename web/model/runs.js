// The outcome Activity tab's data functions: pure, no clock (now comes in as an option), no markup. The view is web/views/runs.js.
import { DAY, dur, dayLabel } from './words.js';


// ---- Run states ---------------------------------------------------------------------------------------

// state -> [word, tone class, group]. waiting and paused are a pause for a check or a question, not a failure.
const STATE = {
  running: ['Running', 'run', 'running'], done: ['Finished', 'done', 'finished'], failed: ['Failed', 'fail', 'failed'],
  interrupted: ['Interrupted', 'fail', 'failed'], waiting: ['Paused', 'pause', 'paused'], paused: ['Paused', 'pause', 'paused'],
  cancelled: ['Canceled', 'off', 'other'], canceled: ['Canceled', 'off', 'other'],
};
export const stateOf = r => r.end_reason === 'withdrawn' ? ['Stopped', 'off', 'stopped'] : STATE[r.state] ?? [r.state ? String(r.state)[0].toUpperCase() + String(r.state).slice(1) : 'Unknown', 'off', 'other'];

// A run state, or a run's end, in one word (a withdrawn run is Stopped). The one place run-state words live.
export const runWord = s => stateOf({ state: s })[0];
export const runEndWord = r => stateOf(r ?? {})[0];

// Why the engine withdrew a run (end_reason 'withdrawn'): it took the slot back, so the run is stopped, not failed. The
// ticket's `stopped:<run>` entry names the reason; a wait the agent asked for leaves a `waits:<run>:` note. With neither,
// the run made room for other work: a hot Mac or a change of order, which the run record does not tell apart.
const WHY = { hot: () => 'the Mac was hot', order: () => 'the order changed', pause: () => 'the board was paused',
  sign: on => (on.length ? `a stop sign on ${on.join(', ')}` : 'a stop sign'), blocker: on => `it waits for ${on.join(', ') || 'another ticket'}`,
  outcome: on => `it waits for ${on.join(', ') || 'another outcome'}` };
export function stopWhy(r, entries = []) {
  const e = entries.find(x => x.kind === 'stopped' && (x.key === `stopped:${r.id}` || x.body?.run === r.id));
  const w = e && WHY[e.body?.reason];
  if (w) return w(e.body.on ?? []);
  if (entries.some(x => String(x.key ?? '').startsWith(`waits:${r.id}:`))) return 'it waits for other tickets';
  if (entries.some(x => String(x.key ?? '').startsWith(`moved:${r.id}:`))) return 'it moved to another repository';
  return 'the Mac was hot or the order changed';
}

// ---- Outcome activity: progress, not a feed ------------------------------------------------------------

export const SPAN = 14 * DAY;

// When each kid came in and when it finished. Start: its first run or first history entry. Done: the end of its
// last done run, and only while the ticket is still done (a reopened ticket is open again). null when unknown.
function lives(o, details = {}, runs = []) {
  const m = new Map((o?.kids ?? []).map(k => [k.id, { id: k.id, stage: k.stage, updated: k.updated, start: null, done: null }]));
  const first = (l, at) => { if (Number.isFinite(at) && (l.start == null || at < l.start)) l.start = at; };
  for (const r of runs) {
    const l = m.get(r.ticket);
    if (!l) continue;
    first(l, r.started);
    if (r.state === 'done' && Number.isFinite(r.ended) && (l.done == null || r.ended > l.done)) l.done = r.ended;
  }
  for (const l of m.values()) {
    for (const e of details[l.id]?.entries ?? []) first(l, e.at);
    if (l.stage !== 'done') l.done = null;
    // Closed outside the engine (no done run): its last move to done, else its last update, else before the window.
    else if (l.done == null) l.done = [...(details[l.id]?.entries ?? [])].filter(e => e.kind === 'stage' && e.body?.stage === 'done' && Number.isFinite(e.at)).map(e => e.at).sort((a, b) => b - a)[0] ?? (Number.isFinite(l.updated) ? l.updated : -Infinity);
  }
  return [...m.values()];
}

// Tickets left over the outcome's life, or the last 14 days when that is shorter. A ticket with no data counts
// from the window start. steps: the count after each change, from the window start to now.
export function burndown(o, { details = {}, runs = [], now } = {}) {
  const ls = lives(o, details, runs);
  const born = Math.min(...ls.map(l => l.start ?? Infinity));
  const from = Math.max(Number.isFinite(born) ? born : now - SPAN, now - SPAN);
  const ev = [];
  let start = 0;
  for (const l of ls) {
    const s = l.start ?? from;
    if (l.done != null && l.done <= from) continue; // finished before the window
    if (s <= from) start++; else ev.push({ at: s, d: 1 });
    if (l.done != null) ev.push({ at: l.done, d: -1 });
  }
  ev.sort((a, b) => a.at - b.at || b.d - a.d);
  const steps = [{ at: from, left: start }];
  let left = start, max = start;
  for (const e of ev) { left += e.d; max = Math.max(max, left); steps.push({ at: e.at, left }); }
  steps.push({ at: now, left });
  return { from, to: now, start, left, max, steps, added: ev.filter(e => e.d > 0).map(e => e.at), finished: ev.filter(e => e.d < 0).map(e => e.at) };
}

// Time a ticket spent waiting on the owner inside [from, now]. Stage entries say it best; without them, a run
// that ended waiting counts until the ticket's next run, or until now while the ticket still waits. A ticket
// that waits now with no open span in either counts from its last question, else from its last update.
function waited(kid, entries, own, from, now) {
  const clip = (a, b) => Math.max(Math.min(b, now) - Math.max(a, from), 0);
  const st = entries.filter(e => e.kind === 'stage' && Number.isFinite(e.at) && e.body?.stage).sort((a, b) => a.at - b.at);
  const still = kid.stage === 'waiting';
  let ms = 0, open = false;
  const live = []; // where a wait is still open: its start, so the page can count it on (the rest of `ms` is fixed)
  const stillFrom = at => { if (at < now) live.push(Math.max(at, from)); };
  if (st.length) {
    st.forEach((e, i) => {
      if (e.body.stage !== 'waiting') return;
      const next = st.slice(i + 1).find(x => x.body.stage !== 'waiting');
      if (next) ms += clip(e.at, next.at); else if (still) { ms += clip(e.at, now); stillFrom(e.at); open = true; }
    });
  } else {
    own.forEach((r, i) => {
      if (r.state !== 'waiting' || !Number.isFinite(r.ended)) return;
      const next = own[i + 1];
      if (next) ms += clip(r.ended, next.started); else if (still) { ms += clip(r.ended, now); stillFrom(r.ended); open = true; }
    });
  }
  if (still && !open) {
    const asked = Math.max(...entries.filter(e => e.kind === 'question' && Number.isFinite(e.at)).map(e => e.at));
    const since = Number.isFinite(asked) ? asked : kid.updated;
    if (Number.isFinite(since)) { ms += clip(since, now); stillFrom(since); }
  }
  return { ms, live };
}

// Flow health over the burndown window: finished in the last 24 h, stops (failed or interrupted runs) and how
// many were retried, time spent waiting on the owner, open tickets held by an open blocker, stopped and asking now.
export function outcomeFlow(o, { details = {}, runs = [], now, byId = null } = {}) {
  const kids = o?.kids ?? [];
  const { from, finished } = burndown(o, { details, runs, now });
  const ids = byId ?? Object.fromEntries(kids.map(k => [k.id, k]));
  const mine = new Set(kids.map(k => k.id));
  const per = new Map();
  for (const r of runs) if (mine.has(r.ticket)) (per.get(r.ticket) ?? per.set(r.ticket, []).get(r.ticket)).push(r);
  let stops = 0, retries = 0, waitMs = 0;
  const waitLive = [];
  for (const k of kids) {
    const own = (per.get(k.id) ?? []).slice().sort((a, b) => a.started - b.started);
    own.forEach((r, i) => {
      if (stateOf(r)[2] !== 'failed' || (r.ended ?? now) < from) return;
      stops++;
      if (own[i + 1]) retries++;
    });
    const w = waited(k, details[k.id]?.entries ?? [], own, from, now);
    waitMs += w.ms; waitLive.push(...w.live);
  }
  const open = k => k.stage !== 'done';
  return {
    from,
    finished24: finished.filter(at => at >= now - DAY).length,
    stops, retries, waitMs, waitLive, waitBase: waitMs - waitLive.reduce((s, at) => s + (now - at), 0),
    blocked: kids.filter(k => open(k) && (k.blockers ?? []).some(b => ids[b] && open(ids[b]))).length,
    stopped: kids.filter(k => k.stage === 'stopped').length,
    asks: kids.filter(k => k.stage === 'waiting').length,
  };
}

// ---- Outcome activity: one feed ------------------------------------------------------------------------

const QUESTION = new Set(['Asked', 'Answered']), RUNKIND = new Set(['Started', 'Finished', 'Failed', 'Paused', 'Stopped']);
const keepKind = {
  all: () => true,
  questions: k => QUESTION.has(k),
  runs: k => RUNKIND.has(k),
  notes: k => !QUESTION.has(k) && !RUNKIND.has(k),
  failures: k => k === 'Failed',
};
const ENTRY_KIND = { question: 'Asked', answer: 'Answered', finding: 'Learned', proof: 'Shipped', note: 'Note', instruction: 'Note', reply: 'Note', plan: 'Note', stage: 'Note' };

const entryText = (e, id) => {
  const b = e.body;
  const v = typeof b === 'string' ? b : (b?.text ?? b?.summary ?? b?.title ?? b?.question ?? '');
  if (String(v).trim()) return String(v).trim();
  if (e.kind === 'stage' && b?.stage && b.stage !== 'running') return `${id} moved to ${b.stage}`;
  return '';
};

// Every item of an outcome, newest first, before filtering or collapsing.
function items(details = {}, runs = [], byId = {}) {
  const out = [];
  const proofs = new Map();
  for (const [id, d] of Object.entries(details)) for (const e of d?.entries ?? []) {
    if (e.kind === 'proof' && e.body?.run) proofs.set(e.body.run, e.body);
    if (!e.at) continue;
    const text = entryText(e, id);
    if (!text) continue; // an entry with nothing to say is not a feed line
    const kind = ENTRY_KIND[e.kind] ?? 'Note';
    out.push({ at: e.at, kind, who: e.kind === 'answer' || e.source === 'ui' ? 'You' : 'Outcome Factory', ticket: id, title: '', text, meta: kind === 'Shipped' ? proofMeta(e.body) : '', run: false });
  }
  for (const r of runs) {
    const t = byId[r.ticket]?.title ?? '';
    out.push({ at: r.started, kind: 'Started', who: 'Outcome Factory', ticket: r.ticket, title: t, text: '', meta: r.lane ?? '', run: true });
    if (r.ended == null) continue;
    const s = stateOf(r), p = proofs.get(r.id);
    const kind = { finished: 'Finished', paused: 'Paused', stopped: 'Stopped' }[s[2]] ?? 'Failed';
    const word = kind === 'Failed' && r.state !== 'failed' ? `${s[0].toLowerCase()} · ` : '';
    out.push({ at: r.ended, kind, who: 'Outcome Factory', ticket: r.ticket, title: t, text: kind === 'Stopped' ? stopWhy(r, details[r.ticket]?.entries) : '', meta: `${word}${dur(r.ended - r.started)}${proofMeta(p, true)}`, run: true });
  }
  return out;
}
function proofMeta(b, lead = false) {
  if (!b) return '';
  const bits = [];
  if (b.model) bits.push(String(b.model));
  if (Number.isFinite(b.costUsd) && b.costUsd > 0) bits.push(money(b.costUsd));
  if (!lead && Number.isFinite(b.durationMs) && b.durationMs > 0) bits.unshift(dur(b.durationMs));
  return bits.length ? `${lead ? ' · ' : ''}${bits.join(' · ')}` : '';
}

// Group by day, newest first; the same item repeated in a day is one row with a count ("Started 3 times").
function days(list, now) {
  const out = [];
  const sorted = list.slice().sort((a, b) => b.at - a.at);
  for (const i of sorted) {
    const label = dayLabel(i.at, now);
    if (out.at(-1)?.label !== label) out.push({ label, at: i.at, items: [], seen: new Map() });
    const d = out.at(-1);
    const key = `${i.ticket}|${i.kind}|${i.text}`;
    const prev = d.seen.get(key);
    if (prev) { prev.count++; prev.first = i.at; continue; }
    const row = { ...i, count: 1, first: i.at };
    d.seen.set(key, row);
    d.items.push(row);
  }
  return out.map(({ label, at, items }) => ({ label, at, items }));
}

// Pure and testable: the feed as days of rows. filter: all | questions | runs | notes | failures.
export function feed(details = {}, runs = [], { now, filter = 'all', byId = {} } = {}) {
  const keep = keepKind[filter] ?? keepKind.all;
  return days(items(details, runs, byId).filter(i => keep(i.kind)), now);
}

export const money = n => (n >= 100 ? `$${Math.round(n).toLocaleString('en-US')}` : `$${n.toFixed(2)}`);

