import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asCancelled, laneFor, whyNot, summary, slotsText, heatNote, filingPlan, faultRows } from '../web/model/tickets.js';
import { stageWord, eta, ago, duration, DAY, dayLabel } from '../web/model/words.js';
import { splitWaits, openQuestion, rounds, options, tests as testsOf, asks, history } from '../web/model/questions.js';
import { nestData, graphData } from '../web/model/graph-data.js';
import { doneWhen, isOngoing, outcomes, planColumns, planOrder } from '../web/model/outcomes.js';
import { activity } from '../web/model/activity.js';
import { liveLine, shownState, factoryName, NAME_MAX } from '../web/model/status.js';
import { setAway, isAway, watchAway } from '../web/core/awayflag.js';
import { step } from '../web/model/lists.js';
import { parseHash, makeHash } from '../web/model/route.js';
import { ticketRow } from './helpers/rows.mjs';

// A fixed "now": noon, local time, so day labels do not depend on the zone.
const now = new Date(2026, 5, 15, 12, 0, 0).getTime();
const H = 36e5;
const T = (id, stage, more = {}) => ticketRow(id, undefined, stage, { title: `Ticket ${id}`, rank: 0, updated: now - H, blockers: [], job: 'build', ...more });

// ---- doneWhen / isOngoing ----------------------------------------------------------------------------------

test('doneWhen reads lines under a "Done when" heading', () => {
  const body = 'Intro\n\n## Done when\n- [x] Page loads\n- [ ] Errors drop\n- Plain line\n';
  assert.deepEqual(doneWhen(body), [
    { text: 'Page loads', met: true, now: null },
    { text: 'Errors drop', met: false, now: null },
    { text: 'Plain line', met: false, now: null },
  ]);
});

test('doneWhen accepts both headings, bare or with hashes, in any case', () => {
  assert.equal(doneWhen('Done when\n- [ ] a').length, 1);
  assert.equal(doneWhen('# DONE WHEN\n* [X] a')[0].met, true);
  assert.equal(doneWhen('### Kept true when\n- [ ] a')[0].text, 'a');
});

test("a line is watched only when the engine holds it at wait, never from words like 'for 7 days' or 'daily'", () => {
  const body = 'Done when\n- [ ] Stays up for 7 days\n- [ ] Daily check passes\n- [ ] Ships once';
  assert.deepEqual(doneWhen(body).map(l => l.watch), [undefined, undefined, undefined], 'the words alone say nothing');
  const due = now + 5 * 24 * H, next = now + 3 * H;
  const lines = [{ state: 'open', due }, { state: 'wait', value: '1.6 s', method: 'Median of 20 cold loads', next, due }, { state: 'met', value: 'yes', due: null }];
  const [a, b, c] = outcomes([T('P', 'ready', { body, lines }), T('P-1', 'ready', { parent: 'P' })], { now })[0].lines;
  assert.deepEqual([a.watch, b.watch, c.watch], [false, true, false]);
  assert.deepEqual([a.date, b.date, c.date], [due, due, null], 'each line carries its date');
  assert.deepEqual({ next: b.next, now: b.now, method: b.method }, { next, now: '1.6 s', method: 'Median of 20 cold loads' }, 'a wait carries its next look, last value and method');
  assert.equal('next' in a || 'method' in a, false, 'a line not at wait has no next look');
});

test('doneWhen splits "(now x)" off the text', () => {
  const [a, b] = doneWhen('Done when\n- [ ] Rate above 3.2% (now 2.7%)\n- [ ] Other (now never) more');
  assert.equal(a.text, 'Rate above 3.2%');
  assert.equal(a.now, '2.7%');
  assert.equal(b.now, null);
  assert.equal(b.text, 'Other (now never) more');
});

test('doneWhen stops at the next heading and at a blank line after lines', () => {
  assert.equal(doneWhen('Done when\n- [ ] a\n## Limits\n- [ ] b').length, 1);
  assert.equal(doneWhen('Done when\n- [ ] a\n\n- [ ] b').length, 1);
});

test('doneWhen allows a blank line before the first line, and skips non-list lines', () => {
  assert.deepEqual(doneWhen('Done when\n\n- [ ] a\nsome prose\n- [ ] b').map(l => l.text), ['a', 'b']);
});

test('doneWhen gives [] with no heading or odd input', () => {
  assert.deepEqual(doneWhen('- [ ] a'), []);
  assert.deepEqual(doneWhen(), []);
  assert.deepEqual(doneWhen(null), []);
  assert.deepEqual(doneWhen(''), []);
});

test('isOngoing: job, body line, or neither', () => {
  assert.equal(isOngoing({ job: 'ongoing' }), true);
  assert.equal(isOngoing({ body: 'Intro\nOngoing: yes\nKept true when' }), true);
  assert.equal(isOngoing({ body: '  ongoing : YES' }), true);
  assert.equal(isOngoing({ body: 'Ongoing: no' }), false);
  assert.equal(isOngoing({ body: 'Not ongoing: yes' }), false);
  assert.equal(isOngoing({ job: 'build', body: '' }), false);
  assert.equal(isOngoing(null), false);
  assert.equal(isOngoing(undefined), false);
});

// ---- outcomes ----------------------------------------------------------------------------------------------

test('outcomes groups children under their parent', () => {
  const tickets = [
    T('P', 'running', { body: 'Done when\n- [ ] a' }),
    T('P-1', 'done', { parent: 'P' }),
    T('P-2', 'running', { parent: 'P', blockers: ['P-1'] }),
    T('P-3', 'new', { parent: 'P', blockers: ['P-2'] }),
  ];
  const [o] = outcomes(tickets, { now });
  assert.equal(o.id, 'P');
  assert.equal(o.title, 'Ticket P');
  assert.equal(o.n, 3);
  assert.equal(o.d, 1);
  assert.equal(o.seg, 'drn');
  assert.deepEqual(o.kids.map(k => k.id), ['P-1', 'P-2', 'P-3']);
  assert.equal(o.running.length, 1);
  assert.equal(o.reached, false);
});

test('outcomes keeps children whose parent the engine does not hold, under a stand-in head', () => {
  const tickets = [T('A', 'ready', { parent: 'XYZ-1' }), T('B', 'done', { parent: 'XYZ-1' })];
  const [o] = outcomes(tickets, { now });
  assert.equal(o.id, 'XYZ-1');
  assert.equal(o.head.synthetic, true);
  assert.deepEqual(o.kids.map(k => k.id).sort(), ['A', 'B']);
  assert.equal(o.reached, false);
});

test('outcomes groups by the outcome field when there are no parents', () => {
  const tickets = [
    T('A', 'done', { outcome: 'X', updated: now - 5 * H }),
    T('B', 'ready', { outcome: 'X', updated: now - 2 * H }),
    T('C', 'done', { outcome: 'Y' }),
    T('D', 'ready'),
  ];
  const os = outcomes(tickets, { now });
  assert.equal(os.length, 2);
  const x = os.find(o => o.id === 'X'), y = os.find(o => o.id === 'Y');
  assert.equal(x.title, 'X');
  assert.equal(x.head.synthetic, true);
  assert.equal(x.head.stage, 'running');
  assert.equal(x.updated, now - 2 * H);
  assert.equal(y.head.stage, 'done');
  assert.equal(y.reached, true);
});

test('outcomes: a top-level ticket with done-when lines and no children is an outcome', () => {
  const tickets = [T('P', 'ready', { body: 'Done when\n- [ ] a\n- [x] b' }), T('Q', 'ready', { body: 'plain' })];
  const os = outcomes(tickets, { now });
  assert.deepEqual(os.map(o => o.id), ['P']);
  assert.equal(os[0].n, 0);
  assert.equal(os[0].met, 1);
  assert.equal(os[0].lines.length, 2);
  assert.equal(os[0].reached, false);
  assert.equal(os[0].status, 'No tickets yet');
});

test('outcomes counts asks and running, including a waiting parent', () => {
  const tickets = [
    T('P', 'waiting'),
    T('P-1', 'waiting', { parent: 'P' }),
    T('P-2', 'running', { parent: 'P' }),
    T('P-3', 'running', { parent: 'P' }),
  ];
  const [o] = outcomes(tickets, { now });
  assert.deepEqual(o.asks.map(t => t.id), ['P-1', 'P']);
  assert.equal(o.running.length, 2);
});

test('outcomes: a waiting synthetic head is not an ask', () => {
  const [o] = outcomes([T('A', 'waiting', { outcome: 'X' })], { now });
  assert.deepEqual(o.asks.map(t => t.id), ['A']);
});

test('outcomes: kids follow plan order from blockers; seg groups one mark per ticket by state', () => {
  const tickets = [
    T('P', 'running', { body: 'Done when\n- [ ] a' }),
    T('P-3', 'stopped', { parent: 'P', blockers: ['P-2'] }),
    T('P-1', 'waiting', { parent: 'P' }),
    T('P-2', 'ready', { parent: 'P', blockers: ['P-1'] }),
    T('P-4', 'new', { parent: 'P', blockers: ['P-3'] }),
  ];
  const [o] = outcomes(tickets, { now });
  assert.deepEqual(o.kids.map(k => k.id), ['P-1', 'P-2', 'P-3', 'P-4']);
  // Cells read as a progress bar: done first, then in progress, needs you, failed, not started.
  assert.equal(o.seg, 'qxnn');
});

test('outcomes: held when every open child waits on something outside and nothing runs', () => {
  const tickets = [
    T('P', 'ready'),
    T('P-1', 'ready', { parent: 'P', blockers: ['Z'] }),
    T('P-2', 'ready', { parent: 'P', blockers: ['P-1', 'Z'] }),
    T('Z', 'ready', { title: 'Other work' }),
  ];
  const [o] = outcomes(tickets, { now });
  assert.equal(o.held, true);
  assert.equal(o.status, 'Waits on a check: Z Other work');
});

test('outcomes: not held when a child runs, when a blocker is done, or when the blocker is inside', () => {
  const base = [T('P', 'ready'), T('Z', 'ready')];
  const running = outcomes([...base, T('P-1', 'running', { parent: 'P', blockers: ['Z'] })], { now }).find(o => o.id === 'P');
  assert.equal(running.held, false);
  const doneBlocker = outcomes([T('P', 'ready'), T('Z', 'done'), T('P-1', 'ready', { parent: 'P', blockers: ['Z'] })], { now })[0];
  assert.equal(doneBlocker.held, false);
  const inside = outcomes([T('P', 'ready'), T('P-1', 'ready', { parent: 'P' }), T('P-2', 'ready', { parent: 'P', blockers: ['P-1'] })], { now })[0];
  assert.equal(inside.held, false);
});

test('outcomes: reached needs every child done and every line met', () => {
  const body = 'Done when\n- [x] a\n- [x] b';
  const yes = outcomes([T('P', 'ready', { body, updated: now - 3 * H }), T('P-1', 'done', { parent: 'P', updated: now - 3 * H })], { now })[0];
  assert.equal(yes.reached, true);
  assert.equal(yes.status, 'Reached');
  const unmet = outcomes([T('P', 'ready', { body: 'Done when\n- [x] a\n- [ ] b' }), T('P-1', 'done', { parent: 'P' })], { now })[0];
  assert.equal(unmet.reached, false);
  const noLines = outcomes([T('P', 'ready'), T('P-1', 'done', { parent: 'P' })], { now })[0];
  assert.equal(noLines.reached, true);
  const headDone = outcomes([T('P', 'done'), T('P-1', 'ready', { parent: 'P' })], { now })[0];
  assert.equal(headDone.reached, true);
});

test('outcomes: an ongoing outcome is never reached', () => {
  const tickets = [T('P', 'done', { job: 'ongoing', body: 'Kept true when\n- [x] a' }), T('P-1', 'done', { parent: 'P' })];
  const [o] = outcomes(tickets, { now });
  assert.equal(o.ongoing, true);
  assert.equal(o.reached, false);
  assert.equal(o.status, 'Holding');
  const [r] = outcomes([T('P', 'ready', { body: 'Ongoing: yes\nKept true when\n- [x] a' }), T('P-1', 'running', { parent: 'P' })], { now });
  assert.equal(r.ongoing, true);
  assert.equal(r.status, 'Checking now');
});

test('outcomes: status line says what is true; no clock without a live run', () => {
  const mk = (kids, opts) => outcomes([T('P', 'ready'), ...kids.map((s, i) => T(`P-${i + 1}`, s, { parent: 'P' }))], { now, ...opts })[0].status;
  assert.equal(mk(['ready', 'ready'], { avgMs: 30 * 60e3, slots: 2 }), 'Not started');
  assert.equal(mk(['running', 'ready']), 'P-1 Ticket P-1 marked in progress, no run'); // tracker only, no engine run
  assert.equal(mk(['ready', 'ready', 'done']), '');
  assert.equal(mk(['waiting', 'ready']), '');
  assert.equal(outcomes([T('P', 'ready', { body: 'Done when\n- [ ] a' })], { now })[0].status, 'No tickets yet');
  assert.doesNotMatch(mk(['running', 'ready'], { avgMs: 60e3 }), /left/);
});

test('outcomes: left exists only while a run is live, and counts open children', () => {
  const t = [T('P', 'ready'), T('P-1', 'running', { parent: 'P' }), T('P-2', 'done', { parent: 'P' }), T('P-3', 'ready', { parent: 'P' })];
  const runs = [{ ticket: 'P-1', state: 'running', started: now }];
  assert.equal(outcomes(t, { now, avgMs: 1000 })[0].left, null);
  assert.equal(outcomes(t, { now, runs })[0].left, null);
  assert.equal(outcomes(t, { now, avgMs: 1000, runs })[0].left, 2000);
  assert.equal(outcomes(t, { now, avgMs: 1000, slots: 0, runs })[0].left, 2000);
});

test('outcomes: updated is the newest of head and children', () => {
  const t = [T('P', 'ready', { updated: 10 }), T('P-1', 'ready', { parent: 'P', updated: 50 })];
  assert.equal(outcomes(t, { now })[0].updated, 50);
});

test('outcomes sort: reached last, ongoing after one-time, asks first, then newest', () => {
  const tickets = [
    T('R', 'done'), T('R-1', 'done', { parent: 'R' }),
    T('G', 'ready', { job: 'ongoing' }), T('G-1', 'ready', { parent: 'G' }),
    T('N', 'ready', { updated: now - 10 * H }), T('N-1', 'ready', { parent: 'N', updated: now - 10 * H }),
    T('M', 'ready', { updated: now - 1 * H }), T('M-1', 'ready', { parent: 'M', updated: now - 1 * H }),
    T('A', 'ready', { updated: now - 20 * H }), T('A-1', 'waiting', { parent: 'A', updated: now - 20 * H }),
  ];
  assert.deepEqual(outcomes(tickets, { now }).map(o => o.id), ['A', 'M', 'N', 'G', 'R']);
});

test('outcomes handles empty input', () => {
  assert.deepEqual(outcomes(), []);
  assert.deepEqual(outcomes([], { now }), []);
});

// ---- eta ---------------------------------------------------------------------------------------------------

test('eta wording', () => {
  assert.equal(eta(0), 'Under a minute');
  assert.equal(eta(-5), 'Under a minute');
  assert.equal(eta(NaN), 'Under a minute');
  assert.equal(eta(1), 'About 1 min');
  assert.equal(eta(10 * 6e4), 'About 10 min');
  assert.equal(eta(59 * 6e4), 'About 59 min');
  assert.equal(eta(H), 'About 1 h');
  assert.equal(eta(5.4 * H), 'About 5 h');
  assert.equal(eta(20 * H), 'About 1 day');
  assert.equal(eta(48 * H), 'About 2 days');
  assert.equal(eta(30 * H), 'About 1 day');
});

// ---- plan columns / order / map ----------------------------------------------------------------------------

const chain = [T('c', 'ready', { blockers: ['b'] }), T('a', 'ready'), T('b', 'ready', { blockers: ['a'] }), T('d', 'ready', { blockers: ['a'], rank: 5 })];

test('planColumns is one more than the deepest blocker', () => {
  assert.deepEqual(planColumns(chain), { c: 2, a: 0, b: 1, d: 1 });
  assert.deepEqual(planColumns([T('x', 'ready', { blockers: ['outside'] })]), { x: 0 });
  assert.deepEqual(planColumns([]), {});
  const diamond = [T('a', 'ready'), T('b', 'ready', { blockers: ['a'] }), T('c', 'ready', { blockers: ['a', 'b'] })];
  assert.equal(planColumns(diamond).c, 2);
});

test('planOrder sorts by column, then rank (high first), then id with numbers in order', () => {
  assert.deepEqual(planOrder(chain).map(k => k.id), ['a', 'd', 'b', 'c']);
  const flat = [T('P-10', 'ready'), T('P-2', 'ready'), T('P-1', 'ready', { rank: 3 })];
  assert.deepEqual(planOrder(flat).map(k => k.id), ['P-1', 'P-2', 'P-10']);
  const input = chain.slice();
  planOrder(input);
  assert.deepEqual(input.map(k => k.id), ['c', 'a', 'b', 'd']);
});

test('a blocker cycle does not hang and still places every ticket', () => {
  const cyc = [T('a', 'ready', { blockers: ['b'] }), T('b', 'ready', { blockers: ['a'] }), T('s', 'ready', { blockers: ['s'] })];
  const col = planColumns(cyc);
  assert.deepEqual(Object.keys(col).sort(), ['a', 'b', 's']);
  for (const v of Object.values(col)) assert.ok(Number.isInteger(v) && v >= 0);
  assert.equal(planOrder(cyc).length, 3);
  assert.equal(outcomes([T('P', 'ready'), ...cyc.map(c => ({ ...c, parent: 'P' }))], { now })[0].n, 3);
});

// ---- questions ---------------------------------------------------------------------------------------------

const q = (round, body = { text: `Q${round}` }, more = {}) => ({ ticket: 'X', kind: 'question', body, round, at: 100 * round, ...more });
const a = (round, text = `A${round}`) => ({ ticket: 'X', kind: 'answer', body: { text }, round, at: 100 * round + 50 });

test('openQuestion is the newest question without an answer', () => {
  assert.equal(openQuestion(), null);
  assert.equal(openQuestion([]), null);
  assert.equal(openQuestion([{ kind: 'note', body: {} }]), null);
  assert.equal(openQuestion([q(1)]).round, 1);
  assert.equal(openQuestion([q(1), a(1)]), null);
  assert.equal(openQuestion([q(1), a(1), q(2)]).round, 2);
  assert.equal(openQuestion([q(1), q(2), a(1)]).round, 2);
  assert.equal(openQuestion([q(1), q(2), a(2)]), null);
});

test('rounds pairs each question with its answer', () => {
  const r = rounds([q(1, { text: 'First', choices: ['x', 'y'], suggestion: 'x' }), a(1), q(2), { kind: 'note', body: {} }]);
  assert.equal(r.length, 2);
  assert.equal(r[0].text, 'First');
  assert.deepEqual(r[0].choices, ['x', 'y']);
  assert.equal(r[0].suggestion, 'x');
  assert.equal(r[0].answer.body.text, 'A1');
  assert.equal(r[1].answer, null);
  assert.deepEqual(r[1].choices, []);
  assert.equal(r[1].suggestion, null);
  assert.equal(r[1].at, 200);
  assert.deepEqual(rounds(), []);
  assert.equal(rounds([{ kind: 'question', round: 1 }])[0].text, '');
});

test('options: string choices get letter keys', () => {
  const o = options(q(1, { text: 't', choices: ['Red', 'Blue'] }));
  assert.deepEqual(o.map(x => [x.key, x.label, x.suggested]), [['A', 'Red', false], ['B', 'Blue', false]]);
  assert.deepEqual(o[0], { key: 'A', label: 'Red', detail: '', pros: [], cons: [], image: null, images: [], suggested: false });
});

test('options: object choices keep their fields and accept alternate names', () => {
  const o = options(q(1, { options: [
    { key: 'go', label: 'Go now', detail: 'fast', pros: ['quick'], cons: ['risky'], image: 'a.png' },
    { title: 'Wait', description: 'slow' },
    { text: 'Third' },
    {},
    null,
  ] }));
  assert.deepEqual(o[0], { key: 'go', label: 'Go now', detail: 'fast', pros: ['quick'], cons: ['risky'], image: 'a.png', images: ['a.png'], suggested: false });
  assert.equal(o[1].label, 'Wait');
  assert.equal(o[1].detail, 'slow');
  assert.equal(o[1].key, 'B');
  assert.equal(o[2].label, 'Third');
  assert.equal(o[3].label, 'D');
  assert.equal(o[4].label, 'E');
});

test('options: the suggestion matches by key, label or index', () => {
  const choices = [{ key: 'k1', label: 'One' }, { key: 'k2', label: 'Two' }, 'Three'];
  const sug = s => options(q(1, { choices, suggestion: s })).map(x => x.suggested);
  assert.deepEqual(sug('k2'), [false, true, false]);
  assert.deepEqual(sug('Three'), [false, false, true]);
  assert.deepEqual(sug(0), [true, false, false]);
  assert.deepEqual(sug(2), [false, false, true]);
  assert.deepEqual(sug(null), [false, false, false]);
  assert.deepEqual(sug('nope'), [false, false, false]);
  assert.deepEqual(options(q(1, { choices, suggested: 'k1' })).map(x => x.suggested), [true, false, false]);
});

test('options of nothing is empty', () => {
  assert.deepEqual(options(), []);
  assert.deepEqual(options({}), []);
  assert.deepEqual(options(q(1, { text: 'only' })), []);
});

test('tests returns the tests list or []', () => {
  const list = [{ name: 'n', values: { A: '1%' }, best: 'A' }];
  assert.equal(testsOf(q(1, { tests: list })), list);
  assert.deepEqual(testsOf(q(1, { tests: 'x' })), []);
  assert.deepEqual(testsOf(), []);
  assert.deepEqual(testsOf({}), []);
});

// ---- asks / history ----------------------------------------------------------------------------------------

test('asks lists waiting tickets oldest first with their outcome', () => {
  const tickets = [
    T('P', 'ready'),
    T('P-1', 'waiting', { parent: 'P', updated: 500 }),
    T('P-2', 'waiting', { parent: 'P', updated: 900 }),
    T('S', 'waiting', { updated: 100 }),
    T('P-3', 'running', { parent: 'P' }),
  ];
  const detail = {
    'P-1': { entries: [q(1, { text: 'a' }, { at: 800 })] },
    'P-2': { entries: [q(1, { text: 'b' }, { at: 300 })] },
  };
  const outs = outcomes(tickets, { now });
  const list = asks(tickets, detail, outs);
  assert.deepEqual(list.map(x => x.t.id), ['S', 'P-2', 'P-1']);
  assert.deepEqual(list.map(x => x.at), [100, 300, 800]);
  assert.equal(list[0].outcome, null);
  assert.equal(list[0].q, null);
  assert.equal(list[1].outcome.id, 'P');
  assert.equal(list[1].q.body.text, 'b');
});

test('asks works without details or outcomes', () => {
  const list = asks([T('A', 'waiting', { updated: 7 }), T('B', 'waiting')], {});
  assert.deepEqual(list.map(x => x.at), [7, now - H].sort((x, y) => x - y));
  assert.deepEqual(asks([T('A', 'ready')], {}), []);
  assert.equal(asks([{ id: 'Z', stage: 'waiting' }], {})[0].at, 0);
});

test('history drops questions and answers and puts the newest first', () => {
  const e = [{ kind: 'note', at: 1 }, q(1), a(1), { kind: 'finding', at: 2 }, { kind: 'proof', at: 3 }];
  assert.deepEqual(history(e).map(x => x.kind), ['proof', 'finding', 'note']);
  assert.deepEqual(history(), []);
  const src = [{ kind: 'note' }, { kind: 'plan' }];
  history(src);
  assert.deepEqual(src.map(x => x.kind), ['note', 'plan']);
});

// ---- activity / dayLabel -----------------------------------------------------------------------------------

test('dayLabel: today, yesterday, older', () => {
  assert.equal(dayLabel(now - 2 * H, now), 'Today');
  assert.equal(dayLabel(now - DAY, now), 'Yesterday');
  assert.equal(dayLabel(new Date(2026, 5, 10, 9).getTime(), now), 'Wednesday, Jun 10');
  assert.equal(dayLabel(new Date(2026, 5, 15, 0, 1).getTime(), now), 'Today');
});

test('activity merges entries and runs, newest first, grouped by day', () => {
  const details = {
    'P-1': { entries: [
      { kind: 'answer', body: { text: 'Go' }, round: 1, at: now - 2 * H, source: 'ui' },
      { kind: 'question', body: { text: 'Which?' }, round: 1, at: now - 3 * H },
      { kind: 'proof', body: { summary: 'Shipped it', images: ['i.png'] }, at: now - DAY },
      { kind: 'stage', body: { to: 'done' }, at: now - DAY - H },
      { kind: 'finding', body: { title: 'Found' }, at: now - 5 * DAY },
      { kind: 'note', body: { text: 'no time' } },
    ] },
    'P-2': null,
  };
  const runs = [{ id: 1, ticket: 'P-1', lane: 'main', state: 'done', started: now - 90 * 6e4, ended: now - 30 * 6e4 }, { id: 2, ticket: 'P-2', lane: null, state: 'failed', started: now - 10 * 6e4, ended: now - 5 * 6e4 }, { id: 3, ticket: 'P-3', state: 'running', started: now - 60e3, ended: null }];
  const paused = activity({}, [{ id: 9, ticket: 'P-9', state: 'paused', started: now - 2 * 6e4, ended: now - 6e4 }], { now })[0].items;
  assert.deepEqual(paused.map(i => i.kind), ['Paused', 'Started'], 'a paused run is a pause, not a failure');
  const days = activity(details, runs, { now });
  assert.deepEqual(days.map(d => d.label), ['Today', 'Yesterday', 'Wednesday, Jun 10']);
  const today = days[0].items;
  assert.deepEqual(today.map(i => i.kind), ['Started', 'Failed', 'Started', 'Finished', 'Started', 'Answered', 'Asked']);
  assert.deepEqual(today.map(i => i.at), [...today.map(i => i.at)].sort((x, y) => y - x));
  const answer = today.find(i => i.kind === 'Answered');
  assert.equal(answer.who, 'You');
  assert.equal(answer.text, 'Go');
  assert.equal(today.find(i => i.kind === 'Asked').who, 'Outcome Factory');
  assert.equal(today.find(i => i.ticket === 'P-2').text, 'P-2 failed after 5 min');
  assert.equal(today.find(i => i.kind === 'Finished').text, 'P-1 finished after 1 h 0 min');
  assert.equal(today.find(i => i.ticket === 'P-3').text, 'P-3 started in a lane');
  assert.equal(today.filter(i => i.ticket === 'P-3').length, 1);
  const y = days[1].items;
  assert.deepEqual(y.map(i => i.kind), ['Shipped', 'Moved']);
  assert.equal(y[0].text, 'Shipped it');
  assert.deepEqual(y[0].media, ['i.png']);
  assert.equal(y[1].text, 'P-1 moved to done');
  assert.equal(days[2].items[0].text, 'Found');
  assert.equal(days[2].items[0].kind, 'Learned');
});

test('activity filters', () => {
  const details = { X: { entries: [
    { kind: 'question', body: { text: 'q' }, round: 1, at: now - 5 * H },
    { kind: 'answer', body: { text: 'a' }, round: 1, at: now - 4 * H },
    { kind: 'proof', body: { text: 'p' }, at: now - 3 * H },
    { kind: 'finding', body: { text: 'f' }, at: now - 2 * H },
    { kind: 'note', body: { text: 'n' }, at: now - H },
  ] } };
  const runs = [{ ticket: 'X', lane: 'l', state: 'done', started: now - 60e3, ended: now - 30e3 }];
  const kinds = filter => activity(details, runs, { now, filter }).flatMap(d => d.items.map(i => i.kind));
  assert.equal(kinds('all').length, 7);
  assert.deepEqual(kinds('decisions'), ['Answered', 'Asked']);
  assert.deepEqual(kinds('shipped'), ['Shipped']);
  assert.deepEqual(kinds('learned'), ['Learned']);
  assert.deepEqual(kinds('runs'), ['Finished', 'Started']);
  assert.deepEqual(activity({}, [], { now }), []);
});

// ---- lanes -------------------------------------------------------------------------------------------------

test('laneFor prefers a lane that names the job or outcome', () => {
  const lanes = [
    { id: 'any', rank: 5 },
    { id: 'high', rank: 9 },
    { id: 'jobs', rank: 1, jobs: ['build'] },
    { id: 'out', rank: 1, outcomes: ['X'] },
    { id: 'both', rank: 0, jobs: ['build'], outcomes: ['X'] },
  ];
  assert.equal(laneFor(lanes, { job: 'build', outcome: 'X' }).id, 'both');
  assert.equal(laneFor(lanes, { job: 'build', outcome: 'Y' }).id, 'jobs');
  assert.equal(laneFor(lanes, { job: 'test', outcome: 'X' }).id, 'out');
  assert.equal(laneFor(lanes, { job: 'test', outcome: 'Y' }).id, 'high');
  assert.equal(laneFor([{ id: 'j', jobs: ['x'], rank: 1 }], { job: 'build' }), null);
  assert.equal(laneFor([], { job: 'build' }), null);
  const input = lanes.slice();
  laneFor(input, { job: 'build' });
  assert.equal(input[0].id, 'any');
});

test('whyNot: running and done give null', () => {
  assert.equal(whyNot(T('a', 'running'), [], {}), null);
  assert.equal(whyNot(T('a', 'done'), [], {}), null);
});

test('whyNot: stopped', () => {
  const w = whyNot(T('a', 'stopped'), [], {});
  assert.equal(w.tone, 'bad');
  assert.match(w.text, /^Its run failed\./);
});

test('a ticket cancelled on the tracker is its own stage, Cancelled, not a failure', () => {
  const c = asCancelled({ id: 'a', stage: 'stopped', intent: 'cancelled' });
  assert.equal(c.stage, 'cancelled');
  assert.equal(asCancelled({ id: 'b', stage: 'stopped', intent: 'open' }).stage, 'stopped');
  assert.equal(stageWord('stopped'), 'Failed');
  assert.equal(whyNot(c, [], {}).tone, 'neutral');
});

test('whyNot: an open question', () => {
  const w = whyNot(T('a', 'waiting'), [q(3)], {});
  assert.deepEqual(w, { tone: 'ask', text: 'It waits for your answer to question 3.' });
  assert.notEqual(whyNot(T('a', 'ready'), [q(3), a(3)], { lanes: [{ id: 'l', rank: 1, running: 0, max: 1 }] }).tone, 'ask');
});

test('whyNot: no job', () => {
  assert.deepEqual(whyNot(T('a', 'ready', { job: null }), [], {}), { tone: 'warn', text: 'No job is set, so no run can start.' });
});

test('whyNot: open blockers, known, unknown and done', () => {
  const byId = { b: T('b', 'running'), c: T('c', 'done') };
  const w = whyNot(T('a', 'ready', { blockers: ['b', 'c', 'zz'] }), [], { byId });
  assert.equal(w.tone, 'warn');
  assert.equal(w.text, 'It waits on b (Running), zz (unknown).');
});

test('whyNot: next in line, and paused', () => {
  const ctx = { next: [{ ticket: 'a', lane: 'main' }] };
  assert.deepEqual(whyNot(T('a', 'ready'), [], ctx), { tone: 'ok', text: 'Starts next in main.' });
  assert.equal(whyNot(T('a', 'ready'), [], { ...ctx, paused: true }).text, 'Starts next in main when Outcome Factory is no longer paused.');
});

test('whyNot: no lane takes the job', () => {
  const lanes = [{ id: 'l', rank: 1, jobs: ['other'], running: 0, max: 1 }];
  assert.equal(whyNot(T('a', 'ready'), [], { lanes }).text, 'No workstream takes job build.');
  assert.equal(whyNot(T('a', 'ready', { outcome: 'X' }), [], { lanes }).text, 'No workstream takes job build for outcome X.');
  assert.equal(whyNot(T('a', 'ready'), [], { lanes }).tone, 'bad');
});

test('whyNot: lane full, slots full', () => {
  const lane = { id: 'l', rank: 1, running: 2, max: 2 };
  assert.deepEqual(whyNot(T('a', 'ready'), [], { lanes: [lane] }), { tone: 'neutral', text: 'Lane l is full (2 of 2).' });
  const free = { ...lane, running: 0 };
  assert.equal(whyNot(T('a', 'ready'), [], { lanes: [free], slots: { used: 4, total: 4 } }).text, 'All 4 slots are in use.');
});

test('whyNot: others ahead, or ready', () => {
  const lane = { id: 'l', rank: 1, running: 0, max: 3 };
  assert.equal(whyNot(T('a', 'ready'), [], { lanes: [lane], next: [{ ticket: 'o', lane: 'l' }] }).text, '1 higher-ranked ticket goes first in l.');
  assert.equal(whyNot(T('a', 'ready'), [], { lanes: [lane], next: [{ ticket: 'o', lane: 'l' }, { ticket: 'p', lane: 'l' }, { ticket: 'q', lane: 'z' }] }).text, '2 higher-ranked tickets go first in l.');
  assert.deepEqual(whyNot(T('a', 'ready'), [], { lanes: [lane], slots: { used: 1, total: 4 } }), { tone: 'neutral', text: 'Ready. It starts at the next check.' });
});

// ---- summary -----------------------------------------------------------------------------------

test('summary: slots from stats, else from lanes; week counts recent done tickets', () => {
  const tickets = [T('a', 'done', { updated: now - 2 * DAY }), T('b', 'done', { updated: now - 8 * DAY }), T('c', 'ready'), T('d', 'done', { updated: now - 7 * DAY + 1 }), T('e', 'done', { updated: undefined })];
  const lanes = [{ id: 'l', running: 1, max: 2 }, { id: 'm', running: 2, max: 3 }];
  assert.deepEqual(summary(tickets, lanes, null, now), { used: 3, total: 5, week: 2 });
  assert.deepEqual(summary(tickets, lanes, { slots: { used: 1, total: 9 } }, now), { used: 1, total: 9, week: 2 });
  assert.deepEqual(summary([], [], {}, now), { used: 0, total: null, week: 0 });
});

test('summary: the engine\'s heat cap shows the lower total and names heat; no cap shows the Settings total and no note', () => {
  const hot = summary([], [], { slots: { used: 1, total: 6 }, heat: { settings: 6, total: 3, reason: 'hot' } }, now);
  assert.deepEqual(hot, { used: 1, total: 3, week: 0, settings: 6, why: 'hot' });
  assert.equal(slotsText(hot), 'Slots 1 of 3: Mac is hot');
  assert.equal(heatNote(hot), '3 of 6 slots: Mac is hot');
  for (const heat of [{ settings: 6, total: 6, reason: null }, undefined]) { // cool, or an engine with no Alpha or no heat field
    const s = summary([], [], { slots: { used: 1, total: 6 }, heat }, now);
    assert.deepEqual(s, { used: 1, total: 6, week: 0 });
    assert.equal(slotsText(s), 'Slots 1 of 6');
    assert.equal(heatNote(s), '');
  }
});

// ---- ago / dur / liveLine / step ---------------------------------------------------------------------------

test('ago', () => {
  assert.equal(ago(-1), '–');
  assert.equal(ago(NaN), '–');
  assert.equal(ago(Infinity), '–');
  assert.equal(ago(0), 'Just now');
  assert.equal(ago(44 * 1000), 'Just now');
  assert.equal(ago(45 * 1000), '1 min ago');
  assert.equal(ago(5 * 6e4), '5 min ago');
  assert.equal(ago(59 * 6e4), '59 min ago');
  assert.equal(ago(2 * H), '2 h ago');
  assert.equal(ago(35 * H), '35 h ago');
  assert.equal(ago(48 * H), '2 days ago');
});

test('dur', () => {
  assert.equal(duration(-1), '–');
  assert.equal(duration(NaN), '–');
  assert.equal(duration(0), '0 s');
  assert.equal(duration(59 * 1000), '59 s');
  assert.equal(duration(60 * 1000), '1 min');
  assert.equal(duration(59 * 6e4), '59 min');
  assert.equal(duration(H), '1 h 0 min');
  assert.equal(duration(H + 5 * 6e4), '1 h 5 min');
  assert.equal(duration(26 * H), '26 h 0 min');
});

test('liveLine', () => {
  assert.equal(liveLine('loading').word, 'Connecting');
  assert.deepEqual(liveLine('live'), { tone: 'ok', word: 'Live', text: '' });
  const p = liveLine('polling');
  assert.equal(p.tone, 'warn');
  assert.match(p.text, /every 5 seconds/);
  // The word for an engine that does not answer is Paused.
  assert.deepEqual(liveLine('offline', null), { tone: 'bad', word: 'Not answering', text: 'Outcome Factory does not answer.' });
  assert.equal(liveLine('anything').word, 'Not answering');
});

test('an engine that is away is named in the bar even while the stream still says it is connecting', () => {
  assert.equal(shownState('polling', true), 'offline');
  assert.equal(shownState('live', true), 'offline');
  assert.equal(shownState('polling', false), 'polling');
  assert.equal(shownState('offline', true), 'offline');
  const seen = []; watchAway(() => seen.push(isAway()));
  setAway(true); setAway(true); setAway(false);
  assert.deepEqual(seen, [true, false], 'the bar is asked to draw once for each change, not for each refused read');
  watchAway(null);
});

test('step moves through ids and clamps at the ends', () => {
  const ids = ['a', 'b', 'c'];
  assert.equal(step(ids, 'a', 1), 'b');
  assert.equal(step(ids, 'b', -1), 'a');
  assert.equal(step(ids, 'a', -1), 'a');
  assert.equal(step(ids, 'c', 1), 'c');
  assert.equal(step(ids, 'zz', 1), 'a');
  assert.equal(step(ids, null, -1), 'a');
  assert.equal(step([], 'a', 1), null);
});

// ---- address -----------------------------------------------------------------------------------------------

test('parseHash for every view', () => {
  assert.deepEqual(parseHash('#/outcomes/OF-40/plan/OF-46'), { view: 'outcomes', id: 'OF-40', tab: 'plan', ticket: 'OF-46' });
  assert.deepEqual(parseHash('#/outcomes/OF-40'), { view: 'outcomes', id: 'OF-40', tab: 'overview', ticket: null });
  assert.deepEqual(parseHash('#/outcomes/OF-40/bogus'), { view: 'outcomes', id: 'OF-40', tab: 'overview', ticket: null });
  assert.deepEqual(parseHash('#/outcomes'), { view: 'outcomes', id: null, tab: 'overview', ticket: null });
  assert.deepEqual(parseHash('#/needs/OF-46'), { view: 'needs', id: null, tab: null, ticket: 'OF-46' });
  assert.deepEqual(parseHash('#/needs'), { view: 'needs', id: null, tab: null, ticket: null });
  for (const v of ['learning', 'setup', 'new']) assert.deepEqual(parseHash(`#/${v}`), { view: v, id: null, tab: null, ticket: null });
  assert.equal(parseHash('#/runs').view, 'outcomes', 'the Runs page is gone: an old link lands on Outcomes');
  assert.equal(parseHash('').view, 'home', 'the workstream cards are home');
  assert.deepEqual(parseHash('#/home'), { view: 'home', id: null, tab: null, ticket: null });
  assert.equal(makeHash({ view: 'home' }), '#/home');
  assert.equal(parseHash(undefined).view, 'home');
  assert.equal(parseHash('#/').view, 'home');
  assert.equal(parseHash('#/nonsense').view, 'outcomes');
  assert.equal(parseHash('#/outcomes/a%2Fb/tickets/c%20d').id, 'a/b');
  assert.equal(parseHash('#/outcomes/a%2Fb/tickets/c%20d').ticket, 'c d');
});

test('makeHash and parseHash round-trip for every view', () => {
  const states = [
    { view: 'outcomes', id: null, tab: 'overview', ticket: null },
    { view: 'outcomes', id: 'OF-40', tab: 'overview', ticket: null },
    ...['overview', 'plan', 'tickets', 'activity'].map(tab => ({ view: 'outcomes', id: 'OF-40', tab, ticket: 'OF-46' })),
    ...['plan', 'tickets', 'activity'].map(tab => ({ view: 'outcomes', id: 'OF-40', tab, ticket: null })),
    { view: 'outcomes', id: 'a/b c', tab: 'plan', ticket: 'x#y' },
    { view: 'needs', id: null, tab: null, ticket: null },
    { view: 'needs', id: null, tab: null, ticket: 'OF-46' },
    ...['learning', 'setup', 'new'].map(view => ({ view, id: null, tab: null, ticket: null })),
    { view: 'graph', id: null, tab: null, ticket: null }, { view: 'graph', id: 'OF-40', tab: null, ticket: null }, { view: 'graph', id: 'OF-40', tab: null, ticket: 'OF-46' }, { view: 'graph', id: null, tab: null, ticket: 'OF-40' },
  ];
  for (const s of states) assert.deepEqual(parseHash(makeHash(s)), s, makeHash(s));
});

test('makeHash shapes', () => {
  assert.equal(makeHash({ view: 'outcomes' }), '#/outcomes');
  assert.equal(makeHash({ view: 'outcomes', id: 'A', tab: 'overview' }), '#/outcomes/A');
  assert.equal(makeHash({ view: 'outcomes', id: 'A', tab: 'plan' }), '#/outcomes/A/plan');
  assert.equal(makeHash({ view: 'outcomes', id: 'A', tab: 'overview', ticket: 'B' }), '#/outcomes/A/overview/B');
  assert.equal(makeHash({ view: 'needs', ticket: 'B' }), '#/needs/B');
  assert.equal(makeHash({ view: 'runs' }), '#/runs');
});

// ---- new outcome -------------------------------------------------------------------------------------------

const form = (more = {}) => ({ title: '  Raise signups  ', lines: ['Rate above 3%\nThe signup rate is above 3 percent.', '', 'No errors'], limits: [], repo: 'site', ongoing: false, plan: [], ...more });

test('filingPlan: the outcome with its lines, its title under the door\'s "Parent:" head, and no made-up id', () => {
  const p = filingPlan(form({ plan: [{ text: 'Measure it' }] }));
  assert.deepEqual(p.outcome, { title: 'Parent: Raise signups', goal: 'Raise signups', lines: ['Rate above 3%\nThe signup rate is above 3 percent.', 'No errors'] });
  assert.equal('key' in p, false, 'no key: the door keys the plan by its hash');
  assert.equal(filingPlan(form({ title: 'Parent: Already' })).outcome.title, 'Parent: Already');
  assert.equal(filingPlan(form({ key: 'ui-1' })).key, 'ui-1');
  assert.doesNotMatch(JSON.stringify(filingPlan(form({ plan: [{ text: 'A' }, { text: 'B' }] }))), /UI-|"id"/);
});

test('filingPlan: limits and ongoing go in the goal', () => {
  const p = filingPlan(form({ limits: ['No spend', 'No weekends'], ongoing: true }));
  assert.equal(p.outcome.goal, 'Raise signups\n\nOngoing: yes\n\nLimits\n- No spend\n- No weekends');
  assert.equal(filingPlan(form({ limits: undefined })).outcome.goal, 'Raise signups');
});

test('filingPlan: each step is a ticket on its line, the order as blockers, its line\'s title as its Done-when list', () => {
  const plan = [{ text: 'Design' }, { text: ' Build ', line: 3 }, { text: '   ' }, { text: 'Ship', line: 2 }];
  const t = filingPlan(form({ plan })).tickets;
  assert.deepEqual(t.map(x => x.key), ['step-1', 'step-2', 'step-3']);
  assert.deepEqual(t.map(x => x.title), ['Design', 'Build', 'Ship']);
  assert.deepEqual(t.map(x => x.line), [1, 2, null], 'row 3 is the second kept line; the empty row 2 is no line');
  assert.deepEqual(t.map(x => x.done), [['Rate above 3%'], ['No errors'], []]);
  assert.deepEqual(t.map(x => x.blockers), [[], ['step-1'], ['step-2']]);
  assert.deepEqual(t.map(x => x.repo), ['site', 'site', 'site']);
});

test('filingPlan: explicit "after" lists set the blockers', () => {
  const plan = [{ text: 'A' }, { text: 'B', after: [] }, { text: 'C', after: [1, 2] }, { text: 'D', after: [9, 4] }];
  assert.deepEqual(filingPlan(form({ plan })).tickets.map(t => t.blockers), [[], [], ['step-1', 'step-2'], []]);
});

test('faultRows: each fault of the door where it sits in the sheet', () => {
  assert.deepEqual(faultRows([{ ticket: 'plan:outcome', rule: 'title', text: 'no title' }, { ticket: 'plan:outcome', rule: 'line-title', text: 'short', line: 2 },
    { ticket: 'plan:step-3', rule: 'repository', text: 'no repo' }, { ticket: 'plan:outcome', rule: 'plan' }]), [
    { at: 'The outcome', text: 'no title' }, { at: 'Line 2', text: 'short' }, { at: 'Ticket 3', text: 'no repo' }, { at: 'The outcome', text: 'plan' }]);
  assert.deepEqual(faultRows(), []);
});

test('DAY', () => {
  assert.equal(DAY, 86400000);
});
test('an outcome with a live engine run sorts first and says what runs', () => {
  const t = [
    { id: 'A', title: 'A', stage: 'running', updated: 9 }, { id: 'A1', parent: 'A', title: 'a1', stage: 'running', updated: 9 },
    { id: 'B', title: 'B', stage: 'running', updated: 1 }, { id: 'B1', parent: 'B', title: 'b1', stage: 'running', updated: 1 },
  ];
  const o = outcomes(t, { now: 10, runs: [{ ticket: 'B1', state: 'running', started: 5 }] });
  assert.equal(o[0].id, 'B');
  assert.equal(o[0].live.length, 1);
  assert.equal(o[0].status, 'Running B1 b1');
  assert.equal(o[1].live.length, 0);
});

test('a run that ends waiting is a pause, not a failure', () => {
  const days = activity({}, [{ ticket: 'X', lane: 'l', state: 'waiting', started: 0, ended: 60000 }], { now: 60000 });
  const kinds = days.flatMap(d => d.items.map(i => i.kind));
  assert.ok(kinds.includes('Paused'));
  assert.ok(!kinds.includes('Failed'));
});

test('graph: outcomes with their tickets inside', () => {
  const t = [
    { id: 'A', title: 'A', stage: 'ready', body: 'Done when\n- [ ] a', updated: 1 }, { id: 'A1', parent: 'A', title: 'a1', stage: 'done', updated: 1 },
    { id: 'A2', parent: 'A', title: 'a2', stage: 'ready', blockers: ['A1'], updated: 1 },
    { id: 'B', title: 'B', stage: 'ready', body: 'Done when\n- [ ] b', updated: 1 }, { id: 'B1', parent: 'B', title: 'b1', stage: 'ready', blockers: ['A2'], updated: 1 },
  ];
  const g = graphData(outcomes(t, { now: 10 }), { filter: 'all', nest: true });
  assert.deepEqual(g.frames.map(f => f.id).sort(), ['A', 'B']);
  assert.equal(g.nodes.length, 3);
  assert.deepEqual(g.nodes.map(n => n.frame).sort(), ['A', 'A', 'B']);
  assert.deepEqual(g.links.map(l => `${l.source}>${l.target}`).sort(), ['A1>A2', 'A2>B1']);
});

test('rail: a search finds an outcome by a ticket id or title inside it, and drops the selected one when it does not match', async () => {
  const { railHtml } = await import('../web/views/rail.js');
  const tickets = [T('P', 'ready', { title: 'Weekly review' }), T('ABC-2036', 'ready', { parent: 'P', title: 'Review one repository' }), T('Q', 'ready', { title: 'Other' }), T('Q-1', 'ready', { parent: 'Q' })];
  const outs = outcomes(tickets, { now });
  const html = railHtml(outs, 'Q', { q: '2036' });
  assert.match(html, /data-out="P"/);
  assert.doesNotMatch(html, /data-out="Q"/);
});

test('rail: only a running review traces the card border; each live run is one travelling cell; tracker-only work stays still', async () => {
  const { railHtml } = await import('../web/views/rail.js'), { outcomeSeg } = await import('../web/views/shared.js');
  const run = [{ ticket: 'P-1', state: 'running', started: now }];
  const build = [T('P', 'ready'), T('P-1', 'running', { parent: 'P', job: 'build' }), T('P-2', 'running', { parent: 'P' }), T('P-3', 'done', { parent: 'P' })];
  assert.doesNotMatch(railHtml(outcomes(build, { now }), null), /class="cd [^"]*rv/);
  assert.equal(outcomeSeg(outcomes(build, { now })[0]), 'dpp');
  const o = outcomes(build, { now, runs: run });
  assert.equal(outcomeSeg(o[0]), 'drp');
  const html = railHtml(o, null);
  assert.doesNotMatch(html, /class="cd [^"]*rv/);
  assert.equal((html.match(/<svg class="trace"/g) ?? []).length, 1, 'one light for the one live run');
  assert.doesNotMatch(html, /pips|in use|min left/);
  assert.doesNotMatch(html, /class="s"|class="ask"/, 'a card has no status line under its cells');
  const review = [T('P', 'ready'), T('P-1', 'running', { parent: 'P', job: 'review' })];
  assert.match(railHtml(outcomes(review, { now, runs: run }), null), /class="cd [^"]*rv/);
});

test('the outcome map shows Running only for a live engine run, not a tracker stage', () => {
  // Seen live: the engine ran only one outcome, but every outcome with an "In Progress" ticket showed Running.
  const t = [T('P', 'ready'), T('P-1', 'running', { parent: 'P' }), T('Q', 'ready'), T('Q-1', 'running', { parent: 'Q' })];
  const runs = [{ id: 'r1', ticket: 'Q-1', state: 'running', started: 1 }];
  const outs = outcomes(t, { now: 10, runs });
  const stage = id => graphData(outs, { filter: 'all', now: 10 }).nodes.find(n => n.key === id).stage;
  assert.equal(stage('P'), 'open');
  assert.equal(stage('Q'), 'running');
  assert.equal(nestData(outs, { filter: 'all', now: 10 }).frames.find(f => f.id === 'P').stage, 'open');
  assert.deepEqual(graphData(outs, { filter: 'active', now: 10 }).nodes.filter(n => n.kind === 'outcome').map(n => n.key), ['Q']);
});

test('the factory name is what the person typed, trimmed and capped, else Outcome Factory', () => {
  assert.equal(factoryName('  Sam works  '), 'Sam works');
  assert.equal(factoryName(''), 'Outcome Factory');
  assert.equal(factoryName('   '), 'Outcome Factory');
  assert.equal(factoryName(null), 'Outcome Factory');
  assert.equal(factoryName('x'.repeat(NAME_MAX + 9)).length, NAME_MAX);
});

test('an outcome graph starts from one start node that feeds every ticket no wire comes into', async () => {
  const { graphData } = await import('../web/model/graph-data.js');
  const kids = [{ id: 'A', stage: 'done' }, { id: 'B', stage: 'ready', blockers: ['A'] }, { id: 'C', stage: 'ready' }];
  const o = { id: 'O', kids, live: [] };
  const g = graphData([o], { focus: 'O' });
  assert.equal(g.nodes[0].kind, 'start');
  assert.deepEqual(g.links.filter(l => l.kind === 'start').map(l => l.target).sort(), ['A', 'C']);
});

test('Needs you is a tab of an outcome', async () => {
  const { parseHash } = await import('../web/model/route.js');
  assert.deepEqual(parseHash('#/outcomes/O-1/needs/T-2'), { view: 'outcomes', id: 'O-1', tab: 'needs', ticket: 'T-2' });
});

test('workstreams: the graph splits by lane, and a wait across two lanes becomes a portal and a cross link', async () => {
  const { splitStreams } = await import('../web/model/graph-data.js'), { parseHash, makeHash } = await import('../web/model/route.js');
  const lanes = { key: 'repo', lanes: [{ id: 'alpha', values: [] }, { id: 'beta', values: [] }, { id: 'rest', values: [], catchAll: true }], pools: [] };
  const nodes = [
    { id: 'o:A1', key: 'A1', title: 'a one', lane: 'alpha', stage: 'open' },
    { id: 'o:A2', key: 'A2', title: 'a two', lane: 'alpha', stage: 'open', asks: 1 },
    { id: 'o:N1', key: 'N1', title: 'n one', lane: 'beta', stage: 'running' },
  ];
  const links = [{ source: 'o:A1', target: 'o:A2', kind: 'blocks' }, { source: 'o:N1', target: 'o:A1', kind: 'blocks' }];
  const all = splitStreams(nodes, links, lanes);
  assert.deepEqual(all.streams.map(({ ins, outs, ...s }) => s), [{ id: 'alpha', n: 2, open: 2, asks: 1, questions: 1, off: false, running: 0, waits: 2, blocksOut: 0, blocksIn: 1 }, { id: 'beta', n: 1, open: 1, asks: 0, questions: 0, off: false, running: 1, waits: 0, blocksOut: 1, blocksIn: 0 }]);
  assert.deepEqual(all.streams.map(s => [s.id, s.ins.map(x => [x.key, x.ws, x.mine]), s.outs.map(x => [x.key, x.ws, x.mine])]), [['alpha', [['N1', 'beta', ['a one']]], []], ['beta', [], [['A1', 'alpha', ['n one']]]]], 'the handles: the outcome at the other end, its stream, and this stream\'s outcomes it is joined to');
  assert.deepEqual(all.links.map(l => l.kind), ['blocks', 'cross'], 'in the all view the wait between lanes is a cross link');
  assert.ok(all.lanes, 'the all view keeps the lane rows');
  const a = splitStreams(nodes, links, lanes, 'alpha');
  assert.deepEqual(a.nodes.map(n => n.id), ['__start', 'ws:beta', 'o:A1', 'o:A2'], 'the other workstream comes in as its base node, beside the root');
  assert.deepEqual(a.nodes[1], { id: 'ws:beta', kind: 'portal', key: 'beta', ws: 'beta', title: 'beta', stage: 'running', items: [{ key: 'N1', title: 'n one', stage: 'running', for: 'A1' }] });
  assert.deepEqual(a.links.slice(1), [{ source: 'ws:beta', target: 'o:A1', kind: 'cross' }],
    'a card with a real incoming wire gets no root wire; A2 hangs off A1');
  const n = splitStreams(nodes, links, lanes, 'beta');
  assert.deepEqual(n.nodes.map(x => x.id), ['__start', 'to:alpha', 'o:N1'], 'a wait the other way goes out to that workstream\'s own node');
  assert.deepEqual(n.links.filter(l => l.kind === 'cross'), [{ source: 'o:N1', target: 'to:alpha', kind: 'cross' }]);
  const r = splitStreams([...nodes, { id: 'o:U1', key: 'U1', title: 'u', lane: 'zzz', stage: 'open' }], links, lanes, 'rest');
  const p = splitStreams([...nodes, { id: 'o:AU', key: 'AU', title: 'Unplaced work', lane: 'alpha', stage: 'open' }], links, lanes, 'alpha');
  assert.equal(p.nodes.find(x => x.key === 'AU').parked, true); assert.ok(!p.links.some(l => l.target === 'o:AU'), 'the Unplaced work outcome is never wired to run');
  assert.equal(r.parked, true); assert.equal(r.links.filter(l => l.kind === 'start').length, 0, 'unplaced work is never wired to run');
  assert.equal(splitStreams(nodes, links, lanes, 'nope').ws, null, 'an unknown workstream shows them all');
  assert.deepEqual(parseHash('#/graph/@alpha'), { view: 'graph', id: null, tab: null, ticket: null, ws: 'alpha' });
  assert.deepEqual(parseHash('#/graph/@alpha/~/N1'), { view: 'graph', id: null, tab: null, ticket: 'N1', ws: 'alpha' });
  assert.equal(makeHash({ view: 'graph', ws: 'open-source', ticket: 'X' }), '#/graph/@open-source/~/X');
  assert.equal(makeHash({ view: 'graph' }), '#/graph');
});

test("outcomes: reached reads the engine's line records, not the tracker's ticks", () => {
  const body = 'Done when\n- [x] a\n- [ ] b';
  const rec = (state, value = null) => ({ state, value });
  const ticked = outcomes([T('P', 'ready', { body, lines: [rec('met'), rec('open')] }), T('P-1', 'done', { parent: 'P' })], { now })[0];
  assert.deepEqual(ticked.lines.map(l => l.met), [true, false]);
  const judged = outcomes([T('P', 'ready', { body, lines: [rec('met'), rec('met', '12')] }), T('P-1', 'done', { parent: 'P' })], { now })[0];
  assert.equal(judged.reached, false); // every line met, but the head is not closed: it waits for the final review
  assert.equal(judged.finalWait, true);
  assert.equal(outcomes([T('P', 'done', { body, lines: [rec('met'), rec('met', '12')] }), T('P-1', 'done', { parent: 'P' })], { now })[0].reached, true);
  assert.equal(judged.lines[1].now, '12');
  const handTicked = outcomes([T('P', 'ready', { body: 'Done when\n- [x] a\n- [x] b', lines: [rec('met'), rec('not met')] }), T('P-1', 'done', { parent: 'P' })], { now })[0];
  assert.equal(handTicked.reached, false);
  assert.equal(handTicked.met, 1);
});

test('a workstream graph has no loose outcomes: each one with no wire hangs off the root', async () => {
  const { splitStreams } = await import('../web/model/graph-data.js');
  const lanes = { key: 'repo', lanes: [{ id: 'alpha', values: [] }], pools: [] };
  const nodes = Array.from({ length: 20 }, (_, i) => ({ id: `o:A${i}`, key: `A${i}`, title: `a ${i}`, lane: 'alpha', stage: 'open' }));
  const g = splitStreams(nodes, [], lanes, 'alpha');
  assert.equal(g.links.filter(l => l.kind === 'start').length, 20, 'every outcome hangs off the root: no loose grid');
});

test('graph: an outcome under a parent outcome is folded into its top ancestor, and its wires roll up', () => {
  const body = 'Done when\n- [ ] a';
  const ts = [T('P', 'ready', { body }), T('C1', 'ready', { parent: 'P', body }), T('C2', 'ready', { parent: 'P', body }),
    T('C1-1', 'ready', { parent: 'C1' }), T('C2-1', 'ready', { parent: 'C2', blockers: ['C1-1'] }),
    T('X', 'ready', { body, blockers: ['C1'] }), T('X-1', 'ready', { parent: 'X' })];
  const g = graphData(outcomes(ts, { now }), { filter: 'all' });
  assert.deepEqual(g.nodes.map(n => n.key).sort(), ['P', 'X'], 'C1 and C2 get no card of their own');
  assert.equal(g.nodes.find(n => n.key === 'P').n, 2, 'the parent counts its child outcomes as members');
  assert.deepEqual(g.links.map(l => `${l.source}>${l.target}`), ['o:P>o:X'], 'a wire from C1, folded into P, attaches to P; a ticket wait inside P draws none');
});

test('graph: a line between two cards comes only from an outcome link, never from a crossing ticket link', () => {
  const body = 'Done when\n- [ ] a';
  const ts = [T('A', 'ready', { body }), T('A-1', 'ready', { parent: 'A' }),
    T('B', 'ready', { body }), T('B-1', 'ready', { parent: 'B', blockers: ['A-1'] }), // a ticket of B waits on a ticket of A
    T('C', 'ready', { body, blockers: ['A'] }), T('C-1', 'ready', { parent: 'C' }), // the outcome C waits on the outcome A
    T('D', 'ready', { body, blockers: ['B-1'] }), T('D-1', 'ready', { parent: 'D' })]; // the outcome D waits on a ticket of B
  const g = graphData(outcomes(ts, { now }), { filter: 'all' });
  assert.deepEqual(g.nodes.map(n => n.key).sort(), ['A', 'B', 'C', 'D']);
  assert.deepEqual(g.links.map(l => `${l.source}>${l.target}`), ['o:A>o:C'], 'only the outcome link draws a card line');
});

test('graph wires: a wait already implied by a longer path is not drawn', async () => {
  const { reduceLinks } = await import('../web/model/graph-data.js');
  const L = (a, b) => ({ source: a, target: b, kind: 'blocks' });
  assert.deepEqual(reduceLinks([L('a', 'b'), L('b', 'c'), L('a', 'c'), L('c', 'd'), L('a', 'd')]).map(l => l.source + l.target), ['ab', 'bc', 'cd']);
  assert.deepEqual(reduceLinks([L('a', 'b'), L('a', 'c')]).map(l => l.source + l.target), ['ab', 'ac'], 'nothing implied: both stay');
});

test('graph cards show a done-when line by its label when it has one', () => {
  const ts = [T('P', 'ready', { body: 'Done when\n- [ ] **Released** · Beta is released as a public package\n- [ ] Every child is Done' }), T('P-1', 'ready', { parent: 'P' })];
  const g = graphData(outcomes(ts, { now }), { filter: 'all' });
  assert.deepEqual(g.nodes[0].lines.map(l => l.text), ['Released', 'Every child is Done']);
});

test('a done-when line that names child ids is about exactly those children', async () => {
  const { lineKids } = await import('../web/views/outcome.js');
  const kids = [{ id: 'OSS-21', title: "Parent: Fix the findings of Alpha's weekly review" }, { id: 'OSS-22', title: "Parent: Fix the findings of Beta's weekly review" }, { id: 'OSS-23', title: 'Gamma repo CI check fixes' }];
  const o = { kids, lines: [] };
  assert.deepEqual(lineKids("Alpha's weekly review findings are fixed (OSS-21)", o).map(k => k.id), ['OSS-21'], 'the id wins over the word match');
  assert.deepEqual(lineKids('Gamma repo CI check fixes are Done (OSS-23)', o).map(k => k.id), ['OSS-23']);
  assert.deepEqual(lineKids('Fixes for the weekly review findings (OSS-99)', o).map(k => k.id).sort(), ['OSS-21', 'OSS-22'], 'an id outside the children: the word match');
});

test('a done-when line shows without the child ids it ends with; a title shows without its kind prefix', async () => {
  const { lineShown, bareTitle } = await import('../web/model/outcomes.js');
  assert.equal(lineShown('Gamma (OSS-23)'), 'Gamma');
  assert.equal(lineShown('Gamma ([OSS-23](https://linear.app/x/issue/OSS-23/y))'), 'Gamma');
  assert.equal(lineShown('Rate above 3% (now 2%)'), 'Rate above 3% (now 2%)');
  assert.equal(bareTitle('Parent: Gamma repo CI check fixes'), 'Gamma repo CI check fixes');
  assert.equal(bareTitle('Epic: X'), 'X');
});

test('a line that names a child outcome counts that outcome\'s own tickets', async () => {
  const { namedTickets, lineOutcome } = await import('../web/model/outcomes.js');
  const v = { id: 'OSS-21', kids: [{ id: 'a', stage: 'done' }, { id: 'b', stage: 'ready' }, { id: 'c', stage: 'done' }] };
  const o = { kids: [{ id: 'OSS-21' }, { id: 'OSS-23' }] };
  const by = { 'OSS-21': v };
  assert.deepEqual(namedTickets('Alpha (OSS-21)', o, by).map(k => k.id), ['a', 'b', 'c'], 'grandchildren');
  assert.deepEqual(namedTickets('Gamma (OSS-23)', o, by).map(k => k.id), ['OSS-23'], 'a child with no tickets of its own counts itself');
  assert.equal(namedTickets('No id here', o, by), null);
  assert.equal(lineOutcome('Alpha (OSS-21)', o, by), 'OSS-21');
});

test('doneWhen: an indented row under an item is that line\'s detail, not a line', () => {
  const ls = doneWhen('Done when\n\n* Short title.\n  The long wording of it.\n* Second.\n');
  assert.equal(ls.length, 2);
  assert.equal(ls[0].text, 'Short title');
  assert.match(ls[0].detail, /^The long wording of it/);
  assert.equal(ls[1].detail, undefined);
});

test('splitWaits: with the open-question list, only a ticket in it asks; a waiting ticket outside it waits on a check', () => {
  const ts = [{ id: 'A-1', stage: 'waiting' }, { id: 'A-2', stage: 'waiting' }, { id: 'A-3', stage: 'running' }];
  const out = splitWaits(ts, {}, new Set(['A-2']));
  assert.deepEqual(out.map(t => t.stage), ['held', 'waiting', 'running']);
});

test('ownedIds gathers the tickets of an outcome and of every outcome under it', async () => {
  const { ownedIds } = await import('../web/model/tree.js');
  const t = (id, parent) => ticketRow(id, parent, 'ready');
  const by = Object.fromEntries(outcomes([t('P'), t('C', 'P'), t('k1', 'C'), t('j', 'P')]).map(o => [o.id, o]));
  assert.deepEqual([...ownedIds(by.P, by)].sort(), ['C', 'j', 'k1']);
});

test('the graph keeps a finished outcome as a done card for a week, and while an open outcome waits on it', () => {
  const T2 = (id, parent, stage, o = {}) => ticketRow(id, parent, stage, { source: 't', blockers: [], updated: 1000, ...o });
  const ts = [T2('A', null, 'done', { body: 'Done when\n- x\n' }), T2('B', null, 'ready', { blockers: ['A'], body: 'Done when\n- y\n' }), T2('Z', null, 'done', { body: 'Done when\n- z\n', updated: 1 })];
  const keys = now => graphData(outcomes(ts, { now }), { filter: 'open', now }).nodes.filter(n => n.kind === 'outcome').map(n => n.key).sort();
  assert.ok(keys(1100).includes('Z'), 'a done outcome finished within the week stays');
  assert.ok(keys(1100).includes('A'), 'a done outcome that an open one waits on stays');
  assert.ok(!keys(1000 + 8 * 864e5).includes('Z'), 'a done outcome nothing waits on leaves after a week');
});

test('titles that share a long end say it once', async () => {
  const { trimShared } = await import('../web/model/words.js');
  assert.deepEqual(trimShared(['Alpha: full review — pick the fixes', 'Beta: full review — pick the fixes', 'Gamma: full review — pick the fixes']), ['Alpha', 'Beta', 'Gamma']);
  assert.deepEqual(trimShared(['Fix A', 'Fix B']), ['Fix A', 'Fix B'], 'two titles stay whole');
  assert.deepEqual(trimShared(['Add a test', 'Add a log', 'Add a flag']), ['Add a test', 'Add a log', 'Add a flag'], 'a short shared start stays');
});

test('doneWhen shows a line without its key, as Linear stores it', () => {
  const body = 'Done when\n- [ ] You approve one plan \\[you-approve-one\\]\n- [X] You approve one of five UI designs \\[you-approve-one-2\\]';
  assert.deepEqual(doneWhen(body).map(l => [l.text, l.met]), [['You approve one plan', false], ['You approve one of five UI designs', true]]);
});

test('an outcome shows the engine line records, not the tracker text', () => {
  const head = { id: 'O-1', title: 'O', stage: 'running', body: 'Done when\n- [ ] Old words \\[old\\]',
    lines: [{ line: 1, text: 'You approve one plan', key: 'you-approve-one', state: 'met', detail: 'In full' }, { line: 2, text: 'Work stops at your signs (now 3)', key: 'work-stops-at', state: 'wait', value: '4' }] };
  const [o] = outcomes([head, { id: 'K-1', parent: 'O-1', stage: 'ready' }]);
  assert.deepEqual(o.lines.map(l => [l.text, l.met, l.watch, l.now, l.detail]), [['You approve one plan', true, false, null, 'In full'], ['Work stops at your signs', false, true, '4', null]]);
});

test('a workstream graph draws no start wire to a card inside a frame; loose cards and blocker wires keep theirs', async () => {
  const { splitStreams, unframedStarts } = await import('../web/model/graph-data.js');
  const lanes = { key: 'repo', lanes: [{ id: 'alpha', values: [] }], pools: [] };
  const nodes = ['A', 'B', 'C', 'D'].map(k => ({ id: `o:${k}`, key: k, title: k, lane: 'alpha', stage: 'open' }));
  const g = splitStreams(nodes, [{ source: 'o:A', target: 'o:B', kind: 'blocks' }], lanes, 'alpha');
  const all = [{ id: 'f1', members: ['o:A', 'o:B'] }, { id: 'f2', members: ['o:C', 'o:D'] }];
  const framed = unframedStarts(g.links, all);
  assert.equal(framed.filter(l => l.kind === 'start').length, 0, 'every card is in a frame: no line runs from the start node');
  assert.deepEqual(framed.filter(l => l.kind === 'blocks'), [{ source: 'o:A', target: 'o:B', kind: 'blocks' }], 'every blocker line still shows');
  assert.deepEqual(unframedStarts(g.links, [all[0]]).filter(l => l.kind === 'start').map(l => l.target), ['o:C', 'o:D'], 'a card in no frame keeps its start line');
  assert.equal(unframedStarts(g.links, []), g.links, 'no frames: the wires are as they were');
});

test('summary: a read with no tickets, lanes or stats yet, or a hole in a list, does not throw', () => {
  assert.deepEqual(summary(undefined, undefined, undefined, now), { used: 0, total: null, week: 0 });
  assert.deepEqual(summary(null, null, null, now), { used: 0, total: null, week: 0 });
  assert.deepEqual(summary([null, { stage: 'done', updated: now }], [null, { running: 2, max: 3 }], null, now), { used: 2, total: 3, week: 1 });
});
