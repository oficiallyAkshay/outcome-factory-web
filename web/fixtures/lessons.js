// A stand-in for the engine's lesson store, for review until the engine serves /api/lessons.
// The page installs it with { fallback: true }: the engine answers first, and only an engine without the route
// (404 or 405) gets these rows, each marked sample: true so the page labels them a preview.
// With ?fixture=lessons the rows are used even when the engine has the route.
// GET /api/lessons and POST /api/lessons/:id are answered here, in memory,
// in the engine's shape { id, text, scope, status, sources: [runId | 'file:<path>'], at }, plus level files and a history
// the engine does not send yet, so the page shows the tree and the history in review. Every other call goes to the engine.
// Sources are real run ids read from the engine, so each one opens its real ticket.
import { currentFetch, useFetch } from '../core/api.js';

const H = 36e5, D = 864e5;
// [status, scope, text, runs, age, file (null: from runs), age when kept or retired]
const ROWS = [
  ['proposed', 'all', 'Ask before a change that costs money, even when the ticket says to go ahead', 2, 9 * H, 'you/limits.md'],
  ['kept', 'all', 'Say which numbers were measured and which were worked out', 6, 26 * D, 'you/limits.md', 12 * D],
  ['kept', 'all', 'Answer with the outcome first; leave out how the work was done', 4, 24 * D, 'you/replies.md', 18 * D],
  ['proposed', 'all', 'Use one name for one thing in every reply', 1, 3 * D, 'you/replies.md'],
  ['kept', 'board', 'Show a change that is meant to look different before it merges', 5, 28 * D, 'reviews/taste.md', 20 * D],
  ['proposed', 'board', 'Say each fact once on a page: in a word or in a shape, not both', 3, 20 * H, 'reviews/taste.md'],
  ['kept', 'board', 'A page shows no text that explains the page', 2, 6 * D, 'reviews/taste.md', 4 * D],
  ['retired', 'board', 'Use cards for every list on the home page', 1, 27 * D, 'reviews/taste.md', 2 * D],
  ['kept', 'board', 'A ticket that waits on another names it in its blockers, not only in its text', 2, 16 * D, 'reviews/rulings.md', 8 * D],
  ['proposed', 'board', 'Split a ticket that touches more than three screens into one ticket per screen', 4, 26 * H, 'runbooks/build.md'],
  ['kept', 'repo', 'Keep a failing test in place and fix the code; never edit the test to get green', 3, 29 * D, 'runbooks/build.md', 22 * D],
  ['kept', 'board', 'Arm the merge through the gate check; never merge by hand', 2, 21 * D, 'runbooks/build.md', 14 * D],
  ['proposed', 'board', 'When a check fails twice on the same test, read the test before changing the code again', 3, 2 * H, 'runbooks/sections/testing.md'],
  ['proposed', 'repo', 'Run the page tests from a folder path with no space; a space breaks the tests that read their own path', 1, 5 * H, 'runbooks/sections/testing.md'],
  ['kept', 'repo', 'Run only the tests of the files a change touches before a push', 2, 11 * D, 'runbooks/sections/testing.md', 7 * D],
  ['kept', 'board', 'File a failure as a ticket, not as a message', 3, 19 * D, 'runbooks/triage.md', 10 * D],
  ['retired', 'board', 'Hold a ticket when the GitHub rate limit is low instead of failing it', 2, 25 * D, 'runbooks/triage.md', 15 * D],
  ['proposed', 'repo', 'Restart the engine service after a code change, or the page reads the old routes', 1, 2 * D, null],
  ['kept', 'repo', 'Rebase and push in two steps, and check that no rebase is in progress between them', 2, 13 * D, null, 9 * D],
  ['retired', 'repo', 'Build the Mac app before every page change', 1, 22 * D, null, 5 * D],
];
export function installLessonsFixture(api = '', { fallback = false } = {}) {
  const real = currentFetch();
  let rows = null;
  const make = async () => {
    const runs = await real(`${api}/api/runs?limit=60`).then(r => (r.ok ? r.json() : [])).catch(() => []);
    const ids = runs.map(r => r.id);
    let k = 0;
    const now = Date.now();
    return ROWS.map(([status, scope, text, n, age, file, moved], i) => ({ id: `les-${i + 1}`, text, scope, status, sample: true, at: now - age,
      sources: [...(file ? [`file:${file}`] : []), ...Array.from({ length: Math.min(n, ids.length) }, () => ids[k++ % ids.length])],
      history: [{ at: now - age, status: 'proposed' }, ...(moved ? [{ at: now - moved, status }] : [])] }));
  };
  const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
  useFetch(async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url, globalThis.location?.href ?? 'http://localhost/');
    const m = /^\/api\/lessons(?:\/([^/]+))?$/.exec(url.pathname);
    if (!m) return real(input, init);
    if (fallback) { const r = await real(input, init); if (r.status !== 404 && r.status !== 405) return r; }
    rows ??= await make();
    const method = (init?.method ?? 'GET').toUpperCase();
    if (method === 'GET' && !m[1]) {
      const scope = url.searchParams.get('scope'), status = url.searchParams.get('status');
      return json(rows.filter(r => (!scope || scope === 'all' || r.scope === scope) && (!status || r.status === status)));
    }
    if (method === 'POST' && m[1]) {
      const r = rows.find(x => x.id === decodeURIComponent(m[1])); if (!r) return json({ error: 'not found' }, 404);
      const b = JSON.parse(init.body ?? '{}');
      if (['proposed', 'kept', 'retired'].includes(b.status) && b.status !== r.status) { r.status = b.status; r.history = [...(r.history ?? []), { at: Date.now(), status: b.status }]; }
      if (typeof b.text === 'string' && b.text.trim()) r.text = b.text.trim();
      return json(r);
    }
    return json({ error: 'method not allowed' }, 405);
  });
}
