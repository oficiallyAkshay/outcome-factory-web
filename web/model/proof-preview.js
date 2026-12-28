// The engine's proof rules, ported for the preview. Source of each rule: outcome-factory src/proof-typed.mjs (proofFaults, meets,
// proofState, loosenings, countedOf), src/proof-schedule.mjs (clockDue, MAX_GAP) and docs/api.md "Edit a proof". Pure; no DOM.
export const MIN = 6e4, H = 36e5, D = 864e5, MAX_GAP = 6 * H;
export const SPAN_MS = { minutes: MIN, hours: H, days: D };
export const SPANS = ['minutes', 'hours', 'days'];
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const EVENTS = ['ticket-done', 'pr-merged', 'ci-finished', 'release-published', 'run-ended', 'report-landed', 'proof-met'];
export const SOURCES = {
  'pull-request': { fields: ['repo', 'number'], select: true }, 'ci-check': { fields: ['repo', 'workflow', 'branch'], select: true },
  'github-query': { fields: ['query'], scope: ['repo', 'owner'], select: true }, 'web-page': { fields: ['url', 'read'], select: true },
  file: { fields: ['path', 'read'], local: true, select: true }, command: { fields: ['command', 'read'], local: true, select: true },
  'board-query': { fields: ['query'], select: true }, metric: { fields: ['provider', 'name'], select: true },
  'judged-text': { fields: ['text', 'question'], evidence: true },
};
export const MEASURE_MAX = 120;
const TEST = { '=': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b };
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const text = v => typeof v === 'string' && v.trim() !== '';
const posInt = v => Number.isInteger(v) && v > 0;
const list = a => a.join(', ');
const WIN = k => ['window', k].join('.');

export function selectFault(type, select) {
  if (type === 'judged-text') return null;
  if (select === undefined) return null; // an engine of an earlier version reads a source with no select: the engine names the fault if it needs one
  if (typeof select !== 'string' || select.trim() === '') return 'missing: give number, field:path, count:path or match:regex';
  const [, kind, arg] = /^(number|field|count|match)(?::([\s\S]*))?$/.exec(select) ?? [];
  if (!kind) return `"${select}" is not a selector code can run: number, field:path, count:path or match:regex`;
  if (kind === 'number' && arg !== undefined) return '"number" takes no argument';
  if (kind === 'number' && type !== 'command') return 'number reads a command that prints one number; give field, count or match';
  if (kind !== 'number' && arg === undefined) return `"${kind}" needs its argument, as ${kind}:${kind === 'match' ? 'regex' : 'path'}`;
  if (kind === 'field' && !arg.split('=')[0].trim()) return 'field names no path';
  if (kind === 'match') { try { new RegExp(arg); } catch { return `"${arg}" is not a regular expression`; } if (!arg) return 'match gives no pattern'; }
  return null;
}

// The faults of a proof, [{ field, reason }], as the engine names them (a save of the whole proof, with the filing check).
export function proofFaults(proof, { machines = ['engine Mac', 'Linux box'] } = {}) {
  const out = [], bad = (field, reason) => out.push({ field, reason });
  if (!isObj(proof)) return [{ field: 'proof', reason: 'a proof is an object with target, window, trigger, source and readOn' }];
  if (proof.measure != null && !(text(proof.measure) && proof.measure.length <= MEASURE_MAX)) bad('measure', `not words of at most ${MEASURE_MAX} characters`);
  const t = proof.target;
  if (t !== 'yes') {
    if (!isObj(t)) bad('target', 'not "yes" or { comparison, number, unit }');
    else {
      if (typeof t.number !== 'number' || !Number.isFinite(t.number)) bad('target.number', 'not a number');
      else {
        if (t.unit === 'percent' && (t.number < 0 || t.number > 100)) bad('target.number', 'a percent is from 0 to 100');
        if (['count', 'bytes'].includes(t.unit) && t.number < 0) bad('target.number', `a number of ${t.unit} is not below 0`);
        if (!out.some(f => f.field === 'target.number') && alwaysTrue(t)) bad('target', 'always true: no reading can miss it, so it proves nothing; give the number that shows the step is done');
      }
    }
  }
  const w = proof.window;
  if (w !== null) {
    if (!posInt(w.count)) bad(WIN('count'), 'not a whole number above 0');
    if (!SPANS.includes(w.unit)) bad(WIN('unit'), 'missing');
    if (!text(w.reason)) bad(WIN('reason'), 'missing: a window always gives its reason');
  }
  const g = proof.trigger;
  if (g.type === 'clock') {
    if ('every' in g) { if (!posInt(g.every)) bad('trigger.every', 'not a whole number above 0'); }
    else if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(g.at ?? '')) bad('trigger.at', `"${g.at ?? ''}" is not a time HH:MM`);
  } else if (g.type === 'event' && g.event === 'proof-met' && !text(g.line)) bad('trigger.line', 'missing: name the step whose proof this one waits for');
  const s = proof.source, spec = SOURCES[s?.type];
  if (!spec) bad('source.type', 'missing');
  else {
    if (spec.scope && !spec.scope.some(k => text(s[k]))) bad(`source.${spec.scope[0]}`, 'missing: give repo (a repository, owner/name) or owner (a user or organisation)');
    if (spec.scope && spec.scope.every(k => text(s[k]))) bad(`source.${spec.scope[1]}`, 'give repo or owner, not both');
    for (const k of spec.fields) {
      if (k === 'number' ? !posInt(s[k]) : !text(s[k] == null ? '' : String(s[k]))) bad(`source.${k}`, k === 'number' ? 'not a whole number above 0' : 'empty');
      else if (k === 'repo' && !/^[\w.-]+(\/[\w.-]+)?$/.test(s[k])) bad('source.repo', `"${s[k]}" is not a repository name or owner/name`);
    }
    if (spec.select) { const why = selectFault(s.type, s.select); if (why) bad('source.select', why); }
    if (s.repo && spec.scope && !/^[\w.-]+(\/[\w.-]+)?$/.test(s.repo)) bad('source.repo', `"${s.repo}" is not a repository name or owner/name`);
  }
  const r = proof.readOn;
  if (!text(r)) bad('readOn', 'empty: give "anywhere" or a machine');
  else if (r === 'anywhere') { if (spec?.local) bad('readOn', `a ${s.type} source is read on a named machine, not anywhere`); }
  else if (!machines.includes(r)) bad('readOn', `"${r}" is not a machine of the engine's settings: ${list(machines)}`);
  if (s?.type === 'judged-text' && !(Array.isArray(s.evidence) && s.evidence.length)) bad('source.evidence', 'missing: name 1 to 5 typed sources that code reads');
  if (s?.type === 'judged-text' && t !== 'yes') bad('target', `a judged-text source takes the target "yes"; a number target is read by code from a typed source`);
  return out;
}
export function alwaysTrue(t) {
  if (!t || typeof t !== 'object' || !Number.isFinite(t.number)) return false;
  const { comparison: c, number: n } = t;
  if (c === '>=') return n <= 0;
  if (c === '>') return n < 0;
  if (c === '!=') return n < 0 || (t.unit === 'percent' && n > 100);
  if (c === '<=') return t.unit === 'percent' && n >= 100;
  if (c === '<') return t.unit === 'percent' && n > 100;
  return false;
}
export const meets = (target, value) => (target === 'yes' ? value === true : typeof value === 'number' && !!TEST[target?.comparison]?.(value, target.number));
export const valueOf = (target, v) => (target === 'yes' && typeof v === 'number' ? v >= 1 : v);
export const windowMs = w => (w ? w.count * SPAN_MS[w.unit] : 0);

// The state from the counted check-ins, as proofState: { state, at (the run's first check), done }.
export function proofState(proof, counted, now) {
  const values = counted.filter(c => c.made <= now).sort((a, b) => a.made - b.made), span = windowMs(proof.window);
  let start = null, done = null;
  for (const c of values) {
    if (!meets(proof.target, valueOf(proof.target, c.value))) { start = null; done = null; continue; }
    start ??= c;
    if (!done && c.made - start.made >= span) done = { state: 'met', at: start.made, by: c.made };
  }
  if (done) return done;
  if (span && start) return { state: 'waiting', at: start.made, run: true };
  return { state: 'waiting', at: null, run: false };
}

// Each way an edit loosens a proof (only the owner may): same rule as the engine's loosenings(), as short words.
export function loosenings(was, now) {
  const out = [];
  const a = was.target, b = now.target;
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    if (a === 'yes' || b === 'yes' || a.unit !== b.unit) out.push('the kind of goal changes, so the old bar cannot be compared');
    else {
      const lo = Math.min(a.number, b.number), hi = Math.max(a.number, b.number), d = hi > lo ? (hi - lo) / 2 : 1;
      if ([lo - d, lo, lo + d, hi, hi + d].some(v => meets(b, v) && !meets(a, v))) out.push('the target is easier');
    }
  }
  if (was.source?.type !== 'judged-text' && now.source?.type === 'judged-text') out.push('the source moves to judged text, an agent read');
  if (was.window && !now.window) out.push('the window is taken off');
  else if (was.window && windowMs(now.window) < windowMs(was.window)) out.push('the window is shorter');
  return out;
}
export const FIELDS = ['target', 'window', 'trigger', 'source', 'readOn'];
export const changesOf = (was, now) => [...FIELDS, 'measure'].filter(k => JSON.stringify(was[k] ?? null) !== JSON.stringify(now[k] ?? null)).map(k => ({ field: k, from: was[k] ?? null, to: now[k] ?? null }));

// ---- Eastern time ----
const ET = 'America/New_York';
export function etOffset(t) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: ET, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(t)).map(x => [x.type, x.value]));
  return Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute) - Math.floor(t / MIN) * MIN) / MIN);
}
// The next time after `now` that an Eastern clock time (and weekly day) falls.
export function nextEt(at, day, now) {
  const [h, m] = at.split(':').map(Number), off = etOffset(now) * MIN, local = now + off;
  let t = Date.UTC(new Date(local).getUTCFullYear(), new Date(local).getUTCMonth(), new Date(local).getUTCDate(), h, m) - off;
  for (let i = 0; i < 9; i++, t += D) if (t > now && (!day || new Date(t + off).getUTCDay() === DAYS.indexOf(day))) return t;
  return t;
}

// The next check, as the scheduler decides it: a changed trigger is read at once, then the clock; a clock proof is never more than
// MAX_GAP between checks. An event waits for its event. Returns { at, why, cadence } (at null: when the event comes).
export function nextCheck(proof, checks, now, { triggerEdited = false } = {}) {
  const g = proof.trigger, last = Math.max(0, ...checks.map(c => c.made));
  if (g.type === 'event') return { at: null, why: 'event', cadence: null, last };
  const step = 'every' in g ? g.every * SPAN_MS[g.unit] : null;
  if ('every' in g ? !(step > 0) : !/^([01]\d|2[0-3]):[0-5]\d$/.test(g.at ?? '')) return { at: null, why: 'invalid', cadence: null, last };
  const clock = step ? (last ? last + step : now + step) : nextEt(g.at, g.day ?? null, now);
  const capped = last ? Math.min(clock, last + MAX_GAP) : clock;
  const cadence = Math.min(step ?? (g.day ? 7 * D : D), MAX_GAP);
  if (triggerEdited) return { at: now, why: 'edit', cadence, last };
  return { at: Math.max(now, capped), why: capped < clock ? 'gap' : 'clock', cadence, last };
}

// The preview of an edit: what the saved proof would show, from the stored check-ins and the engine's rules.
// was, next: proofs. checks: stored [{ made, value, counts, manual? }]. Returns the whole preview object.
export function preview(was, next, checks, now) {
  const changes = changesOf(was, next), has = f => changes.some(c => c.field === f);
  const srcChanged = has('source') || has('readOn'), trigEdited = has('trigger');
  // docs/api.md: a new source or readOn keeps every earlier check-in as history (counts: false); the count starts again from the save.
  // A new target judges the stored check-ins again; any other change keeps the count.
  const rows = checks.map(c => {
    const manual = !!c.manual, history = srcChanged || c.counts === false;
    const fits = next.target === 'yes' ? typeof c.value === 'boolean' || typeof c.value === 'number' : typeof c.value === 'number';
    const counted = !manual && !history && fits;
    const pass = counted && meets(next.target, valueOf(next.target, c.value));
    return { ...c, counted, pass, fits, why: manual ? 'asked by you' : srcChanged ? 'new source' : c.counts === false ? 'before the last source change' : !fits ? 'not a number' : null };
  });
  const now0 = proofState(was, checks.filter(c => c.counts !== false && !c.manual), now);
  const st = proofState(next, rows.filter(r => r.counted), now), nx = nextCheck(next, checks, now, { triggerEdited: trigEdited });
  const span = windowMs(next.window);
  // The earliest the proof can be met: now when it is; else the first check at or after the run's end, if every check passes.
  let earliest = null, earliestWhy = '';
  if (st.state === 'met') { earliest = st.by; earliestWhy = 'met'; }
  else if (nx.at == null) { earliestWhy = nx.why === 'event' ? 'event' : 'invalid'; }
  else {
    const t1 = nx.at, cad = nx.cadence, start = st.run ? st.at : t1, need = start + span;
    earliest = need <= t1 ? t1 : t1 + Math.ceil((need - t1) / cad) * cad;
    earliestWhy = 'later';
  }
  const loose = loosenings(was, next), need = (st.run ? st.at : nx.at ?? now) + span;
  return { need, changes, rows, state: st, was: now0, next: nx, earliest, earliestWhy, loose, srcChanged, trigEdited, span,
    kept: rows.filter(r => r.counted).length, lost: rows.filter(r => !r.counted && !r.manual).length, faults: proofFaults(next) };
}
