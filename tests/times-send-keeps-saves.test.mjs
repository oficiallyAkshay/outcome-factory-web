import test from 'node:test';
import assert from 'node:assert/strict';
import { configureTimes, heldRows, clearRows, record, flushTimes } from '../web/core/times.js';

// A store that is a map, and timers that never fire on their own (the test flushes by hand).
function rig() {
  const mem = new Map(); let t = 0;
  configureTimes({ now: () => t, wall: () => ++t, hidden: () => false, after: f => { rig.timers.push(f); return { unref() {} }; }, raf: f => f(), store: () => ({ getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) }) });
  rig.timers = [];
  clearRows();
}

test('rows written while a batch is on its way never push an unsent save out when the batch is dropped', async () => {
  rig();
  for (let i = 0; i < 50; i++) record('read', 'GET runs', 5, true, 12);
  record('save', 'PUT config', 80, true, 12);
  for (let i = 0; i < 449; i++) record('read', 'GET lanes', 5, true, 12);
  const sent = []; let burst = true;
  await flushTimes(async rows => {
    sent.push(...rows);
    if (!burst) return true; burst = false;
    // while the engine takes the first batch, the window times a burst of reads: the list is over its limit and the oldest reads go
    for (let i = 0; i < 60; i++) record('read', 'GET next', 5, true, 12);
    return true;
  });
  const saves = sent.filter(r => r.kind === 'save');
  assert.equal(saves.length, 1, 'the save reached the engine');
});

test('a batch that was sent is not sent twice when rows were written during the send', async () => {
  rig();
  for (let i = 0; i < 3; i++) record('save', `PUT s${i}`, 80, true, 12);
  const sent = [];
  let first = true;
  await flushTimes(async rows => {
    sent.push(...rows);
    if (first) { first = false; record('save', 'PUT late', 70, true, 12); }
    return true;
  });
  rig.timers.splice(0).forEach(f => f()); // the write timer fires after the send
  assert.deepEqual(sent.map(r => r.what), ['PUT s0', 'PUT s1', 'PUT s2', 'PUT late']);
  assert.equal(heldRows().length, 0, 'nothing sent comes back');
});

test('a send the engine never answers does not hold the sending for good', async () => {
  rig();
  record('save', 'PUT config', 80, true, 12);
  const out = await Promise.race([flushTimes(() => new Promise(() => {}), { limitMs: 20 }), new Promise(r => setTimeout(() => r('hung'), 500))]);
  assert.equal(out, false);
  const sent = [];
  assert.equal(await flushTimes(async rows => { sent.push(...rows); return true; }), true);
  assert.equal(sent.length, 1);
});
