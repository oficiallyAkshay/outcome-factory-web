// A finished outcome's done report (the engine's schemas/report.json, read from GET /api/reports/:outcome), turned into
// what the outcome pane shows: the head line, the tabs, and each part in groups. Pure: the clock never enters.
import { shortDay, plural, cap } from './words.js';

// An outcome is finished when it was reached, or when it was cancelled for good. Its pane shows its report.
export const finished = o => !!o && !o.ongoing && (!!o.reached || !!o.head?.cancelled);

const ms = at => (at == null ? NaN : Date.parse(at));
// "9 days 4 h", "2 days", "5 h 10 min", "12 min".
export function span(t) {
  if (!Number.isFinite(t) || t < 0) return '';
  const min = Math.round(t / 6e4), h = Math.floor(min / 60), d = Math.floor(h / 24);
  if (d) return `${plural(d, 'day')}${h % 24 ? ` ${h % 24} h` : ''}`;
  if (h) return `${h} h${min % 60 ? ` ${min % 60} min` : ''}`;
  return `${min} min`;
}

// The word in bold, and the facts after it: "Dec 7 • Took 9 days 4 h • 2 days 8 h of building • Released poolshark 0.1.0".
export function headFacts(r) {
  const end = ms(r.ended ?? r.at), took = span(end - ms(r.started));
  const rel = r.changed?.releases?.[0];
  const facts = [Number.isFinite(end) ? shortDay(end) : '', took ? `Took ${took}` : '', r.buildingMs ? `${span(r.buildingMs)} of building` : '',
    rel ? `Released ${rel.package} ${rel.version}` : ''].filter(Boolean);
  return { word: r.kind === 'short' ? 'Stopped' : 'Completed', facts };
}

// The tabs: Overview, Impact (a full report only), then each list the report holds, with its count. A short report has no Impact.
const LISTS = [['fixes', 'Factory fixes'], ['learnings', 'Learnings'], ['plans', 'Plans'], ['answers', 'Answers']];
export function reportTabs(r) {
  if (!r) return [['overview', 'Overview']];
  return [['overview', 'Overview'], ...(r.kind === 'full' ? [['impact', 'Impact']] : []),
    ...LISTS.filter(([k]) => r[k]?.length).map(([k, l]) => [k, l, r[k].length])];
}
export const reportTab = (r, tab) => (reportTabs(r).some(([k]) => k === tab) ? tab : 'overview');

// Items in their groups, in the order each group first shows. An item with no group goes in the '' group.
export function grouped(items = []) {
  const m = new Map();
  for (const x of items) { const g = x.group ?? ''; if (!m.has(g)) m.set(g, []); m.get(g).push(x); }
  return [...m].map(([group, list]) => ({ group, list }));
}

// The short name of the Done-when line a missed item names (by its key, else the words as they are).
export const lineLabel = (r, key) => r.lines?.find(l => l.key === key)?.text ?? key ?? '';

// A line's key as the engine makes it when the line has none: its first words, up to three and 24 letters, unique among `taken`.
function lineKey(text, taken) {
  const words = String(text ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).slice(0, 3);
  while (words.length > 1 && words.join('-').length > 24) words.pop();
  const base = words.join('-').slice(0, 24), root = base.length >= 2 ? base : `line${base}`;
  let k = root;
  for (let n = 2; taken.has(k); n++) k = `${root}-${n}`;
  taken.add(k);
  return k;
}
// The repositories that met each line, in line order: the line's own list, else the repositories of the pull requests whose
// titles end with the line's key ("… [completed-outcomes-get]"). Short names: "outcome-factory", not "owner/outcome-factory".
export function lineRepos(r) {
  const taken = new Set((r.lines ?? []).map(l => l.key).filter(Boolean)), prs = r.changed?.pullRequests ?? [];
  return (r.lines ?? []).map(l => {
    if (l.repos?.length) return l.repos;
    const key = l.key ?? lineKey(l.text, taken);
    return [...new Set(prs.filter(p => String(p.title ?? '').includes(`[${key}]`)).map(p => String(p.repo).split('/').pop()))];
  });
}

// The work counts, in the design's order; a count the engine adds later gets its words from its name.
const WORK = [['ticketsDone', 'Tickets done'], ['filed', 'Filed on the way'], ['fixes', 'Factory fixes'], ['reviews', 'Outcome reviews'],
  ['cancelled', 'Cancelled'], ['outcomesFiled', 'New outcomes filed']];
export function workCounts(work = {}) {
  const known = WORK.filter(([k]) => k in work).map(([key, label]) => ({ key, label, n: work[key] }));
  const more = Object.keys(work).filter(k => !WORK.some(([w]) => w === k)).map(key => ({ key, label: cap(key.replace(/([A-Z])/g, ' $1').toLowerCase()), n: work[key] }));
  return [...known, ...more];
}

// A measure's value as the report shows it: a share or a time keeps its unit beside the number; a count says it in its label.
const BESIDE = new Set(['h', 'min', 's', 'ms', 'days', 'day']);
export function measureValue(m) {
  const v = typeof m.value === 'number' ? m.value.toLocaleString('en-US') : String(m.value ?? '');
  if (m.unit === '%') return `${v}%`;
  return BESIDE.has(m.unit) ? `${v} ${m.unit}` : v;
}
// Where a group of measures was read from: "From npm and GitHub".
const SOURCE = { npm: 'npm', github: 'GitHub', runlog: 'the run log', tracker: 'the tracker', engine: 'the engine', url: 'the web' };
export function sourcesLine(list) {
  const names = [...new Set(list.map(m => SOURCE[m.source?.kind] ?? m.source?.kind).filter(Boolean))];
  if (!names.length) return '';
  return `From ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]}`;
}
// When a measure was read (ms), or null when it was never read.
export const readAt = m => { const t = ms(m.read); return Number.isFinite(t) ? t : null; };

// A timeline event's kind, from its words (the engine's timeline item is { at, text }): the outcome was filed, he approved
// something (a plan, a look, a version made the default), building started, or a step was done.
export function timelineKind(text = '') {
  if (/^(filed|created|opened)\b/i.test(text)) return 'filed';
  if (/\b(approved|made the default|answered|ruled|picked|chose)\b/i.test(text)) return 'approval';
  if (/\b(building|build|work) (started|began)\b|^started\b/i.test(text)) return 'building';
  return 'done';
}
