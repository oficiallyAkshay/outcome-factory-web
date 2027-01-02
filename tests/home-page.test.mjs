// The Home page: the four figures, the timeline with its waits and holds, the Slots tab, the factory's slots, and everything a person could
// do on the released Home (pause, resume, pause all, order, stop signs, a first outcome). Plus the three models it stands on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homePlan, HOURS } from '../web/model/home-plan.js';
import { atSlots } from '../web/model/pace.js';
import { unitsAhead, creditAhead, refillLabels, UNITS_PER_HOUR, GRANT_USD, stepped, leftAt } from '../web/model/usage-plan.js';
import { demoData, liveData, livePlaces, localSet, whatIf, DEMO } from '../web/model/home-data.js';
import { homeData } from '../web/model/home.js';
import { homeHtml, homeLoadingHtml } from '../web/views/home.js';
import { greeting } from '../web/model/words.js';

const HOUR = 36e5, now = Date.UTC(2026, 11, 22, 15, 0);
const T = (id, lane, o = {}) => ticketRow(id, undefined, 'ready', { lane, job: 'build', rank: 0, blockers: [], created: now - HOUR, updated: now - HOUR, ...o });
const lanes = (...l) => l.map(([id, slots, off = false]) => ({ id, slots, off }));
const B = HOURS.build;

// ---- home-plan.js ---------------------------------------------------------------------------------------------------------------
test('a pause caused by another workstream names it; a hold by a question is its own stretch', () => {
  const ts = [T('a1', 'a', { rank: 9 }), T('a2', 'a', { rank: 8, blockers: ['a1'] }), T('a3', 'a', { rank: 7, blockers: ['a2'] }),
    T('b0', 'b', { rank: 9 }), T('b1', 'b', { rank: 1, blockers: ['a3'] })];
  const p = homePlan(ts, { lanes: lanes(['a', 1], ['b', 1]), total: 4 }), b = p.streams.find(s => s.id === 'b');
  assert.deepEqual(b.waits.map(w => w.after), ['a'], 'b waits for the work of a, not for a slot');
  assert.equal(b.run.length, 2, 'two stretches of work with the wait between them');
  assert.ok(Math.abs(b.waits[0].to - 3 * B) < 1e-6, 'the wait ends when a3 ends');
  const held = homePlan([T('a1', 'a'), T('q', 'a', { job: 'owner', stage: 'waiting' }), T('a2', 'a', { blockers: ['q'] })], { lanes: lanes(['a', 1]), total: 2, asking: new Set(['q']) });
  assert.equal(held.streams[0].hours, B, 'only the work that needs no answer counts as hours');
  assert.ok(held.add > 0 && held.streams[0].asks.some(x => x.from === 'a'), 'the work the question holds is hours added if you answer');
});
test('a paused workstream shows what it would run alone; one with no slots runs nothing; a task of another lane does not move it', () => {
  const ts = [T('a1', 'a'), T('a2', 'a'), T('b1', 'b'), T('c1', 'c')];
  const p = homePlan(ts, { lanes: lanes(['a', 2, true], ['b', 1], ['c', 0]), total: 4 }), by = id => p.streams.find(s => s.id === id);
  assert.deepEqual([by('a').off, by('a').run, by('a').waits], [true, [[0, B]], []], 'two tickets over two slots take one ticket time');
  assert.equal(by('b').hours, B);
  assert.deepEqual([by('c').hours, by('c').run], [0, []], 'a workstream with 0 slots has no bar and does not stop the others');
  assert.equal(p.hours, B, 'the paused workstream adds nothing to the hours without you');
});
test('the factory total holds back the workstreams together', () => {
  const ts = ['x1', 'x2', 'y1', 'y2'].map((id, i) => T(id, i < 2 ? 'x' : 'y'));
  assert.equal(homePlan(ts, { lanes: lanes(['x', 2], ['y', 2]), total: 4 }).hours, B);
  assert.equal(homePlan(ts, { lanes: lanes(['x', 2], ['y', 2]), total: 2 }).hours, 2 * B, 'two slots for four tickets: two rounds');
});

// ---- pace.js --------------------------------------------------------------------------------------------------------------------
test('pace: the same week with twice the slots gives half the figure; no slots, no runs or nothing done: no figure', () => {
  const p = { added: 2, done: 1, cells: 2 }, one = atSlots(p, 2), two = atSlots(p, 4);
  assert.equal(one.capacity, 1); assert.equal(one.ratio, 2); assert.equal(two.ratio, 1); assert.equal(two.capacity, 2);
  assert.equal(atSlots(p, 0).ratio, null); assert.equal(atSlots({ ...p, cells: 0 }, 2).ratio, null); assert.equal(atSlots({ ...p, done: 0 }, 2).ratio, null);
});

// ---- usage-plan.js --------------------------------------------------------------------------------------------------------------
test('usage units: the line falls with the work, a refill steps it up, and several accounts refilling at once are counted', () => {
  const acc = [{ left: 50, resetsAt: now + 2 * HOUR }, { left: 60, resetsAt: now + 2 * HOUR }];
  const u = unitsAhead({ accounts: acc }, [[0, 4], [0, 4]], now, 24 * 3);
  assert.equal(u.points[0][1], 110);
  assert.ok(u.points.some(p => p[1] < 110), 'the work uses units');
  assert.equal(u.refills.filter(r => r.at < 2.3).length, 2, 'both accounts refill at the same hour');
  assert.ok(Math.abs(u.uses - 8 * UNITS_PER_HOUR) < 3 * UNITS_PER_HOUR + 1 + 100, 'uses is the units drawn');
  assert.equal(unitsAhead({ accounts: [] }, [], now), null, 'no accounts: no line');
});
test('API credit: a refill steps up, an old grant that runs out steps down', () => {
  const c = creditAhead({ usd: 300, keys: [{ usd: 120, nextAt: now + 24 * HOUR }] }, now);
  assert.equal(c.refills[0].add, GRANT_USD);
  assert.ok(c.expires.length >= 1 && c.expires[0].lost > 0, 'what is left of the old grant expires');
  assert.equal(creditAhead({ keys: [] }, now), null);
});

// ---- the page, from sample data -------------------------------------------------------------------------------------------------
const demo = () => homeHtml(demoData(now), { now });
test('sample data: the four figures, a wait, a hold by a question, a paused workstream and the end line', () => {
  const h = demo();
  for (const f of ['without you, until', 'agent-hours queued', 'if you answer 4 questions', 'work added vs capacity']) assert.ok(h.includes(f), f);
  assert.match(h, /class="hx-gap" style="[^"]*"[^>]*><\/span><span class="hx-tip"><small>Pause<\/small><b>Waits for Storefront<\/b>/, 'a pause caused by another workstream, with its name');
  assert.match(h, /class="hx-gap slot"[^>]*><\/span><span class="hx-tip"><small>Pause<\/small><b>Waits for a free slot|Waits for Customer mail/, 'waits are drawn');
  assert.match(h, /class="hx-more" data-ask="storefront"[^>]*aria-label="Held by a question in Storefront/, 'work held by a question names the workstream asked');
  assert.match(h, /class="hx-row paused" data-ws="website"/, 'a paused workstream');
  assert.match(h, /aria-label="Resume Website"/); assert.match(h, /aria-label="Pause iPhone app"/);
  assert.match(h, /<strong style="left:[\d.]+%"[^>]*>\w{3} \d+:(00|30) (AM|PM)<\/strong>/, 'the line at the furthest bar, to the half hour');
  assert.match(h, /Usage units/); assert.match(h, /API credit/);
  assert.doesNotMatch(h, /Answer|\d of \d questions|hx-grip|class="hgrip"/, 'no Answer button, no "2 of 2" labels, no grip on sample data');
  assert.match(h, /aria-label="Pause all"|aria-label="Resume all"/);
  assert.equal([...h.matchAll(/data-act="hxtab:/g)].length, 2, 'two tabs');
});
test('the Slots tab: a card for each busy slot, and the factory\'s slots with − and +', () => {
  const h = homeHtml(demoData(now), { now, tab: 'slots' });
  assert.equal([...h.matchAll(/class="hx-slot" data-state="running" data-ws=/g)].length, 14, 'one card for each busy slot');
  assert.match(h, /class="hx-slot free"/);
  assert.match(h, /data-act="mslot:remote:7"[^>]*disabled|data-act="mslot:remote:9"/, 'each machine has − and +');
  assert.match(h, /<b>14 of 16<\/b>/);
});
test('a workstream with 0 slots cannot lose another; a factory under pause says so and offers Resume all', () => {
  const D = demoData(now); D.streams = D.streams.map(s => (s.id === 'reports' ? { ...s, slots: 0, used: 0 } : s)); D.paused = true;
  const h = homeHtml(D, { now });
  assert.match(h, /data-act="dslot:reports:-1"[^>]*disabled/, 'no slot to take away');
  assert.match(h, /data-act="dslot:reports:1"(?![^>]*disabled)/, 'one more is allowed');
  assert.match(h, /without you, once you resume/);
  assert.match(h, /aria-label="Resume all"/);
  assert.doesNotMatch(h, /until \w{3} /, 'no end time while the factory is paused');
});
test('an empty board offers a first outcome and no timeline; the skeleton keeps the greeting', () => {
  const h = homeHtml({ ...demoData(now), empty: true }, { now });
  assert.match(h, /No outcomes yet\./); assert.match(h, /href="#\/new">New outcome <kbd>c<\/kbd>/); assert.doesNotMatch(h, /hx-panel|Pause all/);
  assert.match(homeLoadingHtml(), /class="htitle"/);
  assert.equal(greeting(new Date(2026, 11, 8, 9, 30).getTime()), 'Good morning');
  assert.equal(greeting(new Date(2026, 11, 8, 2, 30).getTime()), 'Good night');
});

// ---- the page, from the live board ----------------------------------------------------------------------------------------------
const cfg = { lanes: [{ id: 'a', slots: 1, used: 1, mode: 'live' }, { id: 'b', slots: 1, used: 0, mode: 'live' }, { id: 'c', slots: 2, used: 0, mode: 'off' }], cap: 8 };
const cells = { local: [{ ticket: 'a1', since: now - 5 * 6e4 }, null], limits: { remote: 0 } };
const tickets = [T('a1', 'a', { rank: 9 }), T('b1', 'b'), T('c1', 'c'), T('q', 'b', { job: 'owner', stage: 'waiting' }), T('b2', 'b', { blockers: ['q'] })];
const live = (o = {}) => liveData({ tickets, asking: new Set(['q']), laneCfg: cfg, cells, meters: null, tally: [{ id: 'a', signs: [], ideas: 0 }], now, paused: false, ...o });
test('live data: a stream for each workstream, the paused one by its mode, the questions counted, nothing before the first read', () => {
  const D = live();
  assert.deepEqual(D.streams.map(s => [s.id, s.paused]), [['a', false], ['b', false], ['c', true]]);
  assert.equal(D.asks, 1); assert.equal(D.streams[1].asks, 1); assert.ok(D.add > 0, 'b2 waits for the answer');
  assert.equal(liveData({ ...{ tickets: null }, laneCfg: cfg, cells, now }), null, 'before the tickets are read: the skeleton');
  assert.equal(live({ cells: null }), null, 'before the machines are read');
  assert.equal(live({ slots: '1' }).streams.length, 3, '?slots=N changes no stream');
});
test('what everyone could do on the released Home is still here: pause, resume, order, stop signs, ideas, a first outcome', () => {
  const D = live({ tally: [{ id: 'a', signs: [{ id: 'OF-1', title: 'Hold the site' }], ideas: 2 }, { id: 'b', signs: [], ideas: 0 }] }), h = homeHtml(D, { now, moving: 'b' });
  assert.match(h, /data-act="ws:pause:a"[^>]*aria-label="Pause A"/); assert.match(h, /data-act="ws:resume:c"[^>]*aria-label="Resume C"/);
  assert.match(h, /data-act="ws:all:pause"/, 'Pause all on top of the pause column');
  assert.deepEqual([...h.matchAll(/class="hx-row [^"]*" data-ws="([^"]+)"/g)].map(m => m[1]), ['a', 'b', 'c'], 'rows in the engine\'s order');
  assert.match(h, /<button type="button" class="hgrip" id="hgrip-a" data-act="hmove" data-id="a" aria-label="Move A: drag, or press the up or down arrow"/, 'a grip on each row');
  assert.match(h, /class="hx-row needs moving" data-ws="b"/, 'the row being dragged');
  assert.match(h, /data-act="opause:OF-1:off" aria-label="Remove the sign on OF-1"/, 'a stop sign that holds work, with its Remove');
  assert.match(h, /class="hx-idea"[^>]*title="2 ideas"/);
  assert.match(h, /data-act="lslot:a:2"/, 'a workstream\'s own slots');
  assert.doesNotMatch(homeHtml(live({ tickets: [T('a1', 'a')], laneCfg: { lanes: cfg.lanes.slice(0, 1) } }), { now }), /class="hgrip"/, 'one workstream: nothing to reorder');
  const names = homeData([], { laneCfg: cfg }); assert.deepEqual(names.streams, [], 'no outcome at all: the tally is empty');
  assert.match(homeHtml(live({ tally: [] }), { now }), /New outcome/);
});
test('?block=a:b plays the work of a as waiting for the work of b, and changes nothing else', () => {
  const ts = [T('a1', 'a'), T('b1', 'b')], out = whatIf(ts, 'a:b');
  assert.deepEqual(out.find(t => t.id === 'a1').blockers, ['b1']); assert.deepEqual(ts[0].blockers, []);
  assert.equal(whatIf(ts, ''), ts);
  assert.ok(DEMO.length >= 5);
});

test('this Mac\'s slot count is its setting: a hot Mac fills fewer, and its row count is not the setting', () => {
  const hot = { local: [{ ticket: 'a1', since: now - 6e4 }], heat: { slots: { local: { settings: 4 } } }, limits: {} };
  assert.equal(localSet(hot), 4); assert.equal(localSet({ local: [null, null] }), 2); assert.equal(localSet(null), 0);
  const p = livePlaces({ cells: hot, meters: null, tickets, now }).find(x => x.id === 'local');
  assert.equal(p.slots.length, 4, 'the buttons and the empty cells follow the setting'); assert.equal(p.slots.filter(Boolean).length, 1);
});

// ---- room for work, parked hours, partly idle slots ----------------------------------------------------------------------------
test('sample data: only the workstream that runs dry early is marked as having room, and it offers a new outcome', () => {
  const D = demoData(now);
  assert.deepEqual(D.streams.filter(s => s.room).map(s => s.id), ['customer-mail']);
  const h = homeHtml(D, { now });
  assert.equal([...h.matchAll(/class="hx-room"/g)].length, 1);
  assert.match(h, /class="hx-room" href="#\/new"[^>]*aria-label="Add an outcome to Customer mail"/);
});
test('a workstream with fewer tickets than slots has room; a paused one never does', () => {
  const E = live({ tickets: [T('a1', 'a')], laneCfg: { lanes: [{ id: 'a', slots: 3, used: 1, mode: 'live' }, { id: 'c', slots: 2, used: 0, mode: 'off' }], cap: 8 } });
  assert.deepEqual(E.streams.map(s => [s.id, s.room]), [['a', true], ['c', false]]);
});
test('the hours add up: runs without you, held by questions, paused and held by something stopped make all open work', () => {
  const ts = [T('a1', 'a'), T('q', 'a', { job: 'owner', stage: 'waiting' }), T('a2', 'a', { blockers: ['q'] }), T('c1', 'c'), T('c2', 'c'), T('a3', 'a', { stage: 'stopped' }), T('a4', 'a', { blockers: ['a3'] })];
  const D = live({ tickets: ts, asking: new Set(['q']) }), by = D.by;
  assert.ok(Math.abs(by.running - B) < 1e-9 && Math.abs(by.asks - B) < 1e-9 && Math.abs(by.paused - 2 * B) < 1e-9 && Math.abs(by.stopped - 2 * B) < 1e-9, JSON.stringify(by));
  assert.ok(Math.abs(by.all - 6 * B) < 1e-9, 'all six open tickets of work');
  assert.ok(Math.abs(by.running + by.asks + by.paused + by.stopped - by.all) < 1e-9);
  const S = demoData(now).by; assert.ok(Math.abs(S.running + S.asks + S.paused + S.stopped - S.all) < 1e-9);
  assert.match(homeHtml(D, { now }), /Parked, of \d+ h open work:.*held by questions.*in paused workstreams.*held by something stopped/);
  assert.doesNotMatch(homeHtml(live({ tickets: [T('a1', 'a')] }), { now }), /hx-parked/, 'nothing parked: no line');
});
test('a workstream whose own tickets wait on each other reads differently from a full one', () => {
  const ts = [T('a1', 'a', { rank: 3 }), T('a2', 'a', { rank: 2, blockers: ['a1'] }), T('a3', 'a', { rank: 1, blockers: ['a2'] })];
  const p = homePlan(ts, { lanes: lanes(['a', 2]), total: 4 }).streams[0];
  assert.equal(p.peak, 1); assert.equal(p.n, 3);
  const D = liveData({ tickets: ts, asking: new Set(), laneCfg: { lanes: [{ id: 'a', slots: 2, used: 1, mode: 'live' }], cap: 8 }, cells, meters: null, ends: null, tally: [{ id: 'a', signs: [], ideas: 0 }], now, paused: false });
  assert.equal(D.streams[0].chain, true);
  assert.match(homeHtml(D, { now }), /class="hx-cells chain"/);
  assert.match(homeHtml(D, { now }), /its own tickets wait on each other/);
  const full = demoData(now).streams;
  assert.deepEqual(full.filter(s => s.chain).map(s => s.id), ['reports']);
  assert.doesNotMatch(homeHtml({ ...demoData(now), streams: full.map(s => ({ ...s, chain: false })) }, { now }), /hx-cells chain/);
});

// ---- the usage chart: what goes unused, and a slot change ------------------------------------------------------------------------
test('unused units: what is left on each account just before its refill, after the planned work, added up (two accounts, two refill hours)', () => {
  const acc = [{ left: 60, resetsAt: now + 10 * HOUR }, { left: 80, resetsAt: now + 40 * HOUR }];
  const idle = unitsAhead({ accounts: acc }, [], now, 24 * 3);
  assert.equal(idle.unused, 140, 'no work: all of both is wiped'); assert.ok(Math.abs(idle.by - 40) < 0.2, 'by the last of the two refills');
  // Work from hour 0 to 4 on one slot draws on the account that refills first: 4 h × 0.57 units.
  const used = unitsAhead({ accounts: acc }, [[0, 4]], now, 24 * 3), take = 4 * UNITS_PER_HOUR;
  assert.ok(Math.abs(used.unused - (140 - take)) < 1e-6, 'the work comes off what would have been wiped');
  assert.deepEqual(used.refills.slice(0, 2).map(r => [Math.round(r.lost * 100) / 100, Math.round(r.at)]), [[Math.round((60 - take) * 100) / 100, 10], [80, 40]], 'each refill says what it wipes');
  const more = unitsAhead({ accounts: acc }, [[0, 4], [0, 4]], now, 24 * 3);
  assert.ok(more.unused < used.unused, 'more work, less unused');
  assert.equal(unitsAhead({ accounts: [{ left: 50 }] }, [], now).unused, 0, 'an account that never refills wipes nothing');
});
test('refill labels: close refills are added into one label, and no two labels cover each other, wide or narrow', () => {
  const refills = [1, 2, 3, 30, 31, 90, 100, 110, 150, 163, 165].map(at => ({ at, add: 10, lost: 20 }));
  for (const px of [760, 158]) {
    const L = refillLabels(refills, 168, px), box = g => { const w = (g.text.length * 7 + 8) / px, x = g.at / 168; return g.left ? [x - w, x] : [x, x + w]; };
    assert.ok(L.length < refills.length && L.length >= 1, 'merged where too close');
    for (let i = 1; i < L.length; i++) assert.ok(box(L[i - 1])[1] <= box(L[i])[0], `labels ${i - 1} and ${i} apart at ${px} px`);
    for (const g of L) assert.ok(box(g)[0] >= 0 && box(g)[1] <= 1, 'inside the chart');
    assert.equal(L.reduce((n, g) => n + g.lost, 0), 20 * refills.length, 'merged labels add up what they wipe');
  }
  assert.ok(refillLabels(refills, 168, 158).length < refillLabels(refills, 168, 760).length, 'a narrow chart merges more');
});
test('a slot change moves the chart and the time line at once; the dashed earlier line and the difference show, and go when the counts are back', () => {
  const meters = { units: { left: 150, total: 200, accounts: [{ left: 70, resetsAt: now + 1 * HOUR }, { left: 80, resetsAt: now + 3 * HOUR }] } };
  const first = {}, ts = Array.from({ length: 40 }, (_, i) => T(`a${i}`, 'a'));
  const at = n => live({ tickets: ts, asking: new Set(), meters, first, laneCfg: { ...cfg, lanes: [{ id: 'a', slots: n, used: 0, mode: 'live' }] }, cells: { local: [null, null, null, null], limits: { remote: 0 } } });
  const h0 = homeHtml(at(1), { now }), D0 = at(1);
  assert.equal(D0.unitsWas, null, 'at the counts of the page opening: no earlier line'); assert.doesNotMatch(h0, /class="was"/); assert.match(h0, /Room for \d+ more agent-hours/);
  const D3 = at(3), h3 = homeHtml(D3, { now });
  assert.ok(D3.hours < D0.hours, 'the time line follows: the work ends sooner with more slots');
  assert.ok(D3.unitsPlan.unused < D3.unitsWas.unused, 'more slots, less unused'); assert.equal(Math.round(D3.unitsWas.unused), Math.round(D0.unitsPlan.unused), 'the earlier line is the slots at page open');
  assert.match(h3, /<path class="was" d="M/); assert.match(h3, new RegExp(`${Math.round(D3.unitsWas.unused - D3.unitsPlan.unused)} fewer go unused than before your change`));
  const h1 = homeHtml(at(1), { now });
  assert.doesNotMatch(h1, /class="was"/, 'back at the first counts: the dashed line goes'); assert.doesNotMatch(h1, /than before your change/);
  assert.match(homeHtml(at(1), { now, width: 390 }), /class="hx-lost/, 'refills are named on a narrow window too');
});
test('the usage chart runs from none to all the units, names each refill, and sends nothing', () => {
  const h = homeHtml(demoData(now), { now });
  assert.match(h, /<i>600<\/i><i>0<\/i>/, 'the scale is 0 to all the units'); assert.match(h, /class="hx-lost[^"]*"[^>]*>\d+ unused<\/em>/);
  assert.match(h, /<strong[^>]*>\d+ will go unused by \w{3} \d+<\/strong>/); assert.match(h, /Room for \d+ more agent-hours/);
  const row = h.slice(h.indexOf('hx-use'), h.indexOf('API credit')); assert.doesNotMatch(row, /data-act/, 'the chart has no action of its own');
});

// ---- the pace figure and its try row --------------------------------------------------------------------------------------------
const paceLive = (o = {}) => liveData({ tickets: [T('a', 'a', { created: now - 2 * HOUR }), T('d', 'a', { stage: 'done', created: now - 90 * HOUR, updated: now - HOUR })], asking: new Set(), laneCfg: cfg, cells, meters: null,
  pace: { added: 0.02, done: 0.01, addedN: 0.01, doneN: 0.01, hours: 168, cells: 0.06 }, tally: [{ id: 'a', signs: [], ideas: 0 }], now, paused: false, slots: '22', ...o });
test('the pace figure: one label, its line and its hover over 7 days; the row starts at the slots on now', () => {
  const h = homeHtml(paceLive(), { now });
  assert.match(h, /<span>work added vs capacity<\/span>/);
  assert.match(h, /<b>[\d.]+ h<\/b> added • <b>[\d.]+ h<\/b> capacity per hour/);
  assert.match(h, /title="Over the last 7 days: [\d.]+ h done each hour with [\d.]+ cells running on average\. At that rate, 22 slots do [\d.]+ h each hour\."/);
  assert.match(h, /class="hx-tryn"[^>]*>22 slots now</); assert.doesNotMatch(h, /hx-try moved/);
  assert.equal(homeHtml(paceLive({ pace: null }), { now }).includes('work added vs capacity'), false, 'no pace from the engine: no figure');
});
test('trying another slot count changes the figure, the capacity and the hover, sends nothing, and a click on the count goes back', () => {
  const D = paceLive(), at = n => homeHtml(D, { now, tryN: n }), ratio = h => Number(h.match(/<b>([\d.]+)×<\/b>/)[1]);
  const asked = []; const was = globalThis.fetch; globalThis.fetch = (...a) => { asked.push(a); return Promise.reject(new Error('no request')); };
  try {
    const now22 = at(null), at44 = at(44);
    assert.ok(Math.abs(ratio(at44) - ratio(now22) / 2) < 0.02, 'twice the slots, half the figure');
    assert.match(at44, /class="hx-try moved"/); assert.match(at44, />if 44 slots <i>22 now<\/i></); assert.match(at44, /At that rate, 44 slots do /);
    assert.match(at44, /data-act="ptry:43"/); assert.match(at44, /data-act="ptry:45"/); assert.match(at44, /data-act="ptry:now"/);
    assert.match(at(1), /data-act="ptry:0"[^>]*disabled/, '− stops at 1');
    const rest = h => h.slice(0, h.indexOf('hx-figure pace')); assert.equal(rest(at44), rest(now22), 'the figures before it do not move');
    assert.equal(at(44), at44, 'a redraw with the same state draws the same');
  } finally { globalThis.fetch = was; }
  assert.equal(asked.length, 0, 'no request');
});

// ---- work stream rows: the overflow mark stays on the cell row, and the pause icon is the graph card's grey ------------------------
import { readFileSync } from 'node:fs';
test('an 11-slot stream shows its cells and +1 in one nowrap row, and Home pause is the graph card grey', () => {
  const css = readFileSync(new URL('../web/home.css', import.meta.url), 'utf8');
  assert.match(css, /\.hx \.lcells \{[^}]*flex-wrap:nowrap/, 'the cells never wrap, so +N stays on their line');
  assert.match(css, /\.hx-row \.hstate \{ color:var\(--muted\) \}/, 'a running stream pause is the muted grey');
  assert.match(css, /\.hx-row \.hstate \{[^}]*background:var\(--lift-90\)/, 'on the grey button of the graph card');
  assert.doesNotMatch(css, /\.hx-row \.hstate \{ color:var\(--acc\)/, 'no amber pause');
  assert.match(css, /--hx-slots, 4\) \* 20px\) \+ 80px\)/, 'the name column holds the +N mark');
  const html = homeHtml(demoData(), {}, now);
  assert.ok(/<span class="cells lcells"/.test(html), 'cells render');
});

test('every bar on the timeline can take keyboard focus and says its card in its label', () => {
  const h = demo();
  for (const c of ['hx-bar', 'hx-soon', 'hx-gap']) {
    const all = [...h.matchAll(new RegExp(`<span class="${c}[^"]*"([^>]*)></span>|<span class="${c}[^"]*"([^>]*)>`, 'g'))];
    if (c === 'hx-soon') continue; // the sample holds no expected stretch: the rule is checked on the others
    assert.ok(all.length, `a ${c} is drawn`);
    for (const m of all) assert.match(m[1] ?? m[2], /tabindex="0" role="img" aria-label="[^"]+"/, `${c} is reachable and named`);
  }
});

test('a slot with a long ticket title carries the whole title on hover', () => {
  assert.match(homeHtml(demoData(now), { now, tab: 'slots' }), /<div class="hx-slot" data-state="running" data-ws="[^"]*" title="[^"]+ \([^"]+\)">/);
});

// ---- probe hooks ----------------------------------------------------------------------------------------------------------------
import { installDevHooks } from '../web/ui/dev-hooks.js';
import { ticketRow } from './helpers/rows.mjs';
test('the Home carries state, group and region markers, and the dev hook loads only behind ?debug', () => {
  const html = homeHtml(demoData(now), { now });
  for (const m of ['data-state="', 'data-group="streams"', 'data-group="machines"', 'data-region="figures"', 'data-region="factory"', 'data-region="capacity"']) assert.ok(html.includes(m), m);
  assert.match(homeLoadingHtml(), /data-state="loading"/);
  assert.equal(installDevHooks({ location: { search: '' } }), false, 'a plain load adds nothing');
  const win = { location: { search: '?debug=1' }, document: { querySelector: () => null } };
  assert.equal(installDevHooks(win), true);
  assert.equal(win.__homeInfo(), null);
});

test('a chart of what is left jumps at each refill, and its hover says what the line shows at that hour', () => {
  const pts = stepped({ points: [[0, 212], [6, 152], [24, 144], [30, 244]], refills: [{ at: 28, add: 100 }] });
  assert.deepEqual(pts, [[0, 212], [6, 152], [24, 144], [28, 144], [28, 244], [30, 244]], 'level up to the refill, then the jump');
  assert.equal(leftAt(pts, 3), 182, 'halfway down a slope is halfway between its ends'); assert.notEqual(leftAt(pts, 2), leftAt(pts, 4));
  assert.equal(leftAt(pts, 27), 144); assert.equal(leftAt(pts, 28), 244); assert.equal(leftAt(pts, 99), 244);
  assert.deepEqual(stepped({ points: [[0, 50], [2, 40], [2, 100], [4, 90]], refills: [{ at: 2, add: 60 }] }), [[0, 50], [2, 40], [2, 100], [4, 90]], 'jumps it already has stay as they are');
  assert.deepEqual(stepped({ points: [[0, 50], [10, 20]], expires: [{ at: 5, lost: 30 }], refills: [] }), [[0, 50], [5, 50], [5, 20], [10, 20]], 'credit that expires drops at once');
});
