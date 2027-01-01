import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { get, post, optional, getText, postFile, configure, sendTimes } from '../web/core/api.js';
import { configureTimes, heldRows, clearRows, clicked, drawn, LEFT_OUT, leftOut, routeOf, flushTimes, sendFaults, cleanRow } from '../web/core/times.js';
import { send, retryNow, closeWindow } from '../web/core/save.js';
import { savedFetch } from '../web/core/saved.js';
import { scan } from '../scripts/api-routes.mjs';

// A clock the test moves, a store that is a map, a fetch that answers after the clock has moved by `took`.
function rig({ took = {}, status = {}, fail = {} } = {}) {
  let t = 1000; const mem = new Map(), sent = []; let hidden = false; const rafs = [];
  configureTimes({ now: () => t, wall: () => 5, hidden: () => hidden, after: () => ({ unref() {} }), raf: f => rafs.push(f), store: () => ({ getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) }) });
  clearRows();
  const calls = [];
  configure({ base: '', token: '', fetch: async (url, init = {}) => {
    const path = String(url).replace(/^.*?\/api\//, ''); calls.push(path);
    for (const [p, ms] of Object.entries(took)) if (path.startsWith(p)) t += ms;
    for (const [p, e] of Object.entries(fail)) if (path.startsWith(p)) throw e;
    const st = Object.entries(status).find(([p]) => path.startsWith(p))?.[1] ?? 200;
    if (path.startsWith('window-times')) { sent.push(JSON.parse(init.body)); return { ok: !fail.__down, status: 200, json: async () => ({}) }; }
    return { ok: st < 400, status: st, json: async () => ({ error: 'no' }), text: async () => 'x' };
  } });
  return { rows: () => heldRows().map(({ kind, what, ms, ok }) => ({ kind, what, ms, ok })), sent, calls, hide: v => { hidden = v; }, tick: ms => { t += ms; }, frames: () => rafs.splice(0).forEach(f => f()) };
}

test('a slow fake engine gives one row for each read, save and click, with the right kind and time', async () => {
  const r = rig({ took: { 'tickets?': 250, 'config': 400, 'meters': 30 } });
  await get('tickets?limit=500');
  await post('config', { paused: true });
  await optional('meters', { poll: true });
  await optional('meters');
  clicked(); r.tick(120); drawn({ view: 'home' }); r.frames();
  assert.deepEqual(r.rows(), [
    { kind: 'read', what: 'GET tickets', ms: 250, ok: true },
    { kind: 'save', what: 'POST config', ms: 400, ok: true },
    { kind: 'poll', what: 'GET meters', ms: 30, ok: true },
    { kind: 'read', what: 'GET meters', ms: 30, ok: true },
    { kind: 'draw', what: 'page/home', ms: 120, ok: true },
  ]);
});

test('a click row holds exactly at, kind, ms, jobs, ok and what, with the jobs running when the click was made', async () => {
  const r = rig(); let running = 3;
  configureTimes({ jobs: () => running });
  clicked(); running = 7; r.tick(90); drawn({ view: 'home' }); r.frames();
  await get('stats');
  const [draw, read] = heldRows();
  assert.deepEqual(Object.keys(draw).sort(), ['at', 'jobs', 'kind', 'ms', 'ok', 'what']);
  assert.deepEqual({ ...draw }, { at: 5, kind: 'draw', ms: 90, jobs: 3, ok: true, what: 'page/home' });
  assert.equal(read.jobs, 7, 'a read counts the jobs running when it ends');
  configureTimes({ jobs: () => { throw new Error('no count'); } });
  clicked(); r.tick(10); drawn({ view: 'home' }); r.frames();
  assert.equal(heldRows().at(-1).jobs, 0, 'a count that fails never blocks a click');
  configureTimes({ jobs: () => 0 });
});

test('a send the engine refuses or loses never throws and keeps the rows', async () => {
  const r = rig({ fail: { __down: true } });
  clicked(); r.tick(10); drawn({ view: 'home' }); r.frames();
  assert.equal(await sendTimes(), false);
  assert.equal(r.rows().length, 1);
});

test('a read that rightly says no is ok; a refused save and a server error are not; ids are never kept in a route', async () => {
  const r = rig({ status: { 'tickets/OF-9/why': 404, 'config': 409, 'stats': 500 } });
  await optional('tickets/OF-9/why'); await post('config', {}).catch(() => {}); await get('stats').catch(() => {});
  assert.deepEqual(r.rows().map(x => [x.what, x.ok]), [['GET tickets/{id}/why', true], ['POST config', false], ['GET stats', false]]);
});

test('files and text reads are timed too', async () => {
  const r = rig();
  await getText('blobs/abc'); await postFile('tickets/OF-1/attachments?name=a', new Uint8Array(1), 'image/png');
  assert.deepEqual(r.rows().map(x => x.what), ['GET blobs/abc', 'POST tickets/{id}/attachments']);
});

test('a read that fails to reach the engine is ok false, held in storage, and sent once the engine is back', async () => {
  const r = rig({ fail: { 'lanes': new TypeError('fetch failed'), __down: true } });
  r.tick(0);
  await assert.rejects(get('lanes'));
  assert.deepEqual(r.rows().map(x => [x.kind, x.ok]), [['read', false]]);
  assert.equal(await sendTimes(), false, 'the engine is away: the row stays');
  assert.equal(r.rows().length, 1);
  const up = rig();
  await get('x').catch(() => {}); // an old row in the store is kept beside the new one
  assert.equal(await sendTimes(), true);
  assert.equal(up.sent.at(-1).rows.length, 1);
  assert.equal(up.rows().length, 0, 'sent rows leave the storage');
});

test('a save made while the engine process is gone or restarting is a save row, never a restart row; a save to an engine that hung keeps its full time', async () => {
  const r = rig({ fail: { 'config': new TypeError('refused') } });
  await assert.rejects(post('config', {}));
  assert.deepEqual(r.rows().map(x => [x.kind, x.ok]), [['save', false]]);
  const busy = rig({ took: { 'lanes': 20000 }, fail: { 'lanes': new TypeError('hung up') } });
  await assert.rejects(post('lanes', {}, 'PUT'));
  assert.deepEqual(busy.rows().map(x => [x.kind, x.ms, x.ok]), [['save', 20000, false]]);
  const restarting = rig({ status: { 'config': 503 } });
  await assert.rejects(post('config', {}));
  assert.equal(restarting.rows()[0].kind, 'save');
  assert.equal(restarting.rows().filter(x => x.kind === 'restart').length, 0);
});

test('a read stopped by a page change is left out when young and failed when old', async () => {
  const young = rig({ fail: { 'a': Object.assign(new Error('x'), { name: 'AbortError' }) } });
  await assert.rejects(get('a'));
  assert.deepEqual(young.rows(), []);
  const old = rig({ took: { 'b': 500 }, fail: { 'b': Object.assign(new Error('x'), { name: 'AbortError' }) } });
  await assert.rejects(get('b'));
  assert.deepEqual(old.rows().map(x => x.ok), [false]);
});

test('a time taken while the window is hidden is not kept', async () => {
  const r = rig(); r.hide(true);
  await get('stats'); clicked(); drawn({ view: 'home' }); r.frames();
  assert.deepEqual(r.rows(), []);
});

test('a click draws its row at the first frame, also over data not read yet, and a page that cannot draw is not ok', async () => {
  const r = rig();
  clicked(); r.tick(50); drawn({ view: 'graph', placeholder: true }); r.frames();
  assert.deepEqual(r.rows(), [{ kind: 'draw', what: 'page/graph', ms: 50, ok: true }], 'a place held for a read is a full first frame');
  clicked(); r.tick(40); drawn({ view: 'home', failed: true }); r.frames();
  assert.equal(r.rows().at(-1).ok, false);
  clicked(); r.tick(40); drawn({ view: 'graph' }); r.frames();
  assert.equal(r.rows().at(-1).ok, true);
  assert.equal(r.rows().length, 3, 'one row for each click');
});

test('routes left out of the timing are not timed', async () => {
  const r = rig();
  await post('planner', {}); await get('tickets/OF-1/ci').catch(() => {}); await post('events', {});
  assert.deepEqual(r.rows(), []);
});

// Every route of the window is timed or in the one left-out list. A route the window gains must pass through here.
test('a new route of the window is neither untimed nor unlisted: every route is timed or left out, and the list holds no stale route', async () => {
  const routes = scan(fileURLToPath(new URL('../web', import.meta.url)));
  const sample = p => p.replace(/^\/api\//, '').replace(/\{id\}/g, 'OF-1');
  const unlisted = [];
  for (const { method, path } of routes) {
    const r = rig(), p = sample(path);
    try { await (method === 'GET' ? get(p) : post(p, {}, method)); } catch { /* the answer does not matter */ }
    const timed = r.rows().length === 1 && r.rows()[0].what === routeOf(method, p), out = leftOut(method, p);
    if (timed === out) unlisted.push(`${method} ${path}${timed ? ' (both)' : ' (neither)'}`);
  }
  assert.deepEqual(unlisted, []);
  const names = routes.map(r => `${r.method} ${sample(r.path)}`);
  assert.deepEqual(LEFT_OUT.filter(k => !names.some(n => n.split(' ')[0] === k.split(' ')[0] && leftOut(...n.split(' ')) && new RegExp(`^${k.split(' ')[1].split('*').join('[^/]+')}$`).test(n.split(' ')[1]))), ['POST window-times']);
});

test('rows go to the engine in small batches; a refused batch is dropped from the try and its rows wait', async () => {
  const r = rig();
  for (let i = 0; i < 120; i++) { clicked(); r.tick(5); drawn({ view: 'home' }); r.frames(); }
  assert.equal(await sendTimes(), true);
  assert.deepEqual(r.sent.map(b => b.rows.length), [50, 50, 20]);
  assert.ok(r.sent.every(b => b.rows.every(x => Object.keys(x).sort().join() === 'at,jobs,kind,ms,ok,what')));
  assert.equal(r.rows().length, 0);
  const down = rig({ fail: { __down: true } });
  for (let i = 0; i < 60; i++) { clicked(); down.tick(5); drawn({ view: 'home' }); down.frames(); }
  assert.equal(await sendTimes(), false);
  assert.equal(down.sent.length, 1, 'one refused post, no retry loop');
  assert.equal(down.rows().length, 60);
});

test('a save carries the jobs running when it was made; a refused or failed save is ok false, and no row goes to the app', async () => {
  rig({ took: { 'config': 30 }, status: { 'lanes': 409, 'ci': 503 }, fail: { 'jobs': new TypeError('refused') } });
  let n = 4; configureTimes({ jobs: () => n });
  const slow = post('config', {}); n = 0; await slow; // the jobs finished before the answer: the row keeps the count at the click
  await assert.rejects(post('lanes', {}, 'PUT'));
  await assert.rejects(post('jobs', {}));
  assert.deepEqual(heldRows().map(x => [x.kind, x.ok, x.jobs, Object.keys(x).sort().join()]), [
    ['save', true, 4, 'at,jobs,kind,ms,ok,what'], ['save', false, 0, 'at,jobs,kind,ms,ok,what'], ['save', false, 0, 'at,jobs,kind,ms,ok,what']]);
});

test('a burst of reads never pushes a save out of the rows the window holds', async () => {
  const r = rig();
  await post('config', { paused: true });
  for (let i = 0; i < 700; i++) await get(`stats?n=${i}`);
  const rows = r.rows();
  assert.ok(rows.length <= 500, 'the window keeps at most 500 rows');
  assert.equal(rows.filter(x => x.kind === 'save').length, 1, 'the save is still held');
});

test('in the Mac app a window the page calls hidden still times its saves and clicks; asleep does not', async () => {
  const { hiddenNow } = await import('../web/core/times.js');
  assert.equal(hiddenNow({ app: true, sleeping: false, visibility: 'hidden' }), false);
  assert.equal(hiddenNow({ app: true, sleeping: true, visibility: 'visible' }), true);
  assert.equal(hiddenNow({ app: false, sleeping: false, visibility: 'hidden' }), true);
});

test('a window whose storage refuses every write still sends its save and draw rows', async () => {
  const sent = []; let t = 1000;
  configureTimes({ now: () => t, wall: () => 5, hidden: () => false, jobs: () => 4, after: () => ({ unref() {} }), raf: f => f(), store: () => ({ getItem: () => null, setItem() { throw new Error('full'); }, removeItem() {} }) });
  clearRows();
  configure({ base: '', token: '', fetch: async (url, init = {}) => {
    const path = String(url).replace(/^.*?\/api\//, '');
    if (path.startsWith('window-times')) { sent.push(...JSON.parse(init.body).rows); return { ok: true, status: 200, json: async () => ({}) }; }
    t += 30; return { ok: path !== 'tickets/T-1/note', status: path !== 'tickets/T-1/note' ? 200 : 409, json: async () => ({ error: 'no' }) };
  } });
  await post('tickets/T-1/answer', { a: 1 });
  await post('tickets/T-1/note', { a: 1 }).catch(() => {});
  clicked(); t += 20; drawn({ view: 'home' });
  assert.equal(await sendTimes(), true);
  assert.deepEqual(sent.map(({ kind, what, ok, jobs }) => ({ kind, what, ok, jobs })), [
    { kind: 'save', what: 'POST tickets/{id}/answer', ok: true, jobs: 4 },
    { kind: 'save', what: 'POST tickets/{id}/note', ok: false, jobs: 4 },
    { kind: 'draw', what: 'page/home', ok: true, jobs: 4 }]);
  clearRows();
});

test('a save made while the window was awake is timed even when the window falls asleep before the engine confirms it', async () => {
  const r = rig({ took: { config: 40 } });
  configureTimes({ jobs: () => 4 });
  const slow = post('config', { paused: true });
  r.hide(true); // the window hides while the save is on its way
  await slow;
  const read = get('stats'); await read;
  assert.deepEqual(heldRows().map(x => [x.kind, x.ok, x.jobs, x.ms]), [['save', true, 4, 40]], 'the save is kept; a read ended while hidden is not');
  configureTimes({ jobs: () => 0 });
});

test('a save that waits for the engine and then lands is timed from the click to the confirmation, once as a save', async () => {
  const r = rig();
  let n = 0;
  configure({ base: '', token: '', fetch: async () => { n++; if (n === 1) { r.tick(100); throw new TypeError('refused'); } r.tick(40); return { ok: true, status: 200, json: async () => ({}) }; } });
  const p = send('config', { paused: true }, 'POST');
  await new Promise(res => setTimeout(res, 5)); // the first try failed: the save waits
  r.tick(900); retryNow();
  await p;
  const saves = heldRows().filter(x => x.kind === 'save');
  assert.deepEqual(saves.map(x => [x.ms, x.ok]), [[100, false], [1040, true]], 'the held try is a save row, the whole wait is in the time of the confirmed one');
  assert.equal(heldRows().filter(x => x.kind === 'restart').length, 0, 'a held save is never a restart row');
  closeWindow(); configureTimes({ jobs: () => 0 });
});

test('one row the engine refuses never blocks the rows after it: it is found, dropped, counted and logged', async () => {
  const r = rig();
  for (let i = 0; i < 7; i++) { clicked(); r.tick(5 + i); drawn({ view: 'home' }); r.frames(); }
  const bad = heldRows()[3];
  const warned = []; const warn = console.warn; console.warn = m => warned.push(m);
  let out;
  try {
    out = await flushTimes(async rows => (rows.includes(bad) ? { ok: false, status: 400, reason: 'bad row' } : { ok: true }));
  } finally { console.warn = warn; }
  assert.equal(out, true);
  assert.equal(r.rows().length, 0, 'every good row left the storage');
  assert.equal(sendFaults().refused, 1);
  assert.deepEqual(sendFaults().last, { status: 400, reason: 'bad row', what: 'page/home', kind: 'draw' });
  assert.equal(warned.length, 1);
  assert.match(warned[0], /refused one row/);
});

test('a refusal that is not about a row (token, route not there, engine away) keeps every row and drops none', async () => {
  const r = rig();
  for (let i = 0; i < 3; i++) { clicked(); r.tick(5); drawn({ view: 'home' }); r.frames(); }
  for (const status of [401, 404, 405, 500]) assert.equal(await flushTimes(async () => ({ ok: false, status })), false);
  assert.equal(r.rows().length, 3);
});

test('rows an older window kept (a ts for the time, extra fields, no kind) are mended or dropped before they are sent', async () => {
  rig();
  const store = new Map([['of.window-times', JSON.stringify([
    { ts: 77, kind: 'read', ms: 4, jobs: 1, ok: true, what: 'GET stats', extra: 1 },
    { kind: 'read', ms: 4, what: 'GET stats' },
    { at: 8, kind: 'save', ms: 9.4, jobs: 0, ok: false, what: 'POST config' },
  ])]]);
  configureTimes({ store: () => ({ getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) }) });
  const sent = [];
  assert.equal(await flushTimes(async rows => { sent.push(...rows); return true; }), true);
  assert.deepEqual(sent, [
    { at: 77, kind: 'read', ms: 4, jobs: 1, ok: true, what: 'GET stats' },
    { at: 8, kind: 'save', ms: 9, jobs: 0, ok: false, what: 'POST config' },
  ]);
  assert.ok(sendFaults().malformed >= 1);
});

test('through the real route call a 400 from the engine drops only the refused row', async () => {
  const r = rig();
  await get('stats'); await post('config', {}); await get('lanes');
  configure({ fetch: async (url, init = {}) => {
    if (!String(url).includes('window-times')) return { ok: true, status: 200, json: async () => ({}) };
    const rows = JSON.parse(init.body).rows;
    return rows.some(x => x.what === 'POST config') ? { ok: false, status: 400, json: async () => ({ error: 'what refused' }) } : { ok: true, status: 200, json: async () => ({}) };
  } });
  assert.equal(await sendTimes(), true);
  assert.equal(r.rows().length, 0);
});

test('an old six-key row with ts and no other fault is mended before it is sent', async () => {
  rig();
  const store = new Map([['of.window-times', JSON.stringify([{ ts: 55, kind: 'read', ms: 3, jobs: 0, ok: true, what: 'GET stats' }])]]);
  configureTimes({ store: () => ({ getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) }) });
  const sent = [];
  await flushTimes(async rows => { sent.push(...rows); return true; });
  assert.deepEqual(sent, [{ at: 55, kind: 'read', ms: 3, jobs: 0, ok: true, what: 'GET stats' }]);
});

// The engine (src/window-times.mjs WHAT) takes a `what` that is a method and a route, or one word of [\w/:.{}*-]: a space after a page name
// made it answer 400 for every draw row, so the file never held one.
const ENGINE_WHAT = /^(?:(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) )?[\w/:.{}*-]{1,80}$/;
test('a click row and a first-card row name the page in a form the engine takes, and an older name is mended', () => {
  const r = rig();
  clicked(); r.tick(30); drawn({ view: 'home' }); r.frames();
  clicked(); r.tick(30); drawn({ view: 'outcomes' }); r.frames();
  const names = heldRows().filter(x => x.kind === 'draw').map(x => x.what);
  assert.equal(names.length, 2);
  for (const w of names) assert.match(w, ENGINE_WHAT);
  for (const [old, now] of [['page home', 'page/home'], ['graph first card', 'graph/first-card']]) {
    const m = cleanRow({ at: 1, kind: 'draw', ms: 5, jobs: 4, ok: true, what: old });
    assert.equal(m.what, now); assert.match(m.what, ENGINE_WHAT);
  }
});

test('a send keeps every save and thins the reads, so a burst of reads never pushes saves out of the engine file', async () => {
  rig();
  const rows = [];
  for (let i = 0; i < 300; i++) rows.push({ at: 1000 + i, kind: i % 10 === 0 ? 'poll' : 'read', ms: 5 + (i % 7), jobs: 12, ok: true, what: 'GET tickets/{id}' });
  rows.push({ at: 2000, kind: 'save', ms: 80, jobs: 12, ok: true, what: 'POST tickets/{id}/comments' }, { at: 2001, kind: 'draw', ms: 40, jobs: 12, ok: true, what: 'page/home' });
  rows.push({ at: 2002, kind: 'read', ms: 9000, jobs: 12, ok: true, what: 'GET cells' });
  const store = new Map([['of.window-times', JSON.stringify(rows)]]);
  configureTimes({ store: () => ({ getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) }) });
  const sent = [];
  assert.equal(await flushTimes(async b => { sent.push(...b); return true; }), true);
  assert.equal(sent.filter(r => r.kind === 'save').length, 1);
  assert.equal(sent.filter(r => r.kind === 'draw').length, 1);
  assert.ok(sent.filter(r => r.kind === 'read' || r.kind === 'poll').length <= 30);
  assert.ok(sent.some(r => r.ms === 9000), 'the slowest read goes');
  assert.ok(sent.length < 40);
});

test('a save that builds its own request (a chat action or press) is a save row, ok false when refused, and ids stay out of the route', async () => {
  const r = rig({ took: { 'chat-presses': 300 }, status: { 'tickets/OF-3/accept': 409 } });
  await savedFetch('/api/chat-presses', { method: 'POST', body: '{}' });
  await savedFetch('/api/tickets/OF-3/accept', { method: 'POST', body: '{}' });
  assert.deepEqual(r.rows().map(x => [x.kind, x.what, x.ms, x.ok]), [['save', 'POST chat-presses', 300, true], ['save', 'POST tickets/{id}/accept', 0, false]]);
});
