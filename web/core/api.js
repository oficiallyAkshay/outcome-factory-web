// Every call to the engine, in one place: get, post, optional, allTickets, the token and the planner stream.
// It touches no page state and no DOM (it reads the page's own address and the token meta tag once, when first asked).
// `configure` lets a test give its own base, token and fetch.

import { timeCall, flushTimes, startTimes, now, pause } from './times.js';
import { READ_RETRY_MIN_MS, READ_RETRY_MAX_MS, READ_RETRY_LIMIT_MS } from './timing.js';
import * as away from './away.js';

let cfg = { base: undefined, token: undefined, fetch: undefined, retryReads: false };
export const configure = (o = {}) => { cfg = { ...cfg, ...o }; };

// The engine's address: ?api=<url> on the page, else the page's own origin ('').
export const base = () => (cfg.base ??= new URLSearchParams(globalThis.location?.search ?? '').get('api') ?? '');
// The engine puts its token in the page it serves (<meta name="of-token">). The Mac app's page has none; the app adds the token
// to every call it forwards. Without a token the header is left out.
export const token = () => (cfg.token ??= globalThis.document?.querySelector?.('meta[name="of-token"]')?.content ?? '');
const auth = (h = {}) => (token() ? { ...h, authorization: `Bearer ${token()}` } : h);
const doFetch = (url, init) => (cfg.fetch ?? globalThis.fetch)(url, init);
// An engine makes a new token each time it starts, so after a restart a page it served gets 401 on every call. Such a page reads its
// token again from the page the engine serves now, and makes the call once more. The Mac app's page has no token tag: never here.
async function renewed(r, used) {
  if (r.status !== 401 || base() || !globalThis.document?.querySelector?.('meta[name="of-token"]')) return false;
  if (token() !== used) return true; // another call read the new token while this one was on its way
  try {
    const page = await (await doFetch(`${globalThis.location?.pathname || '/'}`, { cache: 'no-store' })).text();
    const t = /<meta name="of-token" content="([^"]+)"/.exec(page)?.[1];
    if (!t || t === used) return false;
    cfg.token = t; return true;
  } catch { return false; }
}
const call = async (url, init) => { const used = token(), r = await doFetch(url, init()); return (await renewed(r, used)) ? doFetch(url, init()) : r; };
// The demo and the lessons fixture stand in for the engine here, never on globalThis.fetch (M13): they read the fetch in use and give
// back one that wraps it.
// A call from a part that builds its own request (the question chat): the token is read when the call is made, so a page whose engine
// restarted sends the new one, and a 401 reads it again and sends once more.
export const authedFetch = (url, init = {}) => call(url, () => ({ ...init, headers: auth(init.headers) }));
// A save that builds its own request (a chat action, a chat press) is a save like any other: timed from the ask to the answer, a refusal is ok false,
// and a call that throws is a row too. `url` holds `/api/<route>`; the row names the route with its ids as {id}.
export async function savedFetch(url, init = {}) {
  const method = (init.method ?? 'POST').toUpperCase(), path = String(url).replace(/^.*?\/api\//, '');
  const done = timeCall(method, path);
  try {
    const r = await authedFetch(url, init);
    done(r.ok ? undefined : { error: new Error(`HTTP ${r.status}`), status: r.status });
    return r;
  } catch (e) { done({ error: e, status: e?.status }); throw e; }
}
export const currentFetch = () => cfg.fetch ?? globalThis.fetch.bind(globalThis);
export const useFetch = f => { cfg = { ...cfg, fetch: f }; };

// What an engine error answer says it is (its `error` field), cut short; null when the answer holds none.
const errorReason = async r => { try { const e = (await r.json())?.error; return typeof e === 'string' && e.trim() ? e.trim().slice(0, 200) : null; } catch { return null; } };
// Time one call from the ask to the full answer (core/times.js): a thrown error with a status is the engine answering.
async function timed(method, path, run, opts) {
  const done = timeCall(method, path, opts);
  try { const r = await run(); done(); return r; } catch (e) { done({ error: e, status: e?.status }); throw e; }
}
// An engine that does not answer (no answer, 502, 503, 504) is away or restarting: the read is asked again, the waits doubling, and its time
// runs from the first ask. Only the app's own page turns this on (`retryReads`); the span goes to core/away.js.
const gone = e => e?.name !== 'AbortError' && (e?.status == null || e.status === 502 || e.status === 503 || e.status === 504);
// `answered.n` counts the reads the engine has answered: a first read that is long because the board is big is still an engine that answers.
export const answered = { n: 0 };
async function asking(path) {
  const t0 = now();
  for (let n = 0; ; n++) {
    try { const r = await read(path); answered.n++; away.settled(true, now() - t0); return r; } catch (e) {
      if (!gone(e)) throw e;
      away.refused();
      if (!cfg.retryReads || now() - t0 >= READ_RETRY_LIMIT_MS) { away.settled(false, now() - t0); throw e; }
      await pause(Math.min(READ_RETRY_MAX_MS, READ_RETRY_MIN_MS * 2 ** n));
    }
  }
}
// `get.reads` counts every read asked of the engine so far (ctl/sleep.js counts what a hidden window reads)
export const get = Object.assign((path, opts) => { get.reads++; return timed('GET', path, () => asking(path), opts); }, { reads: 0 });
async function read(path) {
  const r = await call(`${base()}/api/${path}`, () => ({ cache: 'no-store', headers: auth() }));
  if (!r.ok) throw Object.assign(new Error(`${path}: HTTP ${r.status}`), { status: r.status, reason: await errorReason(r) });
  return r.json();
}
// A stored file's text (a question's report).
export const getText = path => timed('GET', path, () => readText(path));
async function readText(path) {
  const r = await doFetch(`${base()}/api/${path}`, { headers: auth() });
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
  return r.text();
}
// The data generation (M14): it moves when a write starts or ends, and when a fresher read is merged in. A full read that began under an
// older generation is stale (it may hold the data from before the write), so load() drops it and reads again.
let gen = 0;
export const dataGen = () => gen;
export const bumpData = () => { gen++; };
// `key`: the save's one idempotency-key, the same each time the save is sent again (core/save.js); the engine stores a key once.
export const post = (path, body, method = 'POST', { key, since } = {}) => timed(method, path, () => write(path, body, method, key), { since });
async function write(path, body, method, key) {
  gen++;
  try {
    const r = await call(`${base()}/api/${path}`, () => ({ method, headers: auth({ 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) }), body: JSON.stringify(body) }));
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error ?? `HTTP ${r.status}`), { status: r.status, code: j.code, details: j.details, answer: j });
    return j;
  } finally { gen++; }
}

// The timing rows go to the engine in one write; the engine answering is the only thing that drops them from the window's storage.
// A refused batch is told apart from an engine that is away: its status and reason go to the sender, which drops only the refused row.
async function postRows(rows) {
  try {
    const r = await call(`${base()}/api/window-times`, () => ({ method: 'POST', headers: auth({ 'content-type': 'application/json' }), body: JSON.stringify({ rows }) }));
    return r.ok ? { ok: true } : { ok: false, status: r.status, reason: await errorReason(r) };
  } catch { return { ok: false }; }
}
export const sendTimes = () => flushTimes(postRows);
export const startSendingTimes = () => startTimes(postRows);

// A file's own bytes (an attachment), its type in the header, the name in the path's query. A File or Blob goes as its bytes in an
// ArrayBuffer: the Mac app's page loads through its own scheme handler, and WebKit gives that handler no body for a Blob (the engine got 0 bytes).
export const postFile = (path, data, type) => timed('POST', path, () => writeFile(path, data, type));
async function writeFile(path, data, type = 'application/octet-stream') {
  gen++;
  try {
    const body = typeof data?.arrayBuffer === 'function' ? await data.arrayBuffer() : data;
    const r = await call(`${base()}/api/${path}`, () => ({ method: 'POST', headers: auth({ 'content-type': type }), body }));
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error ?? `HTTP ${r.status}`), { status: r.status, code: j.code });
    return j;
  } finally { gen++; }
}

// A route the engine may not have yet: a 404 or 405 answers null and is not asked again, until the engine's version changes
// (an upgrade may bring the route) or the page reloads. The set is shown in the bar (view.missingHtml). A 404 on one ticket's own
// read (tickets/<id>/...) is a ticket that does not exist, an old link: it answers null and marks no route missing; a 405 there does.
export const missing = new Set();
export async function optional(path, opts) {
  const key = path.split('?')[0];
  if (missing.has(key)) return null;
  try { return await get(path, opts); } catch (e) {
    if (e.status !== 404 && e.status !== 405) throw e;
    if (e.status === 405 || !/^tickets\/[^/]+\//.test(key)) missing.add(key);
    return null;
  }
}
// The engine's version as last read (null: an engine older than the version route). A different one forgets what was missing.
let engineKey;
export function noteEngine(version) {
  const key = JSON.stringify(version ?? null), changed = engineKey !== undefined && engineKey !== key;
  engineKey = key;
  if (changed) missing.clear();
  return changed;
}

// Every ticket, a page at a time: an engine caps one read (500 by default), and a cut list drops questions.
// The list stops at 20,000 rows; `cut` is true when a full page ended it, so the page can say the list is not whole.
export async function allTickets({ short = false } = {}) {
  const PAGES_AT_ONCE = 4;
  const out = [];
  Object.defineProperty(out, 'cut', { value: false, writable: true }); // not enumerable: the list still reads as a plain array
  const read = off => get(`tickets?limit=500&offset=${off}${short ? '&closed=short' : ''}`);
  // The pages are read PAGES_AT_ONCE together, not one after another: 19 pages in a row took 1.7 s on a board of 9,000 tickets. The rows join in
  // order, and the list ends at the first page that is not full (a page read past the end is empty).
  for (let off = 0; off < 20000;) {
    const offs = []; for (let o = off; o < 20000 && offs.length < (off === 0 ? 1 : PAGES_AT_ONCE); o += 500) offs.push(o); // the first page alone: a small board asks for no more
    const pages = await Promise.allSettled(offs.map(read)); // a page past the end is no loss: its answer is dropped, an error too
    for (const r of pages) { if (r.status === 'rejected') throw r.reason; out.push(...r.value); if (r.value.length < 500) return out; }
    off = offs[offs.length - 1] + 500;
    if (off >= 20000) out.cut = true;
  }
  return out;
}

// The planner's stream: the raw response, for uistream.readStream.
export const plannerStream = body => doFetch(`${base()}/api/planner/stream`, { method: 'POST', headers: auth({ 'content-type': 'application/json' }), body: JSON.stringify(body) });
// The live stream's address, with the token in the query (an EventSource cannot send a header).
export const streamUrl = () => `${base()}/api/stream${token() ? `?token=${encodeURIComponent(token())}` : ''}`;

// Errors read one way: "Could not <verb>: <reason>."
export const fail = (verb, err) => `Could not ${verb}: ${String(err.message ?? err).replace(/[.\s]+$/, '')}.`;
// A 401 is a token the engine refuses; `owner_only` is its refusal of a token that opens no owner route, said in its own words.
export const writeErr = err => (err.status === 401 && err.code !== 'owner_only' ? 'Could not send: Outcome Factory needs a token for writes.' : fail('send', err));
// The engine does not have the route (an older one): 404, or 405 for a route that only takes other methods.
export const noRoute = err => err?.status === 404 || err?.status === 405;
