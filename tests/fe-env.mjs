// A small fake page environment for the controller tests: an address and history, a fake engine behind fetch, and a frame queue.
// (Not a test file: the tests import it.)
import { configure, missing } from '../web/core/api.js';
import { S, makeState, flush, resetDraw } from '../web/core/store.js';
import { ticketRow } from './helpers/rows.mjs';

// routes: { 'GET tickets/X': json | (body, path) => json | { status, json } }
// A test file that covers the Outcomes page itself (only the tour still shows it) calls this once.
let outcomesPage = false;
export const keepOutcomesPage = () => { outcomesPage = true; S.outcomesPage = true; };

export function makeEnv(routes = {}) {
  resetDraw();
  const calls = [], frames = [];
  const loc = { hash: '', search: '', origin: 'http://engine.test', hostname: 'engine.test' };
  const hist = { length: 1, pushed: [], replaced: [],
    pushState(_s, _t, h) { loc.hash = h; hist.length++; hist.pushed.push(h); },
    replaceState(_s, _t, h) { loc.hash = h; hist.replaced.push(h); },
    back() { hist.wentBack = true; } };
  globalThis.location = loc; globalThis.history = hist;
  globalThis.requestAnimationFrame = f => { frames.push(f); return frames.length; };
  const fetchFake = async (url, init = {}) => {
    const path = String(url).replace(/^.*?\/api\//, ''), method = init.method ?? 'GET';
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body; // a file goes as its own bytes
    calls.push({ method, path, body, ...(new Headers(init.headers ?? {}).get('idempotency-key') ? { key: new Headers(init.headers).get('idempotency-key') } : {}), ...(typeof init.body === 'string' ? {} : { type: new Headers(init.headers ?? {}).get('content-type') }) }); // a file's type is its header
    const h = routes[`${method} ${path}`] ?? routes[`${method} ${path.split('?')[0]}`];
    if (h === undefined) return { ok: false, status: 404, json: async () => ({ error: 'no route' }) };
    const r = typeof h === 'function' ? await h(body, path) : h;
    if (r instanceof Error) throw r;
    const res = r && typeof r === 'object' && 'status' in r && ('json' in r || 'stream' in r) ? r : { status: 200, json: r };
    // stream: the chunks of a streamed body (strings), read through getReader like a real response
    const chunks = (res.stream ?? []).map(c => new TextEncoder().encode(c));
    return { ok: res.status < 400, status: res.status, json: async () => res.json, text: async () => String(res.json), body: { getReader: () => ({ read: async () => (chunks.length ? { value: chunks.shift(), done: false } : { done: true }) }) } };
  };
  configure({ base: '', token: '', fetch: fetchFake });
  Object.assign(S, makeState()); S.outcomesPage = outcomesPage; missing.clear();
  return {
    calls, loc, hist, routes,
    // Run the queued animation frames (and the draw they hold) until none is left.
    frame() { for (let i = 0; i < 20 && frames.length; i++) frames.splice(0).forEach(f => f()); },
    sent: (method, pattern) => calls.filter(c => c.method === method && pattern.test(c.path)),
    setRoute(r, hash = '') { S.r = { view: 'outcomes', id: null, tab: 'overview', ticket: null, ...r }; loc.hash = hash; },
    flush,
  };
}
export const Qe = (round, body = {}) => ({ kind: 'question', round, at: round, body: { text: 'Which?', choices: [{ label: 'Yes' }, { label: 'No' }], ...body } });
// A fake click event: `target` answers closest() with the elements the test names.
export const clickOn = (match = {}, extra = {}) => ({ target: { closest: sel => match[sel] ?? null, id: '', ...extra }, preventDefault() { this.prevented = true; }, stopPropagation() {} });

// The routes of an engine that holds these tickets (and each one's read); the full read and the ticket reads need nothing else.
export const engineRoutes = ({ tickets = [], details = {}, questions = [], extra = {} } = {}) => ({
  'GET tickets?limit=500&offset=0': tickets, 'GET tickets?limit=500&offset=0&closed=short': tickets, 'GET lanes': [], 'GET next': [], 'GET runs?limit=500': [], 'GET stats': {}, 'GET version': { version: '1.0.0' },
  'GET questions?state=open&limit=1000': questions,
  ...Object.fromEntries(Object.entries(details).map(([id, d]) => [`GET tickets/${encodeURIComponent(id)}`, d])),
  ...extra,
});
// A promise whose end the test holds: for a read that is answered later than another.
export const later = () => { let resolve; const p = new Promise(r => { resolve = r; }); return { p, resolve }; };
export { ticketRow as T };
