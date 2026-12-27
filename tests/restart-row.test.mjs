import test from 'node:test';
import assert from 'node:assert/strict';
import { get, configure } from '../web/core/api.js';
import { configureTimes, heldRows, clearRows } from '../web/core/times.js';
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

test('an engine that never went away gives no row', async () => {
  const r = rig(0);
  await get('stats'); caughtUp();
  assert.equal(r.rows().length, 0);
});
