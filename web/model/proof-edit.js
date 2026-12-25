// The proof editor's data, pure: the engine's fixed lists, a draft of a typed proof that the form edits,
// the typed proof a draft makes, the engine's refusal sorted by field, and how an edit loosens a proof. The engine is the one judge of
// a proof: a draft is sent as it is typed (a number that is not one goes as its text), and the engine names each fault.
// The lists and loosenings follow the engine's src/proof-typed.mjs.

export const COMPARISONS = ['<', '<=', '=', '!=', '>=', '>'];
export const UNITS = ['count', 'percent', 'seconds', 'minutes', 'hours', 'days', 'bytes', 'dollars'];
export const SPANS = ['minutes', 'hours', 'days'];
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const EVENTS = ['ticket-done', 'pr-merged', 'ci-finished', 'release-published', 'run-ended', 'report-landed', 'proof-met'];
// Each source type with its own fields, in the order the fold shows them; a github-query is scoped by a repository or by an owner.
export const SOURCES = {
  'pull-request': { fields: ['repo', 'number'] },
  'ci-check': { fields: ['repo', 'workflow', 'branch'] },
  'github-query': { fields: ['query'], scope: ['repo', 'owner'] },
  'web-page': { fields: ['url', 'read'] },
  file: { fields: ['path', 'read'] },
  command: { fields: ['command', 'read'] },
  'board-query': { fields: ['query'] },
  metric: { fields: ['provider', 'name'] },
  'judged-text': { fields: ['text', 'question'] },
};
// The top fields of a proof, in the form's order.
export const FIELDS = ['target', 'window', 'trigger', 'source', 'readOn'];

// ---- Eastern clock time: the engine keeps a clock's time as UTC HH:MM; the form shows and takes it in Eastern ----
const ET = 'America/New_York';
// Minutes Eastern is ahead of UTC at `now` (-300 or -240).
function etOffset(now) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: ET, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
    .formatToParts(new Date(now)).map(x => [x.type, x.value]));
  return Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute) - Math.floor(now / 60_000) * 60_000) / 60_000);
}
const hhmm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
// A clock time moved by `by` minutes: { at, shift } with shift the days it crosses (-1, 0 or 1), for a weekly day.
function moved(at, by) {
  const [h, m] = String(at).split(':').map(Number), t = h * 60 + m + by;
  return { at: hhmm(((t % 1440) + 1440) % 1440), shift: Math.floor(t / 1440) };
}
const dayMoved = (day, shift) => (day && shift ? DAYS[(DAYS.indexOf(day) + shift + 7) % 7] : day);
const isTime = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v ?? '');
// The engine's UTC time (and weekly day) as Eastern, and back.
export function toEastern(at, day, now) { const r = moved(at, etOffset(now)); return { at: r.at, day: dayMoved(day, r.shift) }; }
export function toUtc(at, day, now) { const r = moved(at, -etOffset(now)); return { at: r.at, day: dayMoved(day, r.shift) }; }

// ---- The draft: every choice of the form, flat, as text where the form types it. The source and Read on are not choices: the
// draft keeps them as the engine sent them, and a save sends them back unchanged. ----
const str = v => (v == null ? '' : String(v));
export function draftOf(p, now) {
  const t = p?.target, w = p?.window, g = p?.trigger ?? {};
  const clock = 'every' in g || 'unit' in g ? 'every' : g.day ? 'weekly' : 'daily';
  const et = g.type === 'clock' && isTime(g.at) ? toEastern(g.at, g.day, now) : { at: str(g.at), day: g.day };
  return {
    kind: t === 'yes' ? 'yes' : 'compare', comparison: t?.comparison ?? '<', number: str(t?.number), unit: t?.unit ?? 'count',
    win: !!w, count: str(w?.count), wunit: w?.unit ?? 'days', reason: str(w?.reason),
    trig: g.type === 'event' ? 'event' : 'clock', clock, at: et.at || '09:00', day: et.day ?? 'Monday', every: str(g.every), eunit: g.unit ?? 'hours',
    event: g.event ?? 'pr-merged', line: str(g.line),
    source: p?.source ?? null, readOn: p?.readOn ?? 'anywhere',
  };
}
// A typed number as the engine takes it: its number when it is one, else its text, so the engine names the fault.
const numOf = v => { const s = String(v ?? '').trim(); return s !== '' && Number.isFinite(Number(s)) ? Number(s) : s; };
// The typed proof a draft makes ({ target, window, trigger, source, readOn }), as PUT /api/tickets/:id/lines/:line/proof takes it.
export function proofFrom(d, now) {
  const target = d.kind === 'yes' ? 'yes' : { comparison: d.comparison, number: numOf(d.number), unit: d.unit };
  const window = d.win ? { count: numOf(d.count), unit: d.wunit, reason: d.reason.trim() } : null;
  let trigger;
  if (d.trig === 'event') trigger = { type: 'event', event: d.event, ...(d.event === 'proof-met' ? { line: d.line } : {}) };
  else if (d.clock === 'every') trigger = { type: 'clock', every: numOf(d.every), unit: d.eunit };
  else {
    const day = d.clock === 'weekly' ? d.day : null, u = isTime(d.at) ? toUtc(d.at, day, now) : { at: d.at, day };
    trigger = { type: 'clock', at: u.at, ...(day ? { day: u.day } : {}) };
  }
  return { target, window, trigger, source: d.source, readOn: d.readOn };
}

// ---- The engine's refusal, by field ----
// The faults of a refused save (the engine's { error, code, details }), each beside the field it names: { target: [..], window: [..],
// trigger, source, readOn, save: [..] }, each fault { sub, reason }. A detail names its faults "field.sub: reason; ..." (the engine's
// faultText) after a "proofs[0]: line 1 proof is refused: " lead, or, for a loosening, "line 1: the target ...". A fault that names
// no field goes to `save`, under the buttons.
const TOP = new RegExp(`^(${FIELDS.join('|')})(?:\\.([A-Za-z]+))?: `);
export function faultsOf(err) {
  const out = {}, add = (k, f) => { (out[k] ??= []).push(f); return f; };
  const details = Array.isArray(err?.details) && err.details.length ? err.details : [err?.message || err?.error || 'the engine refused the proof'];
  for (const raw of details) {
    const text = String(raw).replace(/^proofs\[\d+\]: line \S+ proof is refused: /, '').replace(/^line \S+: /, '');
    let last = null;
    for (const part of text.split('; ')) {
      const m = TOP.exec(part), loose = /^the (target|window)\b/.exec(part)?.[1];
      if (m) last = add(m[1], { sub: m[2] ?? null, reason: part.slice(m[0].length) });
      else if (loose) last = add(loose, { sub: null, reason: part });
      else if (last) last.reason += `; ${part}`;
      else last = add('save', { sub: null, reason: part });
    }
  }
  return out;
}

// ---- How an edit loosens a proof (only the person using the app loosens one: the card says so) ----
const PASS = { '=': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b };
const meets = (t, v) => (t === 'yes' ? v === true : typeof v === 'number' && !!PASS[t?.comparison]?.(v, t.number));
const MS = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 };
const spanMs = w => (w && Number.isFinite(w.count) ? w.count * (MS[w.unit] ?? 0) : 0);
// { target, window }: true for each that the new proof makes easier to meet than the old one (the engine's loosenings).
export function loosens(was, now) {
  const out = { target: false, window: false };
  if (!was || !now) return out;
  const a = was.target, b = now.target;
  if (a !== undefined && b !== undefined && JSON.stringify(a) !== JSON.stringify(b)) {
    if (a === 'yes' || b === 'yes' || a?.unit !== b?.unit) out.target = true;
    else if (Number.isFinite(a.number) && Number.isFinite(b.number)) {
      const lo = Math.min(a.number, b.number), hi = Math.max(a.number, b.number), d = hi > lo ? (hi - lo) / 2 : 1;
      out.target = [lo - d, lo, lo + d, hi, hi + d].some(v => meets(b, v) && !meets(a, v));
    }
  }
  if (was.window && 'window' in now && (!now.window || spanMs(now.window) < spanMs(was.window))) out.window = true;
  return out;
}
