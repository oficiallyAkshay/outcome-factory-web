// The draft of an edit (flat, what the controls hold), the proof it makes, and the words for a proof. Pure.
import { MIN, H, D, SPAN_MS, nextEt, etOffset, DAYS, SOURCES } from './proof-preview.js';

// The kinds of goal he picks first. `family` = the unit family a kind uses; presets fill the controls (they stay editable).
export const FAMILY = { yes: [], count: ['count'], percent: ['percent'], time: ['seconds', 'minutes', 'hours', 'days'], size: ['bytes'], money: ['dollars'] };
export const FAMILY_WORD = { yes: 'Yes or no', count: 'Count', percent: 'Share', time: 'Time', size: 'Size', money: 'Money' };
export const CMP_WORD = { '<=': 'At most', '<': 'Below', '=': 'Exactly', '!=': 'Anything but', '>=': 'At least', '>': 'Above' };
export const CMP_ORDER = ['<=', '<', '=', '!=', '>=', '>'];
export const PRESETS = [
  { id: 'falls', word: 'Falls to zero', set: { family: 'count', cmp: '<=', number: '0', unit: 'count' } },
  { id: 'climbs', word: 'Climbs to a number', set: { family: 'count', cmp: '>=', number: '10', unit: 'count' } },
  { id: 'limit', word: 'Stays under a limit', set: { family: 'count', cmp: '<=', number: '5', unit: 'count' } },
  { id: 'share', word: 'Reaches a share', set: { family: 'percent', cmp: '>=', number: '90', unit: 'percent' } },
  { id: 'streak', word: 'Holds for a streak', set: { win: true, wcount: '3', wunit: 'days', wreason: 'A short dip is not a fix' } },
  { id: 'yes', word: 'Yes or no', set: { family: 'yes' } },
];
export const EVENT_WORD = { 'ticket-done': 'A ticket is done', 'pr-merged': 'A pull request merges', 'ci-finished': 'CI finishes', 'release-published': 'A release is published', 'run-ended': 'A run ends', 'report-landed': 'A report lands', 'proof-met': 'Another step\u2019s proof is met' };
export const SOURCE_WORD = { 'pull-request': 'Pull request', 'ci-check': 'CI check', 'github-query': 'GitHub search', 'web-page': 'Web page', file: 'File', command: 'Command', 'board-query': 'Board query', metric: 'Metric', 'judged-text': 'Judged text' };
export const FIELD_WORD = { repo: 'Repository', owner: 'Owner', number: 'Number', workflow: 'Workflow', branch: 'Branch', query: 'Query', url: 'Address', read: 'Value at', path: 'Path', command: 'Command', provider: 'Provider', name: 'Name', text: 'Text', question: 'Question', select: 'Read rule' };
export const MACHINES = ['engine Mac', 'Linux box'];

const isTime = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v ?? '');
const str = v => (v == null ? '' : String(v));
const numOf = v => { const s = String(v ?? '').trim(); return s !== '' && Number.isFinite(Number(s)) ? Number(s) : s; };
const hhmm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
function shift(at, by) { const [h, m] = at.split(':').map(Number), t = h * 60 + m + by; return { at: hhmm(((t % 1440) + 1440) % 1440), day: Math.floor(t / 1440) }; }
const dayMoved = (day, s) => (day && s ? DAYS[(DAYS.indexOf(day) + s + 7) % 7] : day);
export const toEastern = (at, day, now) => { const r = shift(at, etOffset(now)); return { at: r.at, day: dayMoved(day, r.day) }; };
export const toUtc = (at, day, now) => { const r = shift(at, -etOffset(now)); return { at: r.at, day: dayMoved(day, r.day) }; };

export function familyOf(t) { if (t === 'yes') return 'yes'; return Object.keys(FAMILY).find(f => FAMILY[f].includes(t?.unit)) ?? 'count'; }
export function draftOf(p, now) {
  const t = p.target, w = p.window, g = p.trigger;
  const clock = 'every' in g ? 'every' : g.day ? 'weekly' : 'daily';
  const et = g.type === 'clock' && 'at' in g ? toEastern(g.at, g.day, now) : { at: '09:00', day: 'Monday' };
  return { family: familyOf(t), cmp: t === 'yes' ? '<=' : t.comparison, number: t === 'yes' ? '0' : str(t.number), unit: t === 'yes' ? 'count' : t.unit,
    win: !!w, wcount: str(w?.count ?? 3), wunit: w?.unit ?? 'days', wreason: str(w?.reason ?? ''), measure: str(p.measure),
    trig: g.type === 'event' ? 'event' : 'clock', clock, at: et.at, day: et.day ?? 'Monday', every: str(g.every ?? 60), eunit: g.unit ?? 'minutes', event: g.event ?? 'pr-merged', line: str(g.line),
    source: structuredClone(p.source), readOn: p.readOn };
}
export function proofFrom(d, now) {
  const target = d.family === 'yes' ? 'yes' : { comparison: d.cmp, number: numOf(d.number), unit: d.unit };
  const window = d.win ? { count: numOf(d.wcount), unit: d.wunit, reason: d.wreason.trim() } : null;
  let trigger;
  if (d.trig === 'event') trigger = { type: 'event', event: d.event, ...(d.event === 'proof-met' ? { line: d.line } : {}) };
  else if (d.clock === 'every') trigger = { type: 'clock', every: numOf(d.every), unit: d.eunit };
  else { const day = d.clock === 'weekly' ? d.day : null, u = isTime(d.at) ? toUtc(d.at, day, now) : { at: d.at, day }; trigger = { type: 'clock', at: u.at, ...(day ? { day: u.day } : {}) }; }
  const source = {}; for (const [k, v] of Object.entries(d.source)) if (v !== undefined && v !== '' && !(k !== 'evidence' && v === null)) source[k] = k === 'number' ? numOf(v) : v;
  // a repo and an owner never go together: keep what the type's scope allows, as the engine takes it
  const measure = d.measure.trim();
  return { target, window, trigger, source, readOn: d.readOn, ...(measure ? { measure } : {}) };
}

// ---- words ----
const UNIT_SUFFIX = { count: '', percent: '%', dollars: '', bytes: ' bytes', seconds: ' seconds', minutes: ' minutes', hours: ' hours', days: ' days' };
export const amount = (n, unit) => (unit === 'dollars' ? `$${n}` : `${n}${UNIT_SUFFIX[unit] ?? ''}`);
const CMPW = { '<=': 'at most', '<': 'below', '=': 'exactly', '!=': 'anything but', '>=': 'at least', '>': 'above' };
const cap = s => s.replace(/^./, c => c.toUpperCase());
const span = w => `${w.count} ${w.count === 1 ? w.unit.replace(/s$/, '') : w.unit}`;
export const spanWord = span;
// The goal as one sentence: what is counted, then the bar, then the hold.
export function sentence(p) {
  const t = p.target, m = p.measure?.trim() || '';
  let s;
  if (t === 'yes') s = m ? cap(m) : 'Yes';
  else if (t.unit === 'count' && (t.comparison === '<=' || t.comparison === '=') && t.number === 0) s = m ? `${cap(m)} fall to 0` : 'Falls to 0';
  else s = `${m ? `${cap(m)} ` : ''}${m ? CMPW[t.comparison] : cap(CMPW[t.comparison])} ${amount(t.number, t.unit)}`;
  return `${s}${p.window ? `, held for ${span(p.window)}` : ''}.`;
}
export function rhythm(g) {
  if (g.type === 'event') return EVENT_WORD[g.event];
  if ('every' in g) return `Every ${g.every}${g.unit === 'minutes' ? 'm' : g.unit === 'hours' ? 'h' : 'd'}`;
  const e = toEastern(g.at, g.day, Date.now()), t = new Date(Date.UTC(2026, 0, 1, +e.at.slice(0, 2), +e.at.slice(3))).toLocaleTimeString('en-US', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' });
  return `${e.day ? `${e.day}s` : 'Daily'} at ${t} ET`;
}
export const sourceLine = s => `${SOURCE_WORD[s.type] ?? s.type}${s.select ? ` \u2022 ${s.select}` : ''}`;
// The value as the panel says it.
export const valueWord = (p, v) => (p.target === 'yes' ? (v === true || v >= 1 ? 'Yes' : 'No') : amount(v, p.target.unit));

// ---- time ----
const Z = { timeZone: 'America/New_York' };
export const etDay = t => new Date(t).toLocaleDateString('en-US', { ...Z, month: 'short', day: 'numeric' });
export const etTime = t => new Date(t).toLocaleTimeString('en-US', { ...Z, hour: 'numeric', minute: '2-digit' });
export const etAt = t => `${etDay(t)}, ${etTime(t)}`;
export const len = ms => { const s = Math.max(0, Math.round(ms / 1000)), m = Math.round(s / 60); return s < 60 ? `${s}s` : m <= 90 ? `${m}m` : m < 2880 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };
export const SOURCE_FIELDS = type => { const s = SOURCES[type]; return s ? [...(s.scope ? [s.scope[0]] : []), ...s.fields, ...(s.select ? ['select'] : [])] : []; };
export { MIN, H, D, SPAN_MS, nextEt };
