// The Home page's reads and writes: the engine's one throughput read (GET /api/throughput) with the machines' slots and the usage meters, read when the
// stream says it changed and once when it comes back, never on a timer and never while the page is hidden; the factory's slot buttons, the tabs, and the
// hover that lights a question's work. The page itself is views/home.js, drawn by draw.js from S.home; its data is model/home-data.js.
// ?demo draws sample data, ?slots=18 and ?block=a:b play the queue on other counts and other waits: they change no setting.
import { S, invalidate, asleep } from '../core/store.js';
import { get, optional } from '../core/api.js';
import { send as sendSave } from '../core/save.js';
import { register } from '../core/dispatch.js';
import { KEYS, getJson, setJson } from '../core/persist.js';
import { localSet, withSlots, DEMO, DEMO_PLACES } from '../model/home-data.js';
import { maybeFinished, factsOf } from '../model/expected-extra.js';
import { attachTimescale } from '../ui/timescale.js';

const query = () => new URLSearchParams(globalThis.location?.search ?? '');
const isDemo = () => query().has('demo');
const H = S.home;

// One read of the throughput, the machines' slots (GET /api/cells) and the usage units and API credit (GET /api/meters). H.tp keeps the last good
// answer: a read that fails leaves it, and its `at` keeps counting on the page.
// The start, end, ticket and job of the runs of the last 8 days (newest first, at most 5 pages), for the figure of work the factory filed while judging.
// A read that fails leaves the last one.
const readRuns = async () => {
  try {
    const out = [], from = Date.now() - 8 * 864e5;
    for (let offset = 0, pages = 0; pages++ < 5; offset += 1000) {
      const rows = await optional(`runs?limit=1000&offset=${offset}`);
      if (!Array.isArray(rows)) return out.length ? out : H.runs;
      for (const r of rows) if (r.started >= from) out.push([r.started, r.ended ?? null, r.ticket, r.job]);
      if (rows.length < 1000 || rows.at(-1).started < from) break;
    }
    return out;
  } catch { return H.runs; }
};
// The lines and finish time of each outcome finished in the last 7 days, for the work still expected: each is read once, six at a time. One
// that fails is asked for again on the next read.
const readFinished = async () => {
  const had = H.finished ?? new Map(), want = maybeFinished(S.tickets, Date.now()).filter(id => !had.has(id)), next = new Map(had);
  if (!want.length) return;
  const one = async () => { for (let id; (id = want.pop());) { const t = await get(`tickets/${encodeURIComponent(id)}`).catch(() => null); if (t) next.set(id, factsOf(t)); } };
  await Promise.all(Array.from({ length: 6 }, one));
  if (next.size > had.size) { H.finished = next; invalidate(); }
};
// A new engine sends both figures in the throughput (`selfFiled`, `expected`): Home then reads no run and no ticket. An older engine does not: Home
// reads the runs and the finished outcomes for them, at most once in 10 minutes.
const OLD_EVERY = 10 * 60 * 1000;
let oldAt = 0;
const readOnce = async () => {
  const [tp, c, m] = await Promise.all([optional('throughput').catch(() => H.tp), optional('cells').catch(() => H.cells), optional('meters').catch(() => H.meters)]);
  H.tp = tp; H.meters = m; if (!H.busy) H.cells = c; // a slot change on its way keeps its count on the page until it is answered
  if (tp?.selfFiled && tp?.expected !== undefined) { H.runs = null; invalidate(); return; }
  invalidate();
  if (tp && Date.now() - oldAt >= OLD_EVERY) { oldAt = Date.now(); H.runs = await readRuns(); invalidate(); await readFinished(); }
};
let inflight = null, again = false;
// Read once. A hidden or sleeping page reads nothing: it marks itself stale and reads on its return. A change that comes while a read runs asks for one more.
export function readHome() {
  if (isDemo()) return Promise.resolve();
  if (asleep() || globalThis.document?.hidden) { H.stale = true; return Promise.resolve(); }
  if (inflight) { again = true; return inflight; }
  H.stale = false;
  if (H.tp) { H.reading = true; invalidate(); } // figures are on the page: they stay, a rail sweeps the hero until the read lands (app.css .reading)
  inflight = (async () => { do { again = false; await readOnce(); } while (again); })().finally(() => { inflight = null; H.reading = false; invalidate(); });
  return inflight;
}
// The stream said the board changed (its `throughput` message), or it came back from a drop: read at once on Home, else on the next visit.
export const homeChanged = () => { if (S.r.view !== 'home') { H.stale = true; return Promise.resolve(); } return readHome(); };
// The first draw cannot wait for a change: until the page has its figures, or after it missed one, a draw asks (at most every 5 seconds).
let asked = 0;
H.kick = () => { if ((H.tp && !H.stale) || Date.now() - asked < 5000) return; asked = Date.now(); readHome(); };
// A page hidden reads nothing; it reads once when it is shown again.
globalThis.document?.addEventListener?.('visibilitychange', () => { if (document.hidden) H.stale = true; else if (S.r.view === 'home') readHome(); });

// The refill labels fit the window: a window that crosses the narrow breakpoint draws again.
let narrow = globalThis.innerWidth <= 760;
globalThis.addEventListener?.('resize', () => { const now = globalThis.innerWidth <= 760; if (now !== narrow) { narrow = now; if (S.r.view === 'home') invalidate(); } });

// ---- The slots of each machine ---------------------------------------------------------------------------------------------------
// Each machine's count is its own cell limit. An older engine has no limit for this Mac: it takes the machine total less the other machine's count.
register('mslot', async ({ e, args }) => {
  e.preventDefault(); const [id, raw] = args, n = Number(raw); if (H.busy || !Number.isInteger(n) || n < 0) return;
  if (isDemo()) { const p = DEMO_PLACES.find(x => x.id === id); if (n < p.slots.length) p.slots.pop(); else p.slots.push(null); return invalidate(); }
  const was = H.cells, far = Math.max(0, (S.laneCfg?.cap ?? 0) - localSet(was));
  H.busy = true; H.slotErr = null; H.cells = withSlots(was, id, n); invalidate(); // the new count shows at once; a refusal puts the old one back, with the reason
  try {
    if (id !== 'local' || Number.isInteger(was?.limits?.['local'])) await sendSave('cells/limits', { [id]: n }, 'PUT');
    else { await sendSave('config/slots', { total: n + far, remote: far }, 'PUT'); }
  } catch (err) { H.cells = was; H.slotErr = `Could not change the slots: ${err?.reason ? `${err.message}: ${err.reason}` : String(err?.message ?? err)}`; }
  H.busy = false; invalidate(); await readHome();
});
// A workstream's own slots: the live page sends the app's `lslot` (ctl/lanes.js), the sample data changes in place.
register('dslot', ({ e, args }) => { e.preventDefault(); const s = DEMO.find(x => x.id === args[0]), n = Number(args[1]); if (s) { s.slots = n; s.used = Math.min(s.used, n); } invalidate(); });

// The slot count the pace figure is tried at: in this page only, sent nowhere, back to the slots on now by a click on the count or a reload.
register('ptry', ({ e, args: [n] }) => { e.preventDefault(); const k = Number(n); H.try = n === 'now' ? null : Number.isInteger(k) && k >= 1 ? k : H.try; invalidate(); });

// ---- The tabs, and a question lighting the work it holds -----------------------------------------------------------------------
register('hxtab', ({ e, args: [k] }) => { e.preventDefault(); H.tab = k; invalidate(); });
// Pointing at a question lights every bar it holds; pointing at a slot lights the slots of its workstream and dims the rest.
const light = (e, on) => {
  const doc = globalThis.document, el = e.target.closest?.('[data-ask], .hx-slot[data-ws]'); if (!doc || !el) return;
  const key = el.dataset.ask ? 'ask' : 'ws', id = el.dataset[key];
  for (const x of doc.querySelectorAll(key === 'ask' ? '[data-ask]' : '.hx-slot[data-ws]')) if (x.dataset[key] === id) x.classList.toggle('lit', on);
  if (key === 'ws') el.closest('.hx-panel')?.classList.toggle('dim', on);
};
globalThis.document?.addEventListener('pointerover', e => light(e, true));
globalThis.document?.addEventListener('pointerout', e => light(e, false));

// ---- Zoom, pan and the hour under the pointer ----------------------------------------------------------------------------------
// ui/timescale.js: a pinch zooms the time line, a drag or a sideways scroll moves it, pointing shows the day and hour there. − and + zoom around the middle.
const zoomTo = globalThis.document?.documentElement ? attachTimescale(globalThis.document, invalidate) : () => {};
register('hxzoom', ({ e, args }) => { e.preventDefault(); zoomTo(Number(args[0])); });
// A tap on a proof's line (no hover on a touch screen) opens its card, a second tap closes it; the graph opens from the workstream's name.
globalThis.document?.addEventListener('click', e => {
  const a = e.target.closest?.('.hx-proof'); if (!a || !globalThis.matchMedia?.('(hover: none), (max-width: 760px)').matches) return;
  e.preventDefault(); const was = a.classList.contains('open');
  for (const x of globalThis.document.querySelectorAll('.hx-proof.open')) x.classList.remove('open');
  if (!was) a.classList.add('open');
});
