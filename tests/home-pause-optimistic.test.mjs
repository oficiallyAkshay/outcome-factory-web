import test from 'node:test';
import assert from 'node:assert/strict';
import { throughputData } from '../web/model/home-data.js';
import { homeHtml } from '../web/views/home.js';

const T0 = Date.UTC(2026, 11, 23, 15, 0);
const stream = id => ({ id, slots: 1, used: 0, off: false, n: 2, work: 2, hours: 2, run: [[0, 2]], waits: [], add: 0, holds: [] });
const tp = { at: T0, paused: false, streams: [stream('a'), stream('b')],
  factory: { hours: 2, add: 0, work: 4, freed: 0, n: 4, open: 4, held: 0, queued: 4, parked: { n: 0, hours: 0 }, heldBy: {}, pace: null, units: null, credit: null } };
const draw = modes => homeHtml(throughputData({ tp, laneCfg: { cap: 4, lanes: [{ id: 'a', slots: 1, mode: modes[0] }, { id: 'b', slots: 1, mode: modes[1] }] }, cells: { local: [null], limits: {} }, meters: null,
  tally: [{ id: 'a', signs: [], ideas: 0 }, { id: 'b', signs: [], ideas: 0 }], asking: new Set(), tickets: [], now: T0 }), { now: T0 });

test('Home follows the lane modes the page holds: Pause all shows Resume all before the throughput read answers', () => {
  const h = draw(['off', 'off']); // the engine's answer still says both run
  assert.match(h, /data-act="ws:all:resume"/);
  assert.match(h, /aria-label="Resume A"/);
  assert.match(draw(['live', 'off']), /data-act="ws:all:pause"/);
  assert.match(draw(['live', 'off']), /aria-label="Pause A"/);
});

test('Home draws the slot count the page holds, so a click on + shows its new count before the throughput read answers', () => {
  const h = homeHtml(throughputData({ tp, laneCfg: { cap: 4, lanes: [{ id: 'a', slots: 3, mode: 'live' }, { id: 'b', slots: 1, mode: 'live' }] }, cells: { local: [null], limits: {} }, meters: null,
    tally: [{ id: 'a', signs: [], ideas: 0 }, { id: 'b', signs: [], ideas: 0 }], asking: new Set(), tickets: [], now: T0 }), { now: T0 });
  assert.match(h, /data-act="lslot:a:2"/, 'the engine still says 1 slot, the page holds 3: − goes to 2');
  assert.match(h, /data-act="lslot:a:4"/);
});
