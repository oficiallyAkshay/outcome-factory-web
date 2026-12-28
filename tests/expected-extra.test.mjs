// The work still to be filed: one factory rate per Done-when line, times each stream's open lines.
process.env.TZ = 'America/New_York'; // before any Date is made: the reader's own zone, here the engine's too
import test from 'node:test';
import assert from 'node:assert/strict';
import { expectedExtra, withExtra, maybeFinished, factsOf, MIN_OUTCOMES } from '../web/model/expected-extra.js';
import { ticketRow } from './helpers/rows.mjs';

const H = 36e5, now = 1000 * H, day = 24 * H;
const kid = (id, parent, created, more = {}) => ticketRow(id, parent, 'done', { created, kind: 'work', job: 'build', intent: 'closed', updated: now - H, ...more });
// Ten finished outcomes of two lines: one ticket at the start, three later, one later but cancelled.
const done = Array.from({ length: MIN_OUTCOMES }, (_, i) => [{ id: `O${i}`, stage: 'done', intent: 'closed', kind: 'work', updated: now - H, created: 0 },
  kid(`O${i}a`, `O${i}`, now - 3 * day), ...[1, 2, 3].map(n => kid(`O${i}l${n}`, `O${i}`, now - 2 * day)), kid(`O${i}x`, `O${i}`, now - 2 * day, { intent: 'cancelled', stage: 'stopped' })]).flat();
const open = [{ id: 'P', lane: 'a', stage: 'ready', intent: 'open', kind: 'work', created: now, updated: now, lines: [{ state: 'open' }, { state: 'met' }, { state: 'wait' }] }, kid('P1', 'P', now, { stage: 'ready', intent: 'open' })];
const facts = new Map(Array.from({ length: MIN_OUTCOMES }, (_, i) => [`O${i}`, { lines: 2, ended: now - H }]));

test('later tickets per line of finished outcomes, times the lines not met', () => {
  const x = expectedExtra([...done, ...open], facts, now, { ticketHours: .4 });
  assert.equal(x.perLine, 1.5); assert.equal(x.outcomes, MIN_OUTCOMES);
  assert.equal(x.by.get('a').lines, 2); assert.ok(Math.abs(x.by.get('a').hours - 1.2) < 1e-9);
});
test('no estimate from too few outcomes, or before their lines are read', () => {
  assert.equal(expectedExtra([...done.slice(6), ...open], facts, now, { ticketHours: .4 }), null);
  assert.equal(expectedExtra([...done, ...open], null, now, { ticketHours: .4 }), null);
});
test('an outcome that finished before the window does not count, though it was edited since', () => {
  assert.ok(maybeFinished(done, now).includes('O0'));
  const old = new Map(facts).set('O0', factsOf({ lines: [{}, {}], updated: now - H, runs: [{ ended: now - 9 * day }] }));
  assert.equal(expectedExtra([...done, ...open], old, now, { ticketHours: .4 }), null);
});
test('a paused stream keeps its own figure and is not in the total', () => {
  const x = { perLine: 1.5, outcomes: 12, by: new Map([['a', { lines: 9, hours: 9 }], ['b', { lines: 2, hours: 3 }]]) };
  const plan = { hours: 5, dry: 4, work: 6, freed: 2, add: 1, streams: [{ id: 'a', n: 3, work: 6, hours: 5, filed: [], soon: [], waits: [], asks: [], more: 2, lines: 2 }, { id: 'b', off: true }] };
  const d = withExtra({ streams: [{ id: 'a' }, { id: 'b', paused: true }] }, x, plan);
  assert.deepEqual(d.streams.map(s => s.extra.hours), [2, 3], 'a running stream counts only the lines that need no answer first');
  assert.equal(d.extra.hours, 2);
  assert.equal(d.freed, 2, 'what your answers free comes from the same plan');
});

test('each unbroken stretch ends with its own expected work, and later work starts after it', async () => {
  const { homePlan } = await import('../web/model/home-plan.js');
  const t = (id, x) => ticketRow(id, undefined, 'ready', { kind: 'work', job: 'build', lane: 'a', rank: 0, created: 0, blockers: [], ...x });
  const rows = [
    t('O1', { stage: 'waiting', job: 'review', order: 0, lines: [{ line: 1, state: 'open' }] }), t('K1', { parent: 'O1', line: 1 }),
    t('Z', { lane: 'b', order: 1, blockers: ['O1'] }), t('K2', { order: 2, blockers: ['Z'] }),
  ];
  const plan = homePlan(rows, { asking: new Set(), lanes: [{ id: 'a', slots: 1, off: false }, { id: 'b', slots: 1, off: false }], total: 2, hours: { build: 1, review: 1 }, each: 2, now: 0 });
  const s = plan.streams.find(x => x.id === 'a');
  assert.equal(s.soon.length, 1, 'only the stretch that holds the line has expected work');
  assert.equal(s.filed.length, 2, 'two stretches, with the wait on the other stream between them');
  assert.equal(s.filed[0][1], s.soon[0][0], 'the tail starts where the filed part of its stretch ends');
  assert.equal(r1(s.soon[0][1] - s.soon[0][0]), 2, 'as long as the line\'s expected hours');
  assert.ok(s.filed[1][0] > s.soon[0][1], 'the next stretch comes after the tail');
});
const r1 = n => Math.round(n * 10) / 10;

test('expected work of a line that only waits for its proof is in the first stretch, never alone between two proofs', async () => {
  const { homePlan } = await import('../web/model/home-plan.js');
  const t = (id, x) => ticketRow(id, undefined, 'ready', { kind: 'work', job: 'build', lane: 'a', rank: 0, created: 0, blockers: [], ...x });
  const line = { line: 1, state: 'open', text: 'It holds', proof: { trigger: { type: 'clock', every: 1, unit: 'days' }, window: { count: 1, unit: 'days' } }, mark: { state: 'waiting' }, at: 0 };
  const rows = [t('K0', { order: 1 }), t('O1', { stage: 'waiting', job: 'review', order: 0, lines: [line] }), t('K1', { parent: 'O1', line: 1, stage: 'done', intent: 'closed' }), t('K2', { order: 2, blockers: ['O1'] })];
  const s = homePlan(rows, { lanes: [{ id: 'a', slots: 2, off: false }], total: 2, hours: { build: 1, review: 1 }, each: 2, now: 0 }).streams[0];
  assert.deepEqual(s.soon.map(q => q[1] <= 3), [true], 'one tail, at the start');
  assert.equal(s.waits.filter(w => w.proof).length, 1, 'then one proof line to the work that waits for it');
});

test('proofs that run with no ticket left keep their lines after the last stretch, one after the other', async () => {
  const { homePlan } = await import('../web/model/home-plan.js');
  const t = (id, x) => ticketRow(id, undefined, 'ready', { kind: 'work', job: 'build', lane: 'a', rank: 0, created: 0, blockers: [], ...x });
  const line = (n, days) => ({ line: n, state: 'open', text: `Line ${n}`, proof: { trigger: { type: 'clock', every: 1, unit: 'days' }, window: { count: days, unit: 'days' } }, mark: { state: 'waiting' } });
  const rows = [t('K0', { order: 1 }), t('O1', { stage: 'waiting', job: 'review', order: 0, lines: [line(1, 1), line(2, 2)] }), t('K1', { parent: 'O1', line: 1, stage: 'done', intent: 'closed' })];
  const s = homePlan(rows, { lanes: [{ id: 'a', slots: 2, off: false }], total: 2, hours: { build: 1, review: 1 }, each: 2, now: 0 }).streams[0];
  assert.deepEqual(s.waits.map(w => [w.from, w.to, w.proof.line]), [[s.hours, 24, 'Line 1'], [24, 48, 'Line 2']]);
  assert.ok(s.soon.every(q => q[1] <= s.hours), 'no work between them');
});

test('the headline figures count filed and expected work, and say each part', async () => {
  const { homeHtml } = await import('../web/views/home.js'), { demoData } = await import('../web/model/home-data.js');
  const h = homeHtml({ ...demoData(0), work: 80, freed: 98, freedMore: 82, extra: { hours: 90, perLine: 1.6, outcomes: 99 } }, { now: 0 });
  assert.match(h, /<b>170 h<\/b><span>agent-hours queued<\/span><small[^>]*><b>80 h<\/b> filed • <b>~90 h<\/b> expected/);
  assert.match(h, /<b>\+180 h<\/b>[^]*?<b>98 h<\/b> filed • <b>~82 h<\/b> expected/);
});

test('only what can run next turn takes a slot: a sign, a later try and work a proof may file do not', async () => {
  const { homePlan, holdNow } = await import('../web/model/home-plan.js');
  const now = Date.UTC(2026, 11, 23, 22, 0), t = (id, x) => ticketRow(id, undefined, 'ready', { kind: 'work', job: 'build', lane: 'a', rank: 0, created: 0, blockers: [], ...x });
  assert.deepEqual(holdNow(t('x', { explain: 'held: the stop sign on OF-1' }), now, 1), { sign: true });
  assert.equal(holdNow(t('x', { explain: 'waits out a fault, then tries again: no luck: the next try is at 00:30 UTC.' }), now, 1).from, 2.5);
  assert.deepEqual(holdNow(t('x', { explain: 'Watching until 2027-02-01 10:00 UTC' }), now, 1), { far: true });
  assert.deepEqual(holdNow(t('x', { stage: 'running', explain: 'held: the stop sign on OF-1' }), now, 1), {});
  const plan = rows => homePlan(rows, { lanes: [{ id: 'a', slots: 1, off: false }], total: 1, hours: { build: 1, review: 1 }, each: 5, now });
  assert.equal(plan([t('A'), t('B', { explain: 'held: the stop sign on OF-1' })]).work, 1, 'a signed ticket is not work that runs without him');
  const late = [t('A', { order: 1 }), t('O', { stage: 'waiting', job: 'review', order: 0, lines: [{ line: 1, state: 'open' }] }), t('K', { parent: 'O', line: 1, stage: 'done', intent: 'closed' })];
  const p = plan(late);
  assert.equal(p.dry, 1, 'work only a proof can file does not keep the factory busy');
  assert.equal(p.streams[0].more, 5, 'but it is still counted as expected');
});

test('the answers figure also gives the clock hours the factory then runs', async () => {
  const { homeHtml } = await import('../web/views/home.js'), { demoData } = await import('../web/model/home-data.js');
  const h = homeHtml({ ...demoData(0), dry: 9, add: 4, asks: 15 }, { now: 0 });
  assert.match(h, /if you answer 15 questions<\/span><small[^>]*><b>13 h<\/b> without you, until /);
  assert.doesNotMatch(homeHtml({ ...demoData(0), asks: 0 }, { now: 0 }), /once every question is answered/, 'with no question there is nothing to answer');
});

test('a wait for a turn is read from the engine fields, from the sentence on an older engine, and a long one is a problem with its cause', async () => {
  const { holdNow, turnWords } = await import('../web/model/home-plan.js'), { heldCell } = await import('../web/model/cells.js');
  const now = Date.UTC(2026, 11, 23, 22, 0), t = x => ticketRow('x', undefined, 'ready', x);
  // Fixtures follow the WaitForTurn schema of the engine's OpenAPI (docs/openapi.json).
  const turn = (ms, over = {}) => ({ turn: true, service: 'github', kind: 'pr.new', since: now, until: now + ms, ms, problem: false, cause: null, ...over });
  const short = t({ wait: turn(0.25 * 36e5) }), long = t({ wait: turn(2 * 36e5, { problem: true, cause: 'queue' }) }), refused = t({ wait: turn(2 * 36e5, { problem: true, cause: 'refusal' }) });
  const old = t({ wait: { kind: 'turn', until: now + 2 * 36e5, cause: 'the lane has no free slot' } });
  assert.equal(holdNow(t({ wait: turn(5.1 * 36e5, { since: now - 5 * 36e5, until: now + 0.1 * 36e5 }) }), now, 1).problem, undefined, 'the engine says problem: false, so the time left does not decide');
  assert.deepEqual(holdNow(refused, now, 1), { from: 2, turn: true, problem: 'GitHub refused a write' });
  assert.deepEqual(holdNow(old, now, 1), { from: 2, turn: true, problem: 'the lane has no free slot' }, 'an older engine: kind turn and a sentence');
  assert.deepEqual(holdNow(short, now, 1), { from: 0.25, turn: true }, 'a short wait: counted as time, no fault, no sign');
  assert.deepEqual(holdNow(long, now, 1), { from: 2, turn: true, problem: 'the engine paces new pull requests' });
  assert.equal(turnWords(short, now), 'waits for its turn at 5:15 PM (15 min wait)');
  assert.equal(turnWords(long, now), 'waits too long for its turn, until 7:00 PM (2 h wait): the engine paces new pull requests');
  assert.equal(heldCell(turnWords(short, now)), 'p');
  assert.equal(heldCell(turnWords(long, now)), 'x');
  assert.equal(turnWords(t({}), now), null);
  assert.equal(holdNow(t({ explain: 'free slot on this machine' }), now, 1).from, 1, 'an older engine: the sentence');
});

test('Home counts a long wait for a turn as stopped work with its cause, and a short one as a short wait', async () => {
  const { homePlan } = await import('../web/model/home-plan.js');
  const now = Date.UTC(2026, 11, 23, 22, 0), row = (id, wait) => ticketRow(id, undefined, 'ready', { job: 'build', lane: 'a', wait });
  const run = w => homePlan([row('s', w)], { now, each: 0, total: 1, lanes: [{ id: 'a', slots: 1, off: false }] });
  const turn = (ms, over = {}) => ({ turn: true, service: 'github', kind: 'pr.new', since: now, until: now + ms, ms, problem: false, cause: null, ...over });
  const short = run(turn(0.25 * 36e5)), long = run(turn(2 * 36e5, { problem: true, cause: 'refusal' }));
  assert.deepEqual(short.problems, []);
  assert.ok(short.parked.stopped === 0);
  assert.deepEqual(long.problems, [{ id: 's', cause: 'GitHub refused a write' }]);
  assert.ok(long.parked.stopped > 0, 'a long wait is stopped work, never a short wait');
});

test("an engine sentence with a time holds its ticket until then, in the engine's own zone and in the older UTC form", async () => {
  const { holdNow } = await import('../web/model/home-plan.js');
  const now = Date.UTC(2026, 11, 23, 22, 0), hold = explain => holdNow(ticketRow('x', undefined, 'ready', { explain }), now, 1); // 5:00 PM here
  for (const [own, old, want] of [
    ['Watching until 5:00 PM on 25 Dec', 'Watching until 2026-12-25 22:00 UTC', { from: 48 }],
    ['Watching until 5:00 PM on 5 Jan 2027', 'Watching until 2027-01-05 22:00 UTC', { far: true }],
    ['looks again at 7:00 PM at what still runs', 'looks again at 00:00 UTC at what still runs', { from: 2 }],
    ['waits out a fault, then tries again: GitHub refused a write: the next try is at 6:30 PM.', 'waits out a fault, then tries again: GitHub refused a write: the next try is at 23:30 UTC.', { from: 1.5 }],
    ['looks again at 5:00 PM on 24 Dec at what still runs', 'looks again at 22:00 UTC at what still runs', null],
    ['the next try is at 4:00 PM.', 'the next try is at 21:00 UTC.', { from: 0 }],
  ]) {
    assert.deepEqual(hold(own), want ?? { from: 24 }, own);
    assert.deepEqual(hold(old), want ?? { from: 0 }, old);
  }
});
