// Starts the app through its real entry file (web/app.js) in a test DOM over a small fake engine, then puts every global back.
// A test that needs the chat contracts starts the app with this and registers nothing by hand: what the app's start registers is
// what the test has. The app is started once for each test process (the module loads once).
import { readFileSync } from 'node:fs';
import { makeDom } from './dom.mjs';
import { snapshotGlobals } from './globals.mjs';

const routes = {
  tickets: [], runs: [], next: [], questions: [], roles: [], integrations: [], metrics: [], meters: {}, config: { paused: false },
  lanes: { key: 'repo', lanes: [{ id: 'main', values: [], slots: 2, used: 0, mode: 'live', catchAll: true }], pools: [], total: 2, cap: 2 },
  stats: { slots: { used: 0, total: 2 }, paused: false, machine: 'Test Mac' },
  version: { version: '1.0.0' }, cells: { local: [null, null], limits: {} },
};
const fetchFake = async url => {
  const m = String(url).match(/\/api\/([^?]*)/), body = m ? routes[m[1]] : undefined;
  if (body === undefined) return { ok: false, status: 404, json: async () => ({ error: 'no route' }) };
  return { ok: true, status: 200, json: async () => body };
};

let started = null;
// A test that keeps its own DOM gives it as `dom` (already installed): the app binds its one listener per event type on it, and only the globals the start patched are put back.
export function startApp({ dom: given } = {}) {
  return started ??= (async () => {
    const dom = given ?? makeDom(readFileSync(new URL('../../web/index.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/, '').replace(/<link[^>]*>/g, ''));
    const restoreGlobals = snapshotGlobals(), win = dom.window, loc = win.location;
    const restore = given ? () => {} : dom.install();
    Object.assign(loc, { href: 'http://engine.test/', hash: '', search: '', origin: 'http://engine.test', hostname: 'engine.test' });
    const realST = globalThis.setTimeout, realSI = globalThis.setInterval;
    globalThis.setTimeout = (...a) => { const t = realST(...a); t.unref?.(); return t; };
    globalThis.setInterval = (...a) => { const t = realSI(...a); t.unref?.(); return t; };
    const history = { length: 1, pushState(_s, _t, h) { loc.hash = h; }, replaceState(_s, _t, h) { loc.hash = h; }, back() {} };
    Object.assign(globalThis, { history, fetch: fetchFake, addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win), dispatchEvent: win.dispatchEvent.bind(win) });
    try {
      await import('../../web/app.js');
      for (let i = 0; i < 6; i++) { await new Promise(r => realST(r, 5)); dom.flushFrames(3); }
    } finally { restore(); restoreGlobals(); }
  })();
}
