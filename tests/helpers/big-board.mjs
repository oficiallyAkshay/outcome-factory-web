// A made-up board of 6,400 tickets booted in the page over a fake engine, with a clock for each page click (shared by the draw-speed tests).
import { readFileSync } from 'node:fs';
import { makeDom } from './dom.mjs';
import { snapshotGlobals } from './globals.mjs';
import { boardRow } from './rows.mjs';

export const OUTCOMES = 80, KIDS = 79; // 80 outcomes of 79 tickets each: 6,400 tickets in all
const NOW = Date.now(), H = 36e5, STAGES = ['done', 'done', 'done', 'ready', 'running', 'waiting', 'stopped'];
// No intent: the budgets of the tests that read this board were set on rows without it (an open intent adds planning work per row).
const tk = (id, extra = {}) => boardRow(id, { updated: NOW - H, intent: undefined, ...extra });

export function bigBoard() {
  const tickets = [], questions = [];
  for (let o = 0; o < OUTCOMES; o++) {
    const oid = `OF-${o * 100 + 1}`;
    tickets.push(tk(oid, { title: `Outcome ${o}`, job: 'outcome', stage: o % 4 ? 'running' : 'ready', lane: o % 2 ? 'main' : 'side', body: 'Done when\n- [x] One\n- [ ] Two\n' }));
    for (let k = 0; k < KIDS; k++) {
      const id = `OF-${o * 100 + 2 + k}`, stage = STAGES[(o + k) % STAGES.length];
      tickets.push(tk(id, { parent: oid, stage, title: `Step ${k} of ${o}`, lane: o % 2 ? 'main' : 'side', blockers: k ? [`OF-${o * 100 + 1 + k}`] : [], updated: NOW - (k + 1) * H }));
      if (stage === 'waiting') questions.push({ ticket: id, round: 1, at: NOW - k * 6e4, text: 'Which look?', choices: [{ label: 'Light' }, { label: 'Dark' }] });
    }
  }
  const runs = tickets.filter(t => t.stage === 'running').slice(0, 40).map((t, i) => ({ id: `r${i}`, ticket: t.id, state: 'running', started: NOW - 3e5, job: 'build' }));
  const routes = {
    tickets,
    lanes: { key: 'repo', lanes: [{ id: 'main', values: [], slots: 2, used: 1, mode: 'live', catchAll: true }, { id: 'side', values: [], slots: 1, used: 0, mode: 'live' }], pools: [], total: 3, cap: 3 },
    next: tickets.filter(t => t.stage === 'ready').slice(0, 20).map(t => ({ id: t.id })),
    runs, stats: { slots: { used: 1, total: 3 }, paused: false, machine: 'Test Mac', claim_to_done: { last5: { ms: [1, 2, 3], avg_ms: 6e5 } } },
    questions, version: { version: '1.0.0' }, config: { paused: false }, cells: { local: [null, null], limits: {} }, meters: {}, roles: [], integrations: [], metrics: [],
  };
  return { tickets, routes, questions };
}

// Boots the page. Returns { go(hash) -> ms from the address change to the settled page, html(), row(rowObj), stop() }.
export async function bootBig(board = bigBoard(), { frozen = false } = {}) {
  const dom = makeDom(readFileSync(new URL('../../web/index.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/, '').replace(/<link[^>]*>/g, ''));
  const restoreGlobals = snapshotGlobals(), restore = dom.install(), win = dom.window, loc = win.location;
  Object.assign(loc, { href: 'http://engine.test/', hash: '', search: '', origin: 'http://engine.test', hostname: 'engine.test' });
  const errors = [], realST = globalThis.setTimeout, realSI = globalThis.setInterval, saved = { error: console.error, warn: console.warn, fetch: globalThis.fetch };
  console.error = (...a) => errors.push(a.join(' ')); console.warn = (...a) => errors.push(a.join(' '));
  let stopped = false; // a page timer still armed when the page stops does nothing: its document is gone
  const quiet = f => (...a) => (stopped ? undefined : f(...a));
  globalThis.setTimeout = (f, ...a) => { const t = realST(quiet(f), ...a); t.unref?.(); return t; };
  globalThis.setInterval = (f, ...a) => { const t = realSI(quiet(f), ...a); t.unref?.(); return t; };
  const history = { length: 1, pushState(_s, _t, h) { loc.hash = h; }, replaceState(_s, _t, h) { loc.hash = h; }, back() {} };
  let held = []; // answers held while the engine is frozen: release() sends them
  const fetchFake = async url => {
    if (frozen) return new Promise(res => held.push(() => res(fetchFake(url)))); // an engine that does not answer until released
    const m = String(url).match(/\/api\/([^?]*)/), off = Number(String(url).match(/offset=(\d+)/)?.[1] ?? 0);
    const body = !m ? undefined : m[1] === 'tickets' ? board.tickets.slice(off, off + 500) : board.routes[m[1]] ?? (m[1].startsWith('tickets/') ? board.tickets.find(t => t.id === m[1].slice(8)) : undefined);
    return body === undefined ? { ok: false, status: 404, json: async () => ({ error: 'no route' }) } : { ok: true, status: 200, json: async () => body };
  };
  Object.assign(globalThis, { history, fetch: fetchFake, addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win), dispatchEvent: win.dispatchEvent.bind(win) });
  win.addEventListener('error', e => errors.push(String(e.message)));
  const settle = async () => { for (let i = 0; i < 8; i++) { await new Promise(r => realST(r, 1)); dom.flushFrames(3); } };
  await import('../../web/app.js');
  await settle();
  const main = () => dom.document.getElementById('main');
  const go = async hash => {
    const t0 = performance.now();
    loc.hash = hash; win.dispatchEvent(new win.Event('hashchange'));
    for (let i = 0; i < 40; i++) { await new Promise(r => realST(r, 0)); dom.flushFrames(3); if (!dom.flushFrames(1)) break; }
    return performance.now() - t0;
  };
  const release = () => { frozen = false; const h = held; held = []; h.forEach(f => f()); };
  return { dom, go, release, freeze: () => { frozen = true; }, html: () => main().innerHTML, errors, stop() { stopped = true; console.error = saved.error; console.warn = saved.warn; globalThis.setTimeout = realST; globalThis.setInterval = realSI; restore(); restoreGlobals(); } };
}
