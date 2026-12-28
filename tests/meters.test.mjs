// The machine meters: what the graph's strip shows from GET /api/meters, and an engine without the route showing none and no error.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { meters, metersReading, machineNames, history, HISTORY_MS } from '../web/model/meters.js';
import { metersHtml } from '../web/views/meters.js';
import { missingHtml } from '../web/views/status.js';
import { readMeters } from '../web/ctl/meters-read.js';
import { S } from '../web/core/store.js';
import { graphHtml } from '../web/views/graph-chrome.js';
import { dispatcher } from '../web/core/dispatch.js';
import { KEYS } from '../web/core/persist.js';
import '../web/ctl/graph.js';
import { readFileSync } from 'node:fs';
import { makeEnv, clickOn } from './fe-env.mjs';

const GB = 1024 ** 3, NOW = Date.parse('2026-01-10T12:00:00Z');
const reading = (more = {}) => ({
  at: NOW, host: { cores: 10 }, cpu: { busy: 21 }, load: { one: 12, five: 8, fifteen: 6 }, memory: { total: 16 * GB, free: 4 * GB }, disk: { total: 460 * GB, free: 40 * GB },
  thermal: { state: 'cool', since: NOW - 60_000, exact: false, from: 'engine' },
  units: { total: 400, left: 135, used: 165, unread: 100, accounts: [{ label: '2', left: 5, resetsAt: NOW + 864e5 }], out: [{ label: '4', why: 'needs a login' }] },
  credit: { usd: 603.26, keys: [{ label: '1', usd: 603.26, nextAt: null }, { label: '2', usd: 0, nextAt: null }], asOf: NOW },
  ...more,
});
const by = list => Object.fromEntries(list.map(x => [x.key, x]));

test('the bar figures: processor, load, memory used, disk free, hot or cool, units and credit', () => {
  const m = by(meters(reading(), { slots: { used: 2, total: 6 } }));
  assert.deepEqual(['cpu', 'load', 'ram', 'disk', 'thermal', 'units', 'credit'].map(k => m[k].value), ['21%', '12.0', '75%', '8.7%', 'Cool', '135/400', '$603']);
  assert.equal(m.load.card.head, '1.20 per core');
  assert.match(m.load.card.sub, /work waits for a core · rising/);
  assert.equal(m.thermal.card.head, 'Cool: new runs can start');
  assert.deepEqual(m.thermal.card.tables[0].rows.at(-1), ['Slots now', '2 of 6']);
});

test('the hot or cool card names heat as why the slots are lower, from the engine\'s heat cap', () => {
  const m = by(meters(reading({ thermal: { state: 'hot', since: NOW - 60_000, exact: false, from: 'engine' } }), { slots: { used: 2, total: 3, settings: 6, why: 'hot' } }));
  assert.deepEqual(m.thermal.card.tables[0].rows.slice(-2), [['Slots now', '2 of 3'], ['Why fewer', '3 of 6 slots: Mac is hot']]);
});

test('disk is amber under 15% free and red at 7.5% or less; no other machine figure takes a colour by value', () => {
  const at = free => by(meters(reading({ disk: { total: 1000, free } }))).disk.tone;
  assert.deepEqual([at(200), at(149), at(75)], ['', 'warn', 'bad']);
  assert.ok(!by(meters(reading({ cpu: { busy: 99 } }))).cpu.tone);
});

test('a figure the engine does not send is left out; one it could not read says why and shows no number', () => {
  const m = by(meters(reading({ units: undefined, cpu: null, credit: { error: 'the command failed' }, thermal: { reading: true } })));
  assert.ok(!m.units && !m.cpu);
  assert.deepEqual([m.credit.value, m.credit.card.note, m.thermal.value], ['–', 'Could not read: the command failed.', 'Reading…']);
  assert.deepEqual(meters(null), []);
  assert.equal(metersHtml([]), '');
});

// The strip lies under the graph tools, and the graph's first view starts its cards under it (camera.js seenTop). Drawn empty
// until the first reading, it would let the cards open under it at 1000 px: so it holds every figure, Reading…, until then.
test('before the first reading the strip holds every figure as Reading…, in its final shape', () => {
  const r = metersReading(), full = meters(reading());
  assert.deepEqual(r.map(x => [x.key, x.label, x.group]), full.map(x => [x.key, x.label, x.group]));
  assert.ok(r.every(x => x.value === 'Reading…' && x.faint));
  assert.match(metersHtml(r), /data-key="machine"[^]*data-key="limits"/);
});

test('the markup holds no clock: a held time is a span the page fills, and every value is escaped', () => {
  const html = metersHtml(meters(reading({ procs: { cpu: [{ name: '<img>', n: 1, pct: 3 }], memory: [] } })));
  assert.match(html, new RegExp(`data-since="${NOW - 60_000}" data-mode="dur"></span>\\+`));
  assert.match(html, /&lt;img&gt;/);
  assert.doesNotMatch(html, /<img>/);
});

test('the charts keep the last two minutes of reads', () => {
  let h = [];
  for (let i = 0; i <= 30; i++) h = history(h, reading({ at: NOW + i * 5000 }));
  assert.ok(h.length > 20 && h.at(-1).at - h[0].at < HISTORY_MS);
  assert.ok(by(meters(reading(), { hist: h })).cpu.card.chart.values.length > 20);
});

test('an engine without the route: no meters, no missing-route pill, and it is asked once', async () => {
  const env = makeEnv({});
  env.setRoute({ view: 'graph' });
  await readMeters(null);
  await readMeters(null);
  assert.equal(S.meters, null);
  assert.equal(env.sent('GET', /^meters/).length, 1);
  assert.equal(missingHtml(S.missing), '');
});

test('a read fills the state, a failed read keeps it, and a hidden page reads nothing', async () => {
  const env = makeEnv({ 'GET meters': reading() });
  env.setRoute({ view: 'graph' });
  await readMeters(null);
  assert.equal(S.meters.cpu.busy, 21);
  env.routes['GET meters'] = new Error('offline');
  await readMeters(null);
  assert.equal(S.meters.cpu.busy, 21);
  await readMeters({ visibilityState: 'hidden' });
  assert.equal(env.sent('GET', /^meters/).length, 2);
});

test('the meters sit in the graph tools and nowhere in the app header', () => {
  const html = graphHtml({ nodes: [], streams: [] }, { meters: true, ws: 'W' });
  assert.match(html, /role="toolbar"[^]*data-act="gmeters"[^]*data-garr[^]*id="meters"[^>]*data-own/);
  assert.doesNotMatch(readFileSync(new URL('../web/index.html', import.meta.url), 'utf8'), /id="meters"/);
});

test('the Meters switch: off removes the strip and stops the reads, is kept, and on reads again', async () => {
  const kept = new Map(), had = globalThis.localStorage;
  globalThis.localStorage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: k => kept.delete(k) };
  const press = () => dispatcher.dispatch('click', clickOn({ '[data-act]': { dataset: { act: 'gmeters' } } }));
  try {
    const env = makeEnv({ 'GET meters': reading() });
    env.setRoute({ view: 'graph' });
    press();
    await readMeters(null);
    assert.deepEqual([S.meterOn, kept.get(KEYS.meters), env.sent('GET', /^meters/).length], [false, '0', 0]);
    const off = graphHtml({ nodes: [], streams: [] }, { meters: S.meterOn, ws: 'W' });
    assert.match(off, /aria-checked="false" data-act="gmeters"/);
    assert.doesNotMatch(off, /id="meters"/);
    press();
    assert.deepEqual([S.meterOn, kept.get(KEYS.meters), env.sent('GET', /^meters/).length], [true, '1', 1]);
    env.setRoute({ view: 'home' });
    await readMeters(null);
    assert.equal(env.sent('GET', /^meters/).length, 1);
  } finally { globalThis.localStorage = had; }
});

const FAR = { name: 'Build Mac', host: { cores: 8 }, cpu: { busy: 53 }, load: { one: 4 }, memory: { total: 16 * GB, free: 8 * GB }, disk: { total: 460 * GB, free: 150 * GB }, thermal: { state: 'hot' }, asOf: NOW };

test('two machines: each has its own named row of the same five figures, and the limits are in neither', () => {
  const m = reading({ remote: FAR }), list = meters(m), of = g => list.filter(x => x.group === g);
  assert.deepEqual(of('remote').map(x => [x.label, x.value]), [['CPU', '53%'], ['Load', '4.0'], ['RAM', '50%'], ['Disk free', '33%'], ['Heat', 'Hot']]);
  assert.deepEqual(of('machine').map(x => x.label), of('remote').map(x => x.label));
  assert.equal(new Set(list.map(x => x.key)).size, list.length, 'no key twice');
  assert.doesNotMatch(JSON.stringify(of('remote')), /NaN|undefined|Slots now/);
  const html = metersHtml(list, machineNames(m));
  assert.match(html, /aria-label="This Mac"><b class="mtr-n">This Mac<[^]*aria-label="Build Mac"><b class="mtr-n">Build Mac<[^]*data-key="limits"><span class="mtr"/);
  assert.equal(machineNames({ remote: { error: 'x' } }).remote, 'Remote Mac');
  assert.equal(machineNames(reading()), null);
  assert.doesNotMatch(metersHtml(meters(reading()), null), /mtr-n/, 'one machine needs no name');
});

test('the other machine not read keeps its row and says why; its charts use its own reads', () => {
  const off = meters(reading({ remote: { error: 'the command failed' } })).filter(x => x.group === 'remote');
  assert.equal(off.length, 5);
  assert.ok(off.every(x => x.value === '–' && x.card.note === 'Could not read: the command failed.'));
  assert.deepEqual(metersReading(true).map(x => x.key), meters(reading({ remote: FAR })).map(x => x.key));
  let h = [];
  for (let i = 0; i < 3; i++) h = history(h, reading({ at: NOW + i * 5000, remote: FAR }));
  assert.deepEqual(by(meters(reading({ remote: FAR }), { hist: h }))['remote-cpu'].card.chart.values, [53, 53, 53]);
});
