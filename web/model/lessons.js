// The learning page's data functions: pure, no clock (now comes in as an option), no markup. The view is web/views/learning.js.



export const LESSON_TABS = { proposed: 'To review', kept: 'In use', retired: 'Retired' };
export const LESSON_SCOPES = { all: 'All work', board: 'This board', repo: 'One repository' };
export const LEVELS = { you: 'About you', review: 'Your reviews', runbook: 'Runbooks' };
const levelOf = file => (!file ? null : /(^|\/)(you|owner|about[-_]you)(\/|\.|$)/i.test(file) ? 'you' : /(^|\/)(reviews?|taste|rulings?)(\/|\.|$)/i.test(file) ? 'review' : 'runbook');

// Older engines and the demo used { state: active|dropped, source }: read both, so the page never shows a blank list.
export function lessonRow(l) {
  const status = l.status ?? ({ active: 'kept', dropped: 'retired' }[l.state] ?? l.state ?? 'kept');
  const sources = Array.isArray(l.sources) ? l.sources : l.source ? [l.source] : [];
  const file = sources.find(s => typeof s === 'string' && s.startsWith('file:'))?.slice(5) ?? null;
  // A you or review file path names its level; the engine marks every file import 'runbook'.
  const fromPath = levelOf(file);
  const level = fromPath && fromPath !== 'runbook' ? fromPath : LEVELS[l.level] ? l.level : fromPath ?? 'runbook';
  return { ...l, status: LESSON_TABS[status] ? status : 'kept', scope: LESSON_SCOPES[l.scope] ? l.scope : l.scope ? 'repo' : 'all',
    where: l.repo ?? (LESSON_SCOPES[l.scope] ? null : l.scope ?? null), sources, runs: sources.filter(s => !String(s).startsWith('file:')), file, level, at: l.at ?? l.since ?? null };
}

// The lessons a tab lists, in order: by level, files before lessons from runs, by file, then by time (oldest first while they
// wait for review, newest first once kept or retired). The keys step through the same list (core/model.js lessonList).
export const lessonOrder = (lessons, { tab, scope }) => (lessons ?? []).map(lessonRow).filter(l => l.status === tab && lessonIn(l, scope))
  .sort((a, b) => Object.keys(LEVELS).indexOf(a.level) - Object.keys(LEVELS).indexOf(b.level) || (!a.file) - (!b.file) || (a.file ?? '').localeCompare(b.file ?? '') || (tab === 'proposed' ? (a.at ?? 0) - (b.at ?? 0) : (b.at ?? 0) - (a.at ?? 0)));

// Is lesson l under tree node key? Keys: all, level:<id>, dir:<path>, file:<path>, runs (or runs:<level>).
export function lessonIn(l, key = 'all') {
  if (!key || key === 'all') return true;
  if (key === 'runs') return !l.file;
  const i = key.indexOf(':'), k = key.slice(0, i), v = key.slice(i + 1);
  if (k === 'runs') return !l.file && l.level === v;
  if (k === 'level') return l.level === v;
  if (k === 'file') return l.file === v;
  if (k === 'dir') return !!l.file && l.file.startsWith(`${v}/`);
  return true;
}

// The tree, flat and in order: each node { key, label, depth, kind }. Every level shows; folders and files follow the
// paths of the lesson files, so the depth on the page is the depth on disk.
export function lessonTree(list) {
  const out = [];
  for (const lv of Object.keys(LEVELS)) {
    out.push({ key: `level:${lv}`, label: LEVELS[lv], depth: 0, kind: 'level', level: lv });
    const files = [...new Set(list.filter(l => l.level === lv && l.file).map(l => l.file))].sort();
    const seen = new Set();
    for (const f of files) {
      const parts = f.split('/');
      for (let i = 1; i < parts.length; i++) {
        const dir = parts.slice(0, i).join('/');
        if (!seen.has(dir)) { seen.add(dir); out.push({ key: `dir:${dir}`, label: parts[i - 1], depth: i, kind: 'dir' }); }
      }
      out.push({ key: `file:${f}`, label: parts.at(-1).replace(/\.md$/, ''), depth: parts.length, kind: 'file' });
    }
    if (list.some(l => l.level === lv && !l.file)) out.push({ key: lv === 'runbook' ? 'runs' : `runs:${lv}`, label: 'From runs', depth: 1, kind: 'runs' });
  }
  return out;
}

