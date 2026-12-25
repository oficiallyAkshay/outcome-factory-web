// What's new: which notes an install shows once after an update, and each note as the page shows it.
// Pure: the notes feed (GET /api/notes, newest first), the version this install last opened and the version now come in.
// The look (picture cards, a corner card on open, the What's new page).
// in the engine repository.

export const MAX_TABS = 10; // the newest 10 minor releases get a tab; the website tab shows the rest

// '0.12.3' or 'v0.12.3' -> [0, 12, 3]; anything else -> null.
export function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v ?? '').trim());
  return m ? m.slice(1).map(Number) : null;
}
const minorKey = p => `${p[0]}.${p[1]}`;
const newerMinor = (a, b) => a[0] !== b[0] ? a[0] > b[0] : a[1] > b[1];

// The tabs to show, or null when nothing shows:
// - no version kept (a fresh install), the same version, or a version that is not one: nothing;
// - only the notes of minor releases newer than the kept one count, so an update of patches only shows nothing;
// - one tab per minor release, newest first, each with its notes in feed order (newest first), at most MAX_TABS;
//   `more` counts the minor releases left out (the website tab lists them).
export function whatsNew({ last, current, entries, api = '' }) {
  const was = parseVersion(last), now = parseVersion(current);
  if (!was || !now || !newerMinor(now, was)) return null;
  const tabs = new Map();
  for (const e of Array.isArray(entries) ? entries : []) {
    const p = parseVersion(e?.version);
    if (!p || !newerMinor(p, was) || newerMinor(p, now) || !said(e.sentence ?? e.line)) continue;
    const key = minorKey(p);
    if (!tabs.has(key)) tabs.set(key, { minor: key, p, version: e.version.replace(/^v/, ''), date: e.date ?? '', notes: [] });
    const t = tabs.get(key);
    if (p[2] > t.p[2]) Object.assign(t, { p, version: e.version.replace(/^v/, ''), date: e.date ?? t.date }); // the tab names its newest patch
    t.notes.push(noteOf(e, `${key}-${t.notes.length}`, api));
  }
  const all = [...tabs.values()].sort((a, b) => (newerMinor(a.p, b.p) ? -1 : 1)).map(({ p, ...t }) => t);
  if (!all.length) return null;
  return { tabs: all.slice(0, MAX_TABS), more: Math.max(0, all.length - MAX_TABS) };
}

// The changelog (This Mac menu > Changelog): every minor release that brought features, from the whole feed, in the same tabs.
// It reuses whatsNew() with a start below every version and an end above every version. Empty feed: no tabs.
const BELOW_ALL = '0.0.0', ABOVE_ALL = '999999.0.0';
export const changelog = (entries, api = '') => whatsNew({ last: BELOW_ALL, current: ABOVE_ALL, entries, api }) || { tabs: [], more: 0 };

// One feed entry as the page shows it (the engine's schemas/notes.json): its title (cut from its sentence on a note from before
// titles), its sentence, its drawn picture (an https link, or the demo's own file; anything else shows no picture), the steps of
// its walkthrough ({ target, text, until? }: the control a step marks, its words, and what moves it on), and its kind. An older
// engine's entry is read too: its line is the sentence and its media link the picture. `id` names the note on the page.
const said = v => typeof v === 'string' && v.trim() !== '';
const PICTURE = /^(https:\/\/|fixtures\/)/;
const pictureOf = e => [e.picture, e.media?.url].find(u => said(u) && PICTURE.test(u)) ?? null; // an older engine's media link too
// A release file comes from GitHub as octet-stream, which no <img> draws: the engine at `api` serves it as an svg.
const RELEASE_SVG = /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\/([\w.-]+)\/([\w.-]+\.svg)$/;
const drawn = (u, api) => { const m = RELEASE_SVG.exec(u ?? ''); return m ? `${api}/api/notes/pictures/${m[1]}/${m[2]}` : u; };
function noteOf(e, id, api) {
  const text = String(e.sentence ?? e.line).trim();
  const title = said(e.title) ? e.title.trim() : text.split(/[:,.]/)[0].split(' ').slice(0, 6).join(' ');
  const steps = (Array.isArray(e.steps) ? e.steps : []).filter(s => said(s?.target) && said(s?.text))
    .map(({ target, text: words, until }) => ({ target, text: words, ...(said(until) ? { until } : {}) }));
  return { id, version: e.version.replace(/^v/, ''), date: e.date ?? '', title, text, picture: drawn(pictureOf(e), api),
    steps, kind: KINDS[e.kind] ? e.kind : 'feature' };
}

// The page's groups: the notes by the day they shipped, newest first, each naming its day and its versions ("0.12.0 to 0.20.0").
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
export const dayWords = d => { const m = DAY.exec(d ?? ''); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : ''; };
export function noteGroups(plan) {
  const groups = new Map();
  for (const n of (plan?.tabs ?? []).flatMap(t => t.notes)) {
    const key = n.date || 'undated';
    if (!groups.has(key)) groups.set(key, { date: n.date, day: dayWords(n.date), notes: [] });
    groups.get(key).notes.push(n);
  }
  return [...groups.values()].map(g => {
    const vs = [...new Set(g.notes.map(n => n.version))];
    return { ...g, versions: vs.length > 1 ? `${vs.at(-1)} to ${vs[0]}` : vs[0] };
  });
}
export const planNotes = plan => noteGroups(plan).flatMap(g => g.notes);

// The kinds of change the corner card counts, in its order, with the words for one and for more. A note with no kind, or a
// kind not listed, is a feature (the feed holds only features today).
const KINDS = { feature: ['new feature', 'new features'], fix: ['fix', 'fixes'], security: ['security update', 'security updates'] };

// The corner card's words: "What's new since you last looked", then the newest version the page shows and the count of each kind of
// change the page holds, "4 new features, 3 fixes, 1 security update", with no kind that has none.
export function cornerWords(plan) {
  const notes = plan.tabs.flatMap(t => t.notes); // what the page's tabs hold
  const sub = Object.entries(KINDS).map(([k, [one, more]]) => [notes.filter(x => x.kind === k).length, one, more])
    .filter(([n]) => n).map(([n, one, more]) => `${n} ${n === 1 ? one : more}`).join(', ');
  return { head: "What's new since you last looked", sub: [plan.tabs[0].version, sub].filter(Boolean).join(' · ') };
}
