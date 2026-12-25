import { test } from 'node:test';
import assert from 'node:assert/strict';
import { feed, burndown, outcomeFlow } from '../web/model/runs.js';
import { outcomeActivityHtml } from '../web/views/runs.js';

const now = new Date(2026, 5, 15, 12, 0, 0).getTime();
const H = 36e5, M = 6e4;
const R = (id, ticket, state, ago, took, more = {}) => ({ id, ticket, job: 'build', lane: 'a', state, started: now - ago, ended: took == null ? null : now - ago + took, owner: 'controller:22711:d403841c', ...more });
const byId = { T1: { id: 'T1', title: 'One', repo: 'r1', outcome: 'O1' }, T2: { id: 'T2', title: 'Two <b>', repo: 'r2', outcome: 'O1' } };
const outcomesById = { O1: { id: 'O1', title: 'Outcome one' } };
const runs = [
  R('T1#1', 'T1', 'done', 2 * H, 10 * M), R('T1#2', 'T1', 'failed', H, 4 * M, { lane: 'b' }),
  R('T2#1', 'T2', 'waiting', 30 * M, 2 * M, { owner: null }), R('T2#0', 'T2', 'done', 60 * H, M), R('T2#3', 'T2', 'running', 5 * M, null),
];

test('feed: waiting reads paused, repeats collapse, empty text is dropped', () => {
  const rs = [R('X#1', 'T1', 'waiting', 3 * H, M), R('X#2', 'T1', 'running', H, null), R('X#3', 'T1', 'running', 2 * H, null, { id: 'X#4' })];
  const details = { T1: { entries: [
    { kind: 'proof', at: now - 3 * H + M, body: { run: 'X#1', model: 'm1', costUsd: 0.5 } },
    { kind: 'question', at: now - H, body: { text: 'Which one?' }, source: 'engine' },
    { kind: 'answer', at: now - H / 2, body: { text: 'This one' }, source: 'ui' },
    { kind: 'note', at: now - H, body: { text: '   ' } },
  ] } };
  const all = feed(details, rs, { now }).flatMap(d => d.items);
  assert.ok(all.some(i => i.kind === 'Paused' && /m1/.test(i.meta) && /\$0\.50/.test(i.meta)));
  assert.equal(all.filter(i => i.kind === 'Started').length >= 1, true);
  assert.ok(all.find(i => i.kind === 'Started' && i.count === 3));
  assert.ok(all.every(i => i.run || String(i.text).trim()));
  assert.equal(all.find(i => i.kind === 'Answered').who, 'You');
  assert.deepEqual(feed(details, rs, { now, filter: 'questions' }).flatMap(d => d.items).map(i => i.kind).sort(), ['Answered', 'Asked']);
  assert.equal(feed(details, rs, { now, filter: 'failures' }).length, 0);
});

test('outcomeActivityHtml shows progress: a burndown, flow counts, and no per-ticket feed rows', () => {
  const o = { id: 'O1', title: 'Outcome one', kids: [{ ...byId.T1, stage: 'done' }, { ...byId.T2, stage: 'running' }] };
  const details = { T1: { entries: [{ kind: 'question', at: now - H, body: { text: 'Why?' } }] } };
  const h = outcomeActivityHtml(o, { details, runs, now, byId });
  assert.match(h, /<svg[^>]*class="rn-bd-plot"/); assert.match(h, /class="rn-bd-line"/);
  assert.match(h, /Tickets left/); assert.match(h, /Done, last 24 hours/); assert.match(h, /Failed runs/); assert.match(h, /Needs you/); assert.match(h, /Waits on a ticket/);
  assert.doesNotMatch(h, /rn-fr|act:filter|data-ticket=|Why\?/, 'no feed rows, no filter chips, no ticket lines');
  assert.doesNotMatch(h, /Two <b>/);
});

test('outcomeActivityHtml says what to do next: retry stopped tickets, else answer, else nothing stuck', () => {
  const kid = (id, stage) => ({ id, title: id, stage });
  const stopped = outcomeActivityHtml({ id: 'O<1', kids: [kid('A', 'stopped'), kid('B', 'stopped'), kid('C', 'waiting')] }, { runs: [], now });
  assert.match(stopped, /2 failed tickets need a retry/);
  assert.match(stopped, /href="#\/outcomes\/O%3C1\/tickets" data-act="tfilter:stopped"/);
  const asks = outcomeActivityHtml({ id: 'O1', kids: [kid('C', 'waiting')] }, { runs: [], now });
  assert.match(asks, /1 ticket waits on your answer/); assert.match(asks, /data-act="tfilter:needs"/);
  assert.match(outcomeActivityHtml({ id: 'O1', kids: [kid('D', 'running')] }, { runs: [], now }), /Nothing stuck/);
  assert.match(outcomeActivityHtml({ id: 'O1', kids: [] }, { runs: [], now }), /No tickets yet/);
});

const D = 24 * H;

test('burndown: tickets left fall at each done run end, rise when a ticket is added, and start the window at the outcome life', () => {
  const o = { id: 'O1', kids: [
    { id: 'A', stage: 'done' }, { id: 'B', stage: 'done' }, { id: 'C', stage: 'running' }, { id: 'N', stage: 'new' },
  ] };
  const rs = [
    R('A#1', 'A', 'failed', 3 * D, H), R('A#2', 'A', 'done', 2 * D, H),
    R('B#1', 'B', 'done', D, 2 * H),
    R('C#1', 'C', 'running', 5 * H, null),
  ];
  const details = { B: { entries: [{ kind: 'note', at: now - 3 * D, body: { text: 'made' } }] }, C: { entries: [{ kind: 'note', at: now - 2 * D - 5 * H, body: { text: 'made' } }] } };
  const b = burndown(o, { details, runs: rs, now });
  assert.equal(b.from, now - 3 * D, 'the window starts at the first run, not 14 days back');
  assert.equal(b.to, now);
  assert.equal(b.start, 3, 'A and B start at the window start; N has no data and counts from it too');
  assert.deepEqual(b.added, [now - 2 * D - 5 * H], 'C came in during the window');
  assert.deepEqual(b.finished, [now - 2 * D + H, now - D + 2 * H]);
  assert.equal(b.left, 2, 'C and N are left');
  assert.deepEqual(b.steps.map(s => s.left), [3, 4, 3, 2, 2]);
  assert.equal(b.max, 4);
});

test('burndown: a long outcome shows the last 14 days; a done ticket reopened is not finished', () => {
  const o = { id: 'O1', kids: [{ id: 'A', stage: 'running' }, { id: 'B', stage: 'done' }] };
  const rs = [R('A#1', 'A', 'done', 40 * D, H), R('B#1', 'B', 'done', 30 * D, H)];
  const b = burndown(o, { runs: rs, now });
  assert.equal(b.from, now - 14 * D);
  assert.equal(b.start, 1, 'B finished before the window; A is open again');
  assert.deepEqual(b.finished, []);
  assert.equal(b.left, 1);
});

test('flow: finished in 24 h, stops and retries, time waiting on the owner, blocked now', () => {
  const kids = [
    { id: 'A', stage: 'done' }, { id: 'B', stage: 'stopped' }, { id: 'C', stage: 'waiting' },
    { id: 'W', stage: 'running' }, { id: 'K', stage: 'ready', blockers: ['C', 'A'] }, { id: 'L', stage: 'ready', blockers: ['A'] },
  ];
  const o = { id: 'O1', kids };
  const rs = [
    R('A#1', 'A', 'failed', 3 * D, H), R('A#2', 'A', 'done', 5 * H, H),
    R('B#1', 'B', 'failed', 2 * D, H), R('B#2', 'B', 'interrupted', D, H),
    R('W#1', 'W', 'waiting', 10 * H, H), R('W#2', 'W', 'running', 6 * H, null),
  ];
  const details = { C: { entries: [
    { kind: 'stage', at: now - 2 * D, body: { stage: 'waiting' } }, { kind: 'stage', at: now - 2 * D + 3 * H, body: { stage: 'running' } },
    { kind: 'stage', at: now - 2 * H, body: { stage: 'waiting' } },
  ] } };
  const f = outcomeFlow(o, { details, runs: rs, now });
  assert.equal(f.finished24, 1, 'A finished 4 hours ago');
  assert.equal(f.stops, 3, 'two failed runs and one interrupted run');
  assert.equal(f.retries, 2, 'A#1 and B#1 were each followed by another run');
  assert.equal(f.waitMs, 3 * H + 2 * H + 3 * H, 'C waited 3 h then 2 h to now; W paused 9 h ago and ran again 6 h ago');
  assert.equal(f.blocked, 1, 'K waits on C; L only on a done ticket');
  assert.equal(f.stopped, 1);
  assert.equal(f.asks, 1);
});

test('flow: a ticket asking now with no waiting stage or run counts from its last question', () => {
  const o = { id: 'O1', kids: [{ id: 'Q', stage: 'waiting', updated: now - 9 * H }] };
  const details = { Q: { entries: [
    { kind: 'note', at: now - 2 * D, body: { text: 'made' } },
    { kind: 'question', at: now - 3 * H, body: { text: 'Which?' } },
  ] } };
  assert.equal(outcomeFlow(o, { details, runs: [], now }).waitMs, 3 * H);
  assert.equal(outcomeFlow({ id: 'O1', kids: [{ id: 'Q', stage: 'waiting', updated: now - 9 * H }] }, { details: { Q: { entries: [{ kind: 'note', at: now - D, body: {} }] } }, runs: [], now }).waitMs, 9 * H);
});

test('burndown: a ticket closed outside the engine (no done run) still counts as done', () => {
  const now = 100 * 864e5;
  const o = { kids: [{ id: 'A', stage: 'done', updated: now - 2 * 864e5 }, { id: 'B', stage: 'done', updated: now - 30 * 864e5 }, { id: 'C', stage: 'ready' }] };
  const b = burndown(o, { runs: [{ ticket: 'C', state: 'running', started: now - 5 * 864e5 }], now });
  assert.equal(b.left, 1);
});

// A run the engine withdrew (end_reason 'withdrawn': a hot Mac, a change of order, a pause, a stop sign) is no failure.
test('a withdrawn run reads as stopped, with why, and counts as no failure anywhere', async () => {
  const { activity } = await import('../web/model/activity.js');
  const W = (id, more = {}) => R(id, 'T1', 'cancelled', 3 * H, 48e3, { end_reason: 'withdrawn', ...more });
  const rs = [W('S#1'), W('S#2'), W('S#3'), W('S#4'), W('S#5'), W('S#6')];
  const stop = (run, reason, on = []) => ({ kind: 'stopped', key: `stopped:${run}`, at: now - 3 * H + 48e3, body: { run, reason, on } });
  const details = { T1: { entries: [stop('S#1', 'hot'), stop('S#2', 'order'), stop('S#3', 'pause'), stop('S#4', 'sign', ['T9']), stop('S#5', 'blocker', ['T7'])] } };
  const why = ['the Mac was hot', 'the order changed', 'the board was paused', 'a stop sign on T9', 'it waits for T7', 'the Mac was hot or the order changed'];
  const items = feed(details, rs, { now }).flatMap(d => d.items).filter(i => i.kind !== 'Started');
  assert.deepEqual(items.map(i => i.kind), Array(6).fill('Stopped'));
  for (const w of why) assert.ok(items.some(i => i.text === w && i.meta === '48 s'), w);
  assert.equal(feed(details, rs, { now, filter: 'failures' }).length, 0);
  assert.equal(feed(details, rs, { now, filter: 'runs' }).flatMap(d => d.items).filter(i => i.kind === 'Stopped').length, 6);
  const o = { id: 'O1', kids: [{ id: 'T1', stage: 'running' }] };
  assert.equal(outcomeFlow(o, { details, runs: rs, now }).stops, 0);
  const act = activity(details, rs, { now }).flatMap(d => d.items).filter(i => i.kind !== 'Started');
  assert.deepEqual(act.map(i => i.kind), Array(6).fill('Stopped'));
  for (const w of why) assert.ok(act.some(i => i.text === `T1 stopped after 48 s: ${w}`), w);
  assert.equal(activity(details, rs, { now, filter: 'runs' }).flatMap(d => d.items).filter(i => i.kind === 'Stopped').length, 6);
  const { runEndWord } = await import('../web/model/runs.js');
  assert.equal(runEndWord(rs[0]), 'Stopped');
  assert.equal(runEndWord(R('C#2', 'T1', 'cancelled', H, M)), 'Canceled');
  // A cancel that is not a withdrawal (the tracker stopped the ticket) still reads as it did.
  assert.equal(feed({}, [R('C#1', 'T1', 'cancelled', H, M)], { now }).flatMap(d => d.items).find(i => i.kind !== 'Started').kind, 'Failed');
});
