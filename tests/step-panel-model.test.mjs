import { checkAfter } from '../web/model/waiting.js';
process.env.TZ = 'America/New_York'; // the reader's own zone in these tests
// The step panel reads one object (model/step-panel.js), built from the engine's lines through the outcome and card models.
// tests/fixtures/step-panel.json: invented lines in the shape of GET /api/tickets/:id (typedView), one for each case.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { outcomes } from '../web/model/outcomes.js';
import { cardModel } from '../web/model/card.js';
import { panelModel } from '../web/model/step-panel.js';

const { cases } = JSON.parse(readFileSync(new URL('./fixtures/step-panel.json', import.meta.url), 'utf8'));
const T = Date.UTC(2026, 11, 20, 14), H = 36e5, D = 864e5;
const row = name => {
  const c = cases[name], head = { id: 'G', title: 'Parent: Example', stage: 'ready', updated: T, lines: [c.line] };
  const by = Object.fromEntries(outcomes([head, ...c.tickets]).map(o => [o.id, o]));
  return cardModel(by.G, by).lines[0];
};
const panel = (name, opts) => panelModel(row(name), opts);
const sub = (p, id) => p.tabs.find(t => t.id === id)?.sub;
const notes = p => p.notes.map(n => n.text);

test('the outcome and line models carry the new engine fields, and an older engine adds none', () => {
  const card = row('fall').card;
  assert.deepEqual(card.baseline, { value: 16, made: T, beforeWork: true });
  assert.equal(card.waitsOn, 'target');
  assert.deepEqual(row('metPick').card.pick, { ticket: 'G-1', round: 2, at: T + D });
  assert.deepEqual(['waitsOn', 'baseline', 'stalled', 'goalDate', 'pick'].filter(k => k in row('older').card), []);
});

test('every chart form, from the proof kind else its target', () => {
  const want = { fall: ['fall', '4', 'files left'], climb: ['climb', '31', 'of 100 installs'], limit: ['limit', '73 s', '• Limit 60 s'], streak: ['streak', '3', 'of 7 in a row'],
    share: ['share', '94%', '• Needs 98%'], change: ['change', '1.2 s', 'was 3.4 s'], list: ['list', '1', 'of 2 pass'], yesno: ['yesno', 'No', ''] };
  for (const [name, [form, num, unit]] of Object.entries(want)) {
    const p = panel(name);
    assert.deepEqual([p.type, p.chart.form, p.answer.num, p.answer.unit], ['proof', form, num, unit], name);
  }
  assert.deepEqual([panel('fall').chart.unit, panel('limit').chart.unit, panel('share').chart.unit], ['files left', 'seconds', 'percent']);
  const list = panel('list').chart;
  assert.deepEqual(list.items, [{ name: 'Linux server', ok: true, url: 'https://example.com/linux' }, { name: 'Windows laptop', ok: false, url: null }]);
  assert.equal(list.itemsCut, 0);
  assert.deepEqual(panel('fall').chart.points.map(p => [p.t, p.v, p.ok, p.kind]), [[T, 16, false, 'wait'], [T + 2 * D, 9, false, 'wait'], [T + 4 * D, 4, false, 'wait']]);
  assert.deepEqual(panel('fall').chart.goal, { comparison: '=', number: 0, unit: 'count' });
  assert.equal(panel('climb').chart.points.at(-1).kind, 'miss', 'no ticket open or done after it: red');
});

test('the head, the tabs and the words of a waiting proof', () => {
  const p = panel('fall');
  assert.deepEqual([p.mark, p.ring, p.first, p.title], ['waiting', null, 'proof', 'No file uses the old name']);
  assert.equal(sub(p, 'work'), '2 of 3 done');
  assert.equal(sub(p, 'proof'), '4 left');
  assert.deepEqual(sub(p, 'timeline'), { text: 'Since', at: T });
  assert.equal(p.answer.tone, 'wait', 'a fix is open');
  assert.equal(panel('climb').answer.tone, 'miss');
  assert.equal(p.goal, 'Goal: no files left.', 'the goal from the target');
  assert.deepEqual(p.meta, { checkedAt: T + 4 * D, every: 'Every 60m', event: null });
  assert.deepEqual(p.can, { edit: true, check: true });
});

test('every waitsOn says why it waits', () => {
  assert.deepEqual(notes(panel('firstCheck')), ['Waits for its first check']);
  assert.equal(panel('firstCheck').answer.num, '–');
  assert.deepEqual(panel('firstCheck').chart?.points ?? [], []);
  assert.deepEqual(notes(panel('fall')), []);
  assert.deepEqual(panel('window').notes, [{ text: 'Must hold for 7 days' }, { text: 'Good since', at: T }, { text: 'Met if it stays good', at: T + 7 * D }]);
  assert.deepEqual(notes(panel('tickets')), ['Waits for 1 ticket']);
  assert.deepEqual(notes(panel('lastCheck')), ['Needs one good check after the last merge']);
  assert.deepEqual(panel('date').notes, [{ text: 'Runs until the date in its words' }, { text: 'No change in 14 days', at: T }, { text: 'Goal date passed', at: T + 2 * D }]);
});

test('every act mode, and the ring that goes with it', () => {
  assert.deepEqual([panel('fall').act, panel('fall').ring], [{ mode: 'wait', at: T + 5 * D + H, since: null, why: null }, null]);
  assert.deepEqual([panel('queued').act, panel('queued').ring], [{ mode: 'queued', at: null, since: T + 5 * D, why: null }, 'queue']);
  assert.deepEqual([panel('held').act, panel('held').ring], [{ mode: 'held', at: null, since: T + 5 * D, why: 'Waits: no free slot' }, 'queue']);
  assert.deepEqual([panel('running').act, panel('running').ring], [{ mode: 'running', at: null, since: T + 5 * D + 9000, why: null }, 'run']);
  assert.equal(panel('asked').act.mode, 'asked');
  assert.deepEqual([panel('fall', { check: { busy: true } }).act.mode, panel('fall', { check: { busy: true } }).ring], ['asked', 'run']);
  assert.equal(panel('locked').act.mode, 'none');
  assert.deepEqual([panel('onEvent').act.at, panel('onEvent').meta.event], [null, 'When a ticket is done']);
  assert.equal(panel('daily').meta.every, 'Daily at 9:00 AM');
});

test('locked, met by a review, met by your pick, and no proof', () => {
  const locked = panel('locked');
  assert.deepEqual([locked.mark, locked.first, locked.chart?.points ?? [], sub(locked, 'proof'), locked.can.check], ['locked', 'proof', [], 'Not checked', false]);
  const review = panel('metReview');
  assert.deepEqual([review.mark, review.answer, review.can.check, review.notes], ['met', { num: 'Met', unit: 'by a review', tone: 'ok' }, false, [{ text: 'Met', at: review.notes[0]?.at }]]);
  assert.ok(Number.isFinite(review.notes[0].at), 'met by a review carries the day it was met');
  assert.equal(review.chart, null, 'met by a review with no readings has no empty chart frame');
  const pick = panel('metPick');
  assert.deepEqual([pick.type, pick.mark, pick.first, pick.chart, pick.pick], ['pick', 'met', 'proof', null, { ticket: 'G-1', round: 2, at: T + D }]);
  const plain = panel('noProof');
  assert.deepEqual([plain.type, plain.mark, plain.first, plain.tabs.map(t => t.id)], ['plain', 'waiting', 'work', ['work', 'timeline']]);
  assert.equal(plain.answer.num, '1 of 2 tickets done');
  assert.deepEqual(plain.can, { edit: false, check: false });
});

test('a skipped check is a note, an unread source and a refused check are alerts, an old source is left out', () => {
  assert.ok(notes(panel('skipped')).includes('Skipped: the stream was paused'));
  assert.equal(panel('skipped').alert, null);
  assert.equal(panel('unread').alert, 'Could not read the source: the page answered 503');
  assert.deepEqual(panel('unread').chart.points.at(-1), { t: T + D, v: null, ok: false, kind: 'unread', reason: 'the page answered 503' });
  assert.equal(panel('fall', { check: { msg: 'Could not check: paused.' } }).alert, 'Could not check: paused.');
  assert.deepEqual(panel('sourceChanged').chart.points.map(p => p.v), [4]);
});

test('the timeline is newest first: now, the fixes, the first check, the work before it', () => {
  const t = panel('fall').timeline;
  assert.deepEqual(t.map(x => x.type), ['now', 'fix', 'first', 'work']);
  assert.deepEqual([t[0].title, t[1].sub, t[2].sub, t[3].sub], ['4 files left', '1 of 2 done', '16 files left', '1 ticket done']);
  assert.deepEqual(t[1].links.map(l => [l.id, l.state === 'd']), [['G-3', false], ['G-2', true]], 'open first');
  assert.equal(panel('climb').timeline[1].sub, 'None filed yet');
});

test('an older engine: the same panel from what it sends', () => {
  const p = panel('older');
  assert.deepEqual([p.type, p.chart.form, p.chart.baseline, notes(p)], ['proof', 'fall', null, []]);
  assert.equal(panel('olderRunning').act.mode, 'queued', 'with no phase a read is not known to be on');
  assert.equal(panel('olderHeld').act.mode, 'held');
  const bad = panel('olderNotMet');
  assert.deepEqual([bad.mark, notes(bad)[0]], ['waiting', 'The due date passed and the target is not met']);
  const list = panel('olderList');
  assert.deepEqual([list.chart.form, list.chart.items], ['climb', []], 'no names are made up');
});

const changed = (name, edit) => { const c = structuredClone(cases[name]); edit(c.line.typedProof, c); cases[`${name}*`] = c; return panel(`${name}*`); };

test('named items belong to the value shown: an earlier check\'s names never stand beside a newer value', () => {
  for (const items of [{ items: [] }, {}]) {
    const p = changed('list', tp => { tp.checkIns.push({ ...tp.checkIns[0], items: undefined, itemsCut: undefined, value: 2, made: T + D, ...items }); });
    assert.deepEqual(p.chart.items, []);
    assert.equal(p.answer.num, '2');
    assert.notEqual(p.chart.form, 'list');
  }
});

test('a streak whose items were cut is drawn from its target, since the newest cases may be the ones left out', () => {
  const p = changed('streak', tp => { tp.checkIns[0].itemsCut = 30; });
  assert.notEqual(p.chart.form, 'streak');
  assert.equal(p.answer.num, '3');
});

test('a wait on tickets counts what the engine waits for, and a check you asked for shows no wait it cannot know', () => {
  const p = changed('tickets', (tp, c) => { c.line.waitsFor = 1; tp.lock.waitsFor = 1; c.tickets = ['G-8', 'G-9'].map(id => ({ ...c.tickets[0], id, stage: 'ready' })); });
  assert.deepEqual(notes(p), ['Waits for 1 ticket']);
  const asked = changed('queued', tp => { tp.next.manual = true; });
  assert.deepEqual([asked.act.mode, asked.act.since], ['queued', null]);
});

test('one left is said in the singular', () => {
  for (const [measure, want] of [['files left', 'file left'], ['crashes in the log', 'crash in the log'], ['branches left', 'branch left']])
    assert.equal(changed('fall', tp => { tp.proof.measure = measure; tp.checkIns.at(-1).value = 1; }).answer.unit, want);
  const long = changed('fall', tp => { tp.proof.measure = 'files outside the docs still use the old name'; tp.checkIns.at(-1).value = 1; });
  assert.equal(long.answer.unit, 'left', 'a measure with its own verb is not half changed');
  assert.equal(long.chart.unit, 'files outside the docs still use the old name', 'the earlier readings keep the plural');
});

test('a proof read on another machine starts again: readings from the machine before are history', () => {
  const p = changed('fall', tp => { tp.edits = [{ by: 'owner', at: T + 3 * D, changes: [{ field: 'readOn', from: null, to: 'another machine' }] }]; });
  assert.deepEqual(p.chart.points.map(x => x.v), [4]);
});

test('a goal that only repeats the line title has no Goal row; one that adds a unit or a window keeps it', () => {
  const base = row('fall');
  const goal = (text, target, measure) => panelModel({ ...base, text, card: { ...base.card, spec: { ...base.card.spec, target, measure } } }).goal;
  const ge4 = { comparison: '>=', number: 4, unit: 'count' };
  assert.equal(goal('4 Sundays in a row match the old message', ge4, 'Sundays in a row matching the old message'), '');
  assert.equal(goal('Sundays match the old message', ge4, 'Sundays in a row matching the old message'), 'Goal: at least 4 Sundays in a row matching the old message.');
  assert.equal(goal('4 pages load', { comparison: '<=', number: 4, unit: 'seconds' }, 'pages load'), 'Goal: at most 4 s pages load.');
  assert.equal(panel('fall').goal, 'Goal: no files left.', 'a title that lacks the words keeps its goal');
});

test('an unread source that says its number is not there yet is a note, not the alert', () => {
  cases.pending = JSON.parse(JSON.stringify(cases.unread).replace('the page answered 503', 'the source could not be read: /bin/sh exited 1: error: only 0 of 1 numbers for this line are in the status file yet'));
  const p = panel('pending');
  assert.equal(p.alert, null);
  assert.ok(notes(p).includes('Waiting for its number: only 0 of 1 numbers for this line are in the status file yet'));
  assert.equal(panel('unread').alert, 'Could not read the source: the page answered 503');
  // The engine wraps the same sentence after a merge: only the source's own sentence is said.
  cases.landed = JSON.parse(JSON.stringify(cases.unread).replace('the page answered 503', "not landed yet: the first read after a merge found the source could not be read: /bin/sh exited 1: error: only 0 of 5 rehearsals have run on Railway yet; the proof's own clock reads it again"));
  assert.ok(notes(panel('landed')).includes('Waiting for its number: only 0 of 5 rehearsals have run on Railway yet'), 'an earlier value stays the headline');
});

test('a source that counts what is there so far puts that count in the headline and the tab, never a dash', () => {
  cases.soFar = JSON.parse(JSON.stringify(cases.unread).replace('the page answered 503', 'the source could not be read: /bin/sh exited 1: only 3 of 4 releases have run yet'));
  // No earlier number: only the unread readings stay.
  const line = [cases.soFar, cases.soFar.card, cases.soFar.line, cases.soFar.typedProof, cases.soFar.line?.typedProof].find(x => Array.isArray(x?.checkIns));
  line.checkIns = line.checkIns.filter(c => c.kind === 'unread');
  const p = panel('soFar');
  assert.deepEqual([p.answer.num, p.answer.unit, p.answer.tone, p.alert], ['3 of 4', 'releases so far', 'wait', null]);
  assert.equal(p.tabs.find(t => t.id === 'proof').sub, '3 of 4');
  assert.ok(notes(p).includes('Its number comes when all 4 are there'));
  assert.ok(!notes(p).includes('Waits for its first check'), 'it was checked');
});

test('a measure that opens with the goal\'s unit and a comma says the unit once', () => {
  const base = row('fall');
  const goal = (target, measure) => panelModel({ ...base, text: 'Alerts reach the team fast', card: { ...base.card, spec: { ...base.card.spec, target, measure } } }).goal;
  const le = { comparison: '<=', number: 11, unit: 'minutes' };
  assert.equal(goal(le, 'minutes, the slowest of the last 3 drills to alert Slack'), 'Goal: at most 11 min, the slowest of the last 3 drills to alert Slack.');
  assert.equal(goal(le, 'the slowest of the last 3 drills, in minutes, to alert Slack'), 'Goal: at most 11 min the slowest of the last 3 drills, in minutes, to alert Slack.');
});

test('the next check after a time steps from the one the engine has set, not from the last reading', () => {
  const card = { spec: { trigger: { every: 1, unit: 'hours' } }, checkIns: [{ made: 0 }], next: { kind: 'wait', at: 25 * 60_000 } };
  assert.equal(checkAfter(card, 10 * 60_000), 25 * 60_000);
  assert.equal(checkAfter(card, 26 * 60_000), 85 * 60_000);
  assert.equal(checkAfter({ ...card, next: null }, 10 * 60_000), 60 * 60_000);
});
