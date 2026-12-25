import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { get, post, optional, getText, postFile, configure, sendTimes } from '../web/core/api.js';
import { configureTimes, heldRows, clearRows, clicked, drawn, LEFT_OUT, leftOut, routeOf } from '../web/core/times.js';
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
  return { rows: () => heldRows().map(({ kind, route, ms, ok }) => ({ kind, route, ms, ok })), sent, calls, hide: v => { hidden = v; }, tick: ms => { t += ms; }, frames: () => rafs.splice(0).forEach(f => f()) };
}

test('a slow fake engine gives one row for each read, save and click, with the right kind and time', async () => {
  const r = rig({ took: { 'tickets?': 250, 'config': 400, 'meters': 30 } });
  await get('tickets?limit=500');
  await post('config', { paused: true });
  await optional('meters', { poll: true });
  await optional('meters');
  clicked(); r.tick(120); drawn({ view: 'home' }); r.frames();
  assert.deepEqual(r.rows(), [
    { kind: 'read', route: 'GET tickets', ms: 250, ok: true },
    { kind: 'save', route: 'POST config', ms: 400, ok: true },
    { kind: 'poll', route: 'GET meters', ms: 30, ok: true },
    { kind: 'read', route: 'GET meters', ms: 30, ok: true },
    { kind: 'draw', route: 'page home', ms: 120, ok: true },
  ]);
});

test('an answer that rightly says no is ok; a server error is not; ids are never kept in a route', async () => {
  const r = rig({ status: { 'tickets/OF-9/why': 404, 'config': 409, 'stats': 500 } });
  await optional('tickets/OF-9/why'); await post('config', {}).catch(() => {}); await get('stats').catch(() => {});
  assert.deepEqual(r.rows().map(x => [x.route, x.ok]), [['GET tickets/{id}/why', true], ['POST config', true], ['GET stats', false]]);
});

test('files and text reads are timed too', async () => {
  const r = rig();
  await getText('blobs/abc'); await postFile('tickets/OF-1/attachments?name=a', new Uint8Array(1), 'image/png');
  assert.deepEqual(r.rows().map(x => x.route), ['GET blobs/abc', 'POST tickets/{id}/attachments']);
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

test('a save made while the engine process is gone is held; a save to an engine that hung keeps its full time as a save', async () => {
  const r = rig({ fail: { 'config': new TypeError('refused') } });
  await assert.rejects(post('config', {}));
  assert.deepEqual(r.rows().map(x => [x.kind, x.ok]), [['held', false]]);
  const busy = rig({ took: { 'lanes': 20000 }, fail: { 'lanes': new TypeError('hung up') } });
  await assert.rejects(post('lanes', {}, 'PUT'));
  assert.deepEqual(busy.rows().map(x => [x.kind, x.ms, x.ok]), [['save', 20000, false]]);
  const restarting = rig({ status: { 'config': 503 } });
  await assert.rejects(post('config', {}));
  assert.equal(restarting.rows()[0].kind, 'held');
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

test('a click counts only when every part whose data the window holds is drawn', async () => {
  const r = rig();
  clicked(); r.tick(50); drawn({ view: 'graph', placeholder: true, held: false }); r.frames();
  assert.deepEqual(r.rows(), [], 'a placeholder over data not read yet: the click waits for the next draw');
  r.tick(70); drawn({ view: 'graph', placeholder: true, held: true }); r.frames();
  assert.deepEqual(r.rows(), [{ kind: 'draw', route: 'page graph', ms: 120, ok: false }]);
  clicked(); r.tick(40); drawn({ view: 'graph' }); r.frames();
  assert.equal(r.rows().at(-1).ok, true);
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
    const timed = r.rows().length === 1 && r.rows()[0].route === routeOf(method, p), out = leftOut(method, p);
    if (timed === out) unlisted.push(`${method} ${path}${timed ? ' (both)' : ' (neither)'}`);
  }
  assert.deepEqual(unlisted, []);
  const names = routes.map(r => `${r.method} ${sample(r.path)}`);
  assert.deepEqual(LEFT_OUT.filter(k => !names.some(n => n.split(' ')[0] === k.split(' ')[0] && leftOut(...n.split(' ')) && new RegExp(`^${k.split(' ')[1].split('*').join('[^/]+')}$`).test(n.split(' ')[1]))), ['POST window-times']);
});
