// Home updates by itself from the engine's one read (GET /api/throughput): it reads again when the stream says `throughput`, once when the stream
// comes back, nothing while hidden, and never the run history or every ticket; it shows how old its figures are and when the next update is due,
// as durations that count, and says when a source is late. The answer's shape is the engine's (docs/api.md, Throughput).
import test from 'node:test';
import assert from 'node:assert/strict';
import { S, asleep, setAsleep } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import { startLive } from '../web/ctl/load.js';
import { readHome } from '../web/ctl/home.js';
import { throughputData, whenOf, withSlots } from '../web/model/home-data.js';
import { homeHtml } from '../web/views/home.js';
import { timeText } from '../web/ui/time.js';
import { makeEnv, engineRoutes } from './fe-env.mjs';

const H = S.home, hour = 36e5, T0 = Date.UTC(2026, 11, 23, 15, 0);
// The answer in the engine's shape: the example of docs/api.md, with the hours of one work stream moving.
const answer = (at, hours, extra = {}) => ({ at, paused: false, rates: { days: 7, hours: { build: 0.34, review: 0.23 }, unitsPerHour: 0.57 },
  streams: [{ id: 'main', slots: 2, used: 1, off: false, n: 12, work: 4.1, hours, run: [[0, hours]], waits: [], add: 0.8, holds: [{ from: 'main', work: 0.7, hours: 0.8 }] }],
  factory: { hours, add: 0.8, work: 4.1, freed: 1, n: 12, open: 30, held: 14, queued: 9.3, parked: { n: 0, hours: 0 }, heldBy: {}, pace: { added: 1.2, done: 1, addedN: 70, doneN: 60, hours: 24, ratio: 1.2 }, units: null, credit: null }, ...extra });
const cfg = { cap: 6, lanes: [{ id: 'main', slots: 2, used: 1, description: '' }] };
const cells = { local: [null, null], limits: { remote: 0 } };
const draw = (now = T0) => homeHtml(throughputData({ tp: H.tp, laneCfg: cfg, cells: H.cells, meters: H.meters, tally: [{ id: 'main', signs: [], ideas: 0, asks: 1 }], asking: new Set(['q']), tickets: [], now }), { now });
const realTimeout = globalThis.setTimeout, tick = () => new Promise(r => realTimeout(r, 10));

// A fake stream and fake timers: a cut connection comes back by a timer the test runs.
function rig() {
  const sources = [], timers = [], real = { setTimeout: globalThis.setTimeout, setInterval: globalThis.setInterval, clearTimeout: globalThis.clearTimeout, clearInterval: globalThis.clearInterval, ES: globalThis.EventSource };
  globalThis.EventSource = class { constructor(url) { this.url = url; this.on = {}; sources.push(this); } addEventListener(t, f) { (this.on[t] ??= []).push(f); } close() { this.closed = true; } emit(t, d = '{}') { for (const f of this.on[t] ?? []) f({ data: d }); } };
  globalThis.setTimeout = (f, ms) => { timers.push({ f, ms }); return timers.length; }; globalThis.setInterval = () => 0; globalThis.clearTimeout = () => {}; globalThis.clearInterval = () => {};
  return { sources, timers, restore() { Object.assign(globalThis, { setTimeout: real.setTimeout, setInterval: real.setInterval, clearTimeout: real.clearTimeout, clearInterval: real.clearInterval, EventSource: real.ES }); if (!real.ES) delete globalThis.EventSource; } };
}
const home = (served, extra = {}) => { // an engine that answers the three reads of Home from `served`
  const env = makeEnv({ ...engineRoutes(), 'GET throughput': () => served.tp, 'GET cells': () => served.cells ?? cells, 'GET meters': () => served.meters ?? {}, ...extra });
  S.r = { ...S.r, view: 'home' }; Object.assign(H, { tp: undefined, cells: null, meters: null, stale: false, busy: false });
  return env;
};

test('a ticket finished on the board changes Home within 5 seconds with no refresh, and Home reads neither the run history nor every ticket', async () => {
  const served = { tp: answer(T0, 6) }, env = home(served), t = rig();
  try {
    const live = startLive(new URLSearchParams()); await readHome();
    assert.match(draw(), /6 h<\/b><span>without you/, 'first figure');
    env.calls.length = 0;
    served.tp = answer(T0 + 2000, 4.4); // a ticket finished: the engine's figure moved and it says so on the stream
    const at = Date.now(); t.sources.at(-1).emit('throughput', '{"change":9}'); await tick();
    assert.ok(Date.now() - at < 5000, 'within 5 seconds');
    assert.match(draw(), /4 h<\/b><span>without you/, 'the figure changed');
    assert.equal(H.tp.at, T0 + 2000);
    assert.deepEqual(env.calls.map(c => c.path).sort(), ['cells', 'meters', 'throughput'], 'one read of each, nothing else');
    assert.equal(env.sent('GET', /^(runs|tickets)/).length, 0, 'no run history, no ticket list');
    live.stop();
  } finally { t.restore(); }
});

test('after the connection is cut and comes back, Home is right within 5 seconds, from one read', async () => {
  const served = { tp: answer(T0, 6) }, env = home(served), t = rig();
  try {
    const live = startLive(new URLSearchParams()); await readHome();
    t.sources[0].onopen?.(); t.sources[0].onerror(); // the connection is cut (sleep, a network change): the page keeps its figures
    served.tp = answer(T0 + 60000, 3); // meanwhile the board moved, and the stream did not carry it
    assert.match(draw(), /6 h<\/b><span>without you/, 'it still shows the last figures while it cannot read');
    env.calls.length = 0;
    const at = Date.now(), retry = t.timers.find(x => x.ms === 2000); retry.f(); // the page connects again
    t.sources.at(-1).onopen(); await tick();
    assert.ok(Date.now() - at < 5000, 'within 5 seconds');
    assert.match(draw(), /3 h<\/b><span>without you/, 'right again');
    assert.equal(env.sent('GET', /^throughput/).length, 1, 'read once');
    live.stop();
  } finally { t.restore(); }
});

test('a hidden page reads nothing and reads once when it is shown; a change on another page waits for Home', async () => {
  const served = { tp: answer(T0, 6) }, env = home(served);
  await readHome(); env.calls.length = 0;
  setAsleep(true); served.tp = answer(T0 + 5000, 2);
  await readHome();
  assert.equal(env.calls.length, 0, 'asleep: no read');
  assert.equal(H.stale, true, 'it knows it missed one');
  setAsleep(false); await readHome();
  assert.equal(H.tp.at, T0 + 5000, 'one read on return'); assert.equal(env.calls.length, 3);
  assert.equal(asleep(), false);
});

test('Home shows the age of its figures and the time to the next update as durations that count, and says when a source is late', () => {
  const plan = { points: [[0, 100], [24, 60]], refills: [{ at: 12, add: 40 }], uses: 30, out: null, hours: 168, perHour: 0.57 };
  const tp = answer(T0, 6, { sources: [{ id: 'board', label: 'Board', at: T0, next: null }, { id: 'units', label: 'Usage units', at: T0 - 8 * 60000, next: T0 + 2 * 60000 }, { id: 'credit', label: 'API credit', at: T0, next: T0 + 2 * 60000 }] });
  tp.factory.units = plan; tp.factory.credit = { ...plan, expires: [] };
  const meters = { units: { total: 600, left: 412, accounts: [] }, credit: { usd: 610, keys: [] } };
  const w = whenOf(tp);
  assert.equal(w.next, T0 + 2 * 60000, 'the page line takes the first update due; it makes none up');
  assert.deepEqual(w.sources.map(s => s.id), ['board', 'units'], 'only a source whose times differ from the page line gets its own');
  const h = homeHtml(throughputData({ tp, laneCfg: cfg, cells, meters, tally: [{ id: 'main', signs: [], ideas: 0 }], asking: new Set(), tickets: [], now: T0 }), { now: T0, when: w });
  assert.match(h, new RegExp(`<p class="hx-when"><span class="tm" data-since="${T0}" data-mode="age"></span>, <span class="tm" data-since="${T0 + 120000}" data-mode="next">`), 'one line for the page, counting');
  // The words, at three moments: they count by themselves, and past the next time the source is late.
  assert.equal(timeText(T0, 'age', T0 + 12000), 'Updated 12 s ago');
  assert.equal(timeText(T0 + 120000, 'next', T0), 'next in about 2 min');
  assert.equal(timeText(T0, 'age', T0 + 3 * 60000), 'Updated 3 min ago');
  assert.equal(timeText(T0 + 120000, 'next', T0 + 90000), 'next in about 30 s', 'counts down');
  assert.equal(timeText(T0 + 120000, 'next', T0 + 130000), 'next is late');
  // A figure that changes with the board says it updates on the next change; no times are made up.
  const plain = homeHtml(throughputData({ tp: answer(T0, 6), laneCfg: cfg, cells, meters: null, tally: [{ id: 'main', signs: [], ideas: 0 }], asking: new Set(), tickets: [], now: T0 }), { now: T0, when: whenOf(answer(T0, 6)) });
  assert.match(plain, /, updates on the next change<\/p>/);
  assert.doesNotMatch(plain, /data-source=/, 'no source times beside a figure when none differ');
  assert.match(h, /data-source="units"/, 'a source whose time differs says its own'); assert.doesNotMatch(h, /data-source="credit"/, 'one that keeps the page\'s times says nothing more');
  // While the stream is down the age stands, counting, and the page says why.
  assert.match(homeHtml(throughputData({ tp, laneCfg: cfg, cells, meters: null, tally: [{ id: 'main', signs: [], ideas: 0 }], asking: new Set(), tickets: [], now: T0 }), { now: T0, when: w, live: 'polling' }), /not live, reading again/);
  assert.equal(whenOf({}), null, 'no times, no line');
});

test('a slot change shows at once and goes back with the reason if the engine refuses it', async () => {
  const served = { tp: answer(T0, 6) }, env = home(served, { 'PUT cells/limits': () => ({ status: 409, json: { error: 'a machine cannot hold more than 12 slots' } }) });
  await readHome(); H.cells = { local: [null, null], limits: { remote: 3, burst: 2 } };
  const click = act => dispatcher.dispatch('click', { target: { closest: sel => (sel === '[data-act]' ? { dataset: { act }, tagName: 'BUTTON' } : null) }, preventDefault() {}, stopPropagation() {} });
  const seen = []; click('mslot:remote:4'); seen.push(H.cells.limits.remote); await tick(); await tick();
  assert.equal(seen[0], 4, 'the new count shows before the engine answers');
  assert.equal(H.slotErr?.startsWith('Could not change the slots'), true, 'the refusal is named');
  assert.match(H.slotErr, /12 slots/, 'with the engine\'s reason');
  assert.equal(withSlots({ 'local': [null], limits: {} }, 'local', 5).heat.slots['local'].settings, 5);
  void env;
});

test('the usage chart keeps the engine\'s line from the page opening, and draws it dashed once a slot count changes', () => {
  const units = n => ({ points: [[0, 100], [24, 100 - n]], refills: [{ at: 12, add: 5, lost: n }], uses: n, out: null, unused: n, by: 12, hours: 168 });
  const meters = { units: { left: 100, total: 600, accounts: [{ left: 100, resetsAt: T0 + 12 * hour }] } }, first = {};
  const at = (hours, plan, n) => throughputData({ tp: answer(T0, hours, { factory: { ...answer(T0, hours).factory, units: plan } }), first, laneCfg: { cap: 6, lanes: [{ id: 'main', slots: n, used: 1, description: '' }] },
    cells, meters, tally: [{ id: 'main', signs: [], ideas: 0, asks: 0 }], asking: new Set(), tickets: [], now: T0 });
  assert.equal(at(6, units(30), 2).unitsWas, null, 'at the counts of the opening: no earlier line');
  const D = at(6, units(10), 3);
  assert.equal(D.unitsWas.unused, 30, 'the earlier line is the engine\'s, as it was when the page opened');
  assert.match(homeHtml(D, { now: T0 }), /<path class="was" d="M/);
  assert.equal(at(6, units(30), 2).unitsWas, null, 'back at the first counts: the dashed line goes');
});

test('a Railway slot shows the minutes of its run, read from the cell\'s run', () => {
  const now = Date.UTC(2026, 11, 24, 12, 0), since = now - 7 * 6e4;
  const places = throughputData({ tp: answer(now, 6), laneCfg: cfg, tickets: [{ id: 'X-1', lane: 'main', title: 'Work' }], now, tally: [],
    cells: { local: [null, null], remote: [], burstCells: [{ cell: 'c1', state: 'up', run: { ticket: 'X-1', step: 'build/make', since } }], limits: { remote: 0, burst: 2, maxCells: 4 } } }).places;
  const rail = places.find(p => p.id === 'burst');
  assert.equal(rail.slots[0][1], 7);
});
