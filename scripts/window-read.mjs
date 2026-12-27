// One reader of a board copy, run in its own process by scripts/window-compare.mjs: it boots the real page (web/app.js) in the
// test DOM over a fake engine that answers from the copy, visits every page, and prints what the window shows as one JSON line:
// { pages, counts, waits, search }. The page's modules hold their state per process, so each reader gets its own.
// node scripts/window-read.mjs <copy.json> <full|short> [--tickets N] [--part i/n]
// With --part, this process draws every n-th page from the i-th (counted from 0); part 0 also reads the counts, waits and search.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { makeDom } from '../tests/helpers/dom.mjs';

const [file, reader = 'full', ...rest] = process.argv.slice(2);
const opt = k => (rest.includes(k) ? rest[rest.indexOf(k) + 1] : undefined);
const maxTickets = Number(opt('--tickets') ?? 200), [part, parts] = (opt('--part') ?? '0/1').split('/').map(Number);
const copy = JSON.parse(readFileSync(file, 'utf8'));
const list = reader === 'short' ? copy.short : copy.tickets;
// A copy may leave its ticket pages in files beside it (`detailsDir`, one file per ticket): a page is read when it is asked for and
// not kept, so a process holds only the tickets its own part draws.
const detail = id => { if (!copy.detailsDir) return copy.details?.[id]; const f = join(copy.detailsDir, `${encodeURIComponent(id)}.json`); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : undefined; };
if (!Array.isArray(list)) throw new Error(`the copy has no ${reader} ticket list`);

// One clock for both readers: the copy's own time, so a time on a page reads the same in each.
const NOW = copy.at;
const RealDate = Date;
globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [NOW])); } static now() { return NOW; } };

// The engine, answered from the copy. A route the copy does not hold answers 404, the same for both readers.
const answer = path => {
  const [p, q = ''] = path.split('?'), qs = new URLSearchParams(q);
  if (p === 'tickets') { const off = Number(qs.get('offset') ?? 0), lim = Number(qs.get('limit') ?? 100); return list.slice(off, off + lim); }
  const one = p.match(/^tickets\/([^/]+)$/);
  if (one) return detail(decodeURIComponent(one[1]));
  if (p === 'metrics') return copy.metrics?.[qs.get('ticket')];
  if (p === 'runs') return copy.runs;
  if (p === 'questions') return copy.questions;
  return { lanes: copy.lanes, next: copy.next, stats: copy.stats, version: copy.version, config: copy.config }[p];
};
let inflight = 0; // reads the page has asked and the engine has not yet answered: a page is read only once none is left
globalThis.fetch = async url => { inflight++; try { return await answerFetch(url); } finally { inflight--; } };
const answerFetch = async url => {
  const m = String(url).match(/\/api\/(.*)$/), body = m ? answer(m[1]) : undefined;
  if (body === undefined) return { ok: false, status: 404, json: async () => ({ error: 'no route' }), text: async () => '' };
  return { ok: true, status: 200, json: async () => structuredClone(body), text: async () => JSON.stringify(body) };
};

const dom = makeDom(readFileSync(new URL('../web/index.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/, '').replace(/<link[^>]*>/g, ''));
dom.install();
const win = dom.window, loc = win.location;
Object.assign(loc, { href: 'http://engine.test/', hash: '', search: '', origin: 'http://engine.test', hostname: 'engine.test' });
const realST = globalThis.setTimeout, realSI = globalThis.setInterval;
// A short wait the page set (a debounce, a settling pause) is a read it has not asked yet: the page is read only once none is left, so how
// busy the Mac is never decides what a page shows.
let pendingTimers = 0;
globalThis.setTimeout = (fn, ms, ...rest) => {
  const short = typeof fn === 'function' && !(ms > 2000);
  if (short) pendingTimers++;
  const t = realST((...x) => { if (t.__short) { t.__short = false; pendingTimers--; } return fn(...x); }, ms, ...rest);
  t.unref?.(); t.__short = short;
  return t;
};
const realClear = globalThis.clearTimeout;
globalThis.clearTimeout = t => { if (t?.__short) { pendingTimers--; t.__short = false; } return realClear(t); };
globalThis.setInterval = (...a) => { const t = realSI(...a); t.unref?.(); return t; };
Object.assign(globalThis, { history: { length: 1, pushState(_s, _t, h) { loc.hash = h; }, replaceState(_s, _t, h) { loc.hash = h; }, back() {} },
  addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win), dispatchEvent: win.dispatchEvent.bind(win) });
const quiet = () => {}; console.warn = quiet; // the page's own warnings are not what the window shows
// The page reads in steps (a read starts the next), so the fixed ticks are followed by more until nothing is in flight and a tick starts none.
const settle = async (n = 6) => {
  for (let i = 0; i < n; i++) { await new Promise(r => realST(r, 2)); dom.flushFrames(3); }
  for (let quiet = 0, i = 0; quiet < 3 && i < 2500; i++) { await new Promise(r => realST(r, 2)); dom.flushFrames(3); quiet = inflight || pendingTimers > 0 ? 0 : quiet + 1; }
};

await import('../web/app.js');
await settle(12);
const { S, flush } = await import('../web/core/store.js');
const { viewModel } = await import('../web/core/vm.js');
const { railOrder } = await import('../web/core/model.js');
const { cellOf } = await import('../web/model/cells.js');
const { KEYS, session, local } = await import('../web/core/persist.js');
const remove = (k, st) => { try { st.removeItem(k); } catch { /* a blocked store */ } };

const $ = id => dom.document.getElementById(id);
// The order of a tag's attributes follows how the node was made (drawn fresh, or patched in place), which says nothing of what is shown:
// each tag's attributes are sorted, so two windows that draw the same page read the same.
const sortAttrs = html => html.replace(/<([a-zA-Z][\w:-]*)((?:\s+[^\s=>\/]+(?:="[^"]*")?)+)(\s*\/?)>/g, (m, tag, attrs, end) => `<${tag} ${(attrs.match(/[^\s=]+(?:="[^"]*")?/g) ?? []).sort().join(' ')}${end}>`);
const shown = () => sortAttrs([$('tabs')?.innerHTML ?? '', $('slots')?.textContent ?? '', $('main')?.innerHTML ?? ''].join('\n'));
const visit = async hash => {
  S.tabRoutes = undefined; S.lastOut = undefined; for (const st of [session(), local()]) { remove(KEYS.tabRoutes, st); remove(KEYS.route, st); } // what the tabs remember of an earlier page is not part of this one: a page reads the same whatever was visited before it
  loc.hash = hash; win.dispatchEvent(new win.Event('hashchange'));
  await settle(3); flush?.(); await settle(1);
  return shown();
};

// Every page: Home, Needs you and each question, the graph and each work stream, each outcome's pane and tabs, Settings, and the
// ticket pages (every open ticket and every closed one, up to the cap, closed ones first since they are what a light read changes).
const vm0 = viewModel(), outs = vm0.outs ?? [], tv = vm0.tv ?? [];
const closed = t => t.stage === 'done' || t.stage === 'stopped';
const hashes = ['#/home', '#/needs', ...vm0.asks.map(a => `#/needs/${encodeURIComponent(a.t.id)}`), '#/graph',
  ...(S.laneCfg?.lanes ?? []).map(l => `#/graph/@${encodeURIComponent(l.id)}`),
  ...outs.flatMap(o => ['overview', 'tickets', 'plan', 'activity'].map(tab => `#/outcomes/${encodeURIComponent(o.id)}${tab === 'overview' ? '' : `/${tab}`}`)),
  '#/setup',
  ...[...tv.filter(closed), ...tv.filter(t => !closed(t))].slice(0, maxTickets).map(t => `#/ticket/${encodeURIComponent(t.id)}`)];
const pages = {}; // in the order of `hashes`, so the first difference is the first page that differs
const only = opt('--only')?.split(',').map(decodeURIComponent); // a trial of a few pages: `--only '#/outcomes/X,#/home'`
const upto = opt('--upto'); if (upto) hashes.splice(hashes.indexOf(upto) + 1); // a trial of every page up to this one, in the same order
for (const h of hashes.filter((h, i) => (only ? only.includes(h) : i % parts === part))) pages[h] = await visit(h);

// The counts, waits and search results, read from the same view model the pages draw from (by part 0 only).
if (part !== 0) process.stdout.write(JSON.stringify({ reader, order: hashes, pages }) + '\n', () => process.exit(0));
else {
await visit('#/home');
const vm = viewModel();
const kidCells = o => o.kids.reduce((m, k) => { const c = cellOf(k, vm.ctx); m[c] = (m[c] ?? 0) + 1; return m; }, {});
const nums = o => Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === 'number' || typeof v === 'boolean'));
const counts = { needs: vm.needsN, asks: vm.asks.length, outcomes: (vm.outs ?? []).length, slots: vm.slots ?? null,
  byOutcome: Object.fromEntries((vm.outs ?? []).map(o => [o.id, { kids: o.kids.length, cells: kidCells(o), ...nums(o) }])) };
const open = new Set((vm.tv ?? []).filter(t => !closed(t)).map(t => t.id));
const waits = Object.fromEntries((vm.tv ?? []).map(t => [t.id, { stage: t.stage, cell: cellOf(t, vm.ctx), waitsOn: (t.blockers ?? []).filter(b => open.has(b)).sort(), why: vm.why?.[t.id] ?? null }]));
// Search: the graph's Find and the rail's search, for each ticket's id and each word of its title (the same queries for both readers).
const words = [...new Set(list.flatMap(t => [t.id, ...String(t.title ?? '').toLowerCase().split(/\W+/).filter(w => w.length > 3)]))].sort().slice(0, 200);
const search = {};
for (const q of words) {
  S.gfind = q;
  search[q] = { find: viewModel().hits.map?.(h => h.id ?? h.t?.id ?? h) ?? viewModel().hits, rail: railOrder(vm.outs ?? [], { q, showDone: true, sel: null }) };
}
S.gfind = null;
process.stdout.write(JSON.stringify({ reader, order: hashes, pages, counts, waits, search, rss: process.resourceUsage().maxRSS * 1024 }) + '\n', () => process.exit(0)); // exit once the pipe holds it all
}
