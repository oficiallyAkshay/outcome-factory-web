import test from 'node:test';
import assert from 'node:assert/strict';
import { get, post, configure } from '../web/core/api.js';
import { configureTimes, heldRows, clearRows, record, flushTimes } from '../web/core/times.js';
import { noteUpdate, caughtUp, resetAway } from '../web/core/away.js';

// A clock the test moves; the engine is away for `awayMs` of it, then answers.
function rig(awayMs, { stuck = false } = {}) {
  let t = 1000; const mem = new Map(), calls = [];
  configureTimes({ now: () => t, wall: () => 5, hidden: () => false, after: () => ({ unref() {} }), raf: f => f(), pause: async ms => { t += ms; },
    store: () => ({ getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) }) });
  clearRows(); resetAway();
  const from = t;
  configure({ base: '', token: '', retryReads: true, fetch: async url => {
    calls.push(String(url));
    if (stuck || t - from < awayMs) throw new TypeError('Failed to fetch');
    return { ok: true, status: 200, json: async () => ({ ok: 1 }) };
  } });
  return { calls, rows: () => heldRows().filter(r => r.kind === 'restart') };
}

test('a read the engine refused is asked again and timed from the first ask', async () => {
  const r = rig(5000);
  assert.deepEqual(await get('stats'), { ok: 1 });
  assert.ok(r.calls.length > 1, 'it asked again');
  const read = heldRows().find(x => x.kind === 'read');
  assert.equal(read.ok, true);
  assert.ok(read.ms >= 5000, `timed from the first ask: ${read.ms}`);
});

test('an engine that comes back gives one restart row once the window caught up, ok with the slowest read', async () => {
  const r = rig(5000);
  await get('stats'); await get('runs');
  assert.equal(r.rows().length, 0, 'not before the window caught up');
  caughtUp(); caughtUp();
  assert.equal(r.rows().length, 1);
  const [row] = r.rows();
  assert.equal(row.what, 'restart');
  assert.equal(row.ok, true);
  assert.ok(row.ms >= 5000);
});

test('a read that gave up makes the row not ok; an update names the row update; a long absence is a crash', async () => {
  let r = rig(1e9, { stuck: true });
  await assert.rejects(get('stats'));
  configure({ fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }) });
  await get('runs'); caughtUp();
  assert.equal(r.rows()[0].ok, false);
  assert.equal(r.rows()[0].what, 'crash');
  r = rig(5000); noteUpdate();
  await get('stats'); caughtUp();
  assert.equal(r.rows()[0].what, 'update');
});

test('an update of 124 s and a crash of 32 s each give one ok row: the read keeps asking and never gives up', async () => {
  for (const [ms, what, update] of [[124203, 'update', true], [32493, 'crash', false]]) {
    const r = rig(ms); if (update) noteUpdate();
    assert.deepEqual(await get('stats'), { ok: 1 });
    caughtUp(); caughtUp();
    assert.equal(r.rows().length, 1);
    assert.equal(r.rows()[0].what, what);
    assert.equal(r.rows()[0].ok, true, `${what} answered`);
  }
});

test('a read that waits while the engine is away is no timeout row', async () => {
  const mem = new Map(); let fire = null, t = 0, n = 0;
  configureTimes({ now: () => t, wall: () => 5, hidden: () => false, after: f => { fire = f; return { unref() {} }; }, raf: f => f(), pause: async ms => { t += ms; },
    store: () => ({ getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) }) });
  clearRows(); resetAway();
  configure({ base: '', token: '', retryReads: true, fetch: async () => { n++; if (t < 40000) { if (n === 2 && fire) { const f = fire; fire = null; t = 31000; f(); } throw new TypeError('x'); } return { ok: true, status: 200, json: async () => ({}) }; } });
  await get('stats');
  assert.equal(heldRows().filter(x => x.kind === 'read' && !x.ok).length, 0);
});

test('the same restart written twice, or held twice in the storage, is sent once', async () => {
  clearRows(); resetAway();
  configureTimes({ wall: () => 7, hidden: () => false, after: () => ({ unref() {} }) });
  record('restart', 'update', 124203, false); record('restart', 'update', 124203, false);
  assert.equal(heldRows().filter(x => x.kind === 'restart').length, 1);
  const row = { at: 9, kind: 'restart', ms: 5, jobs: 0, ok: false, what: 'crash' };
  clearRows();
  const mem = new Map([['of.window-times', JSON.stringify(Array(5).fill(row))]]);
  configureTimes({ store: () => ({ getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) }) });
  const sent = [];
  await flushTimes(async rows => { sent.push(...rows); return true; });
  assert.equal(sent.length, 1);
});

test('50 rounds of restart, update, kill and hang leave no failed read and no not-ok row', async () => {
  const kinds = ['restart', 'update', 'kill', 'hang'];
  for (let i = 0; i < 50; i++) {
    const k = kinds[i % 4], away = { restart: 4000, update: 124000, kill: 32000, hang: 20000 }[k];
    const r = rig(away); if (k === 'update') noteUpdate();
    await get('stats'); caughtUp();
    assert.equal(r.rows().length, 1, `${k} ${i}`);
    assert.equal(r.rows()[0].ok, true, `${k} ${i}`);
    assert.equal(heldRows().filter(x => x.kind === 'read' && !x.ok).length, 0);
  }
});

test('an engine that never went away gives no row', async () => {
  const r = rig(0);
  await get('stats'); caughtUp();
  assert.equal(r.rows().length, 0);
});

test('50 rounds of held saves (restart, update, kill, hang, lock) write no restart row marked failed, and a failed read still does', async () => {
  const kinds = [['restart', 4000], ['update', 124000], ['kill', 32000], ['hang', 20000], ['lock', 500]];
  for (let i = 0; i < 50; i++) {
    const [k, away] = kinds[i % 5];
    const r = rig(away); if (k === 'update') noteUpdate();
    configure({ retryReads: false, fetch: async () => { throw new TypeError('Failed to fetch'); } });
    await assert.rejects(post('tickets/abc/answer', {}));
    assert.equal(heldRows().filter(x => x.kind === 'restart' && !x.ok).length, 0, `${k} ${i}`);
    assert.equal(heldRows().filter(x => x.kind === 'save').length, 1, `${k} ${i}`);
    assert.equal(r.rows().length, 0);
  }
  const g = rig(1e9, { stuck: true });
  await assert.rejects(get('stats'));
  configure({ fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }) });
  await get('runs'); caughtUp();
  assert.equal(g.rows()[0].ok, false, 'a read that gave up still writes a restart row, ok false');
});
