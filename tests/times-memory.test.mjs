// A full list of unsent timing rows takes one row for each call without copying the list: a page change makes hundreds of calls,
// and a copy of 500 rows for each of them made memory the window kept far past what it needs.
import test from 'node:test';
import assert from 'node:assert/strict';
import inspector from 'node:inspector';
import { configureTimes, clearRows, record, heldRows } from '../web/core/times.js';

const post = (s, m, p) => new Promise((res, rej) => s.post(m, p, (e, r) => (e ? rej(e) : res(r))));

test('recording rows on a full list allocates almost nothing and keeps the newest 500 rows', async () => {
  const mem = new Map();
  configureTimes({ wall: () => 5, after: () => ({ unref() {} }), store: () => ({ getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) }) });
  clearRows();
  for (let i = 0; i < 600; i++) record(i % 50 === 0 ? 'save' : 'read', `GET x/${i}`, 3, true, 0);
  const s = new inspector.Session(); s.connect();
  await post(s, 'HeapProfiler.enable');
  await post(s, 'HeapProfiler.startSampling', { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  for (let i = 0; i < 3000; i++) record('read', `GET y/${i}`, 3, true, 0);
  const { profile } = await post(s, 'HeapProfiler.stopSampling');
  s.disconnect();
  let total = 0; const walk = n => { total += n.selfSize; n.children.forEach(walk); }; walk(profile.head);
  const mb = total / 1048576;
  const rows = heldRows();
  assert.equal(rows.length, 500);
  assert.equal(rows.at(-1).what, 'GET y/2999');
  assert.equal(rows.filter(r => r.kind === 'save').length, 12, 'saves stay while reads go first');
  assert.ok(mb < 3, `3,000 calls allocated ${mb.toFixed(1)} MB`);
});
