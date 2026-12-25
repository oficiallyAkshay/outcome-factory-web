// Home reads the engine only when told to: loading its controller starts no reader and no timer (it read the run pages and the machines on
// clocks before), and a draw that asks for the figures makes one read of GET /api/throughput, /api/cells and /api/meters, never the run pages.
import test from 'node:test';
import assert from 'node:assert/strict';

test('Home starts no clock; one draw asks for one read of three routes and one page of runs', async () => {
  const calls = [], clocks = [];
  const realSI = globalThis.setInterval;
  globalThis.setInterval = (...a) => { const t = realSI(...a); clocks.push(t); return t; };
  Object.assign(globalThis, {
    document: { hidden: false, addEventListener() {}, getElementById: () => null },
    location: { origin: 'http://engine.test', search: '', hash: '', href: 'http://engine.test/' },
    fetch: async url => { calls.push(String(url)); return { ok: true, status: 200, json: async () => ({}) }; },
  });
  try {
    const { S } = await import('../web/core/store.js');
    await import('../web/ctl/home.js');
    await new Promise(r => setTimeout(r, 100));
    assert.deepEqual([calls.length, clocks.length], [0, 0], 'nothing is read and no clock runs until a draw or the stream asks');
    S.home.kick(); await new Promise(r => setTimeout(r, 100));
    assert.deepEqual(calls.map(u => u.replace(/^.*\/api\//, '')).sort(), ['cells', 'meters', 'runs?limit=1000&offset=0', 'throughput'], 'one read of each, and one page of runs');
  } finally { globalThis.setInterval = realSI; clocks.forEach(clearInterval); delete globalThis.document; delete globalThis.location; delete globalThis.fetch; }
});
