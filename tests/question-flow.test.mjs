// The question flow, end to end on the page side: which question a card opens, what its badge counts, how a closed round and a
// question the ticket's entries lack are handled, and where an answer is sent. (The engine side is proved against a copy of the
// real database; see docs/question-flow.md.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { outcomes } from '../web/model/outcomes.js';
import { asks, splitWaits, askShown, closeKey, withOpenQuestions, openQuestion } from '../web/model/questions.js';
import { cardModel, ctx, resetCtx } from './helpers/ctx.mjs';
import { needsHtml } from '../web/views/question.js';

const T = (id, parent, stage, extra = {}) => ({ id, parent, stage, title: id, body: '', updated: 1, ...extra });
const Qe = (round, body = {}) => ({ kind: 'question', round, at: round, body: { text: 'Which?', choices: [{ label: 'Yes' }, { label: 'No' }], ...body } });
const by = ts => Object.fromEntries(outcomes(ts, { now: 5 }).map(o => [o.id, o]));

test('a card shows its first open question that was not skipped; Skip moves on, closing the box shows none, a follow-up round is a new question', () => {
  const line = [{ t: { id: 'A' }, q: Qe(1) }, { t: { id: 'B' }, q: Qe(1) }, { t: { id: 'C' }, q: Qe(2) }];
  assert.equal(askShown(line).t.id, 'A');
  assert.equal(askShown(line, { closed: { [closeKey('A', line[0].q)]: true } }).t.id, 'B');
  assert.equal(askShown(line, { closed: { [closeKey('A', line[0].q)]: true, [closeKey('B', line[1].q)]: true, [closeKey('C', line[2].q)]: true } }), null);
  assert.equal(askShown(line, { shut: true }), null);
  // a ticket skipped at round 1 asks again at round 2
  assert.equal(askShown([{ t: { id: 'A' }, q: Qe(2) }], { closed: { 'A#1': true } }).t.id, 'A');
  assert.equal(askShown([]), null);
});

test('a question the ticket entries lack is filled from the engine list of open questions, so the box can still be answered', () => {
  const rows = [{ ticket: 'X', round: 2, at: 9, text: 'Ship it?', choices: [{ label: 'Yes' }], suggestion: 'Yes', answered: false, answer: null }];
  // no entries read yet (a ticket past the page's read), a failed read, and entries read before the question was asked
  for (const d of [{}, { X: { id: 'X', error: 'HTTP 500' } }, { X: { id: 'X', entries: [Qe(1), { kind: 'answer', round: 1 }] } }]) {
    const out = withOpenQuestions(d, rows), q = openQuestion(out.X.entries);
    assert.equal(q.round, 2);
    assert.equal(q.body.text, 'Ship it?');
    assert.equal(q.body.answered, undefined, 'the list fields are not part of the question');
    assert.equal(out.X.error, undefined);
  }
  // entries that already hold the open question stand; no list, no change
  const have = { X: { id: 'X', entries: [Qe(2, { text: 'Own words' })] } };
  assert.equal(withOpenQuestions(have, rows), have);
  assert.equal(withOpenQuestions(have, null), have);
});

test('the badge of a compound outcome counts its own question and the questions of outcomes under it', () => {
  const ts = [T('P', null, 'waiting', { body: 'Done when\n- a\n' }), T('C', 'P', 'waiting', { body: 'Done when\n- x\n' }), T('k', 'C', 'waiting'), T('j', 'P', 'ready')];
  const o = by(ts);
  try {
    ctx.asking = new Set(['P', 'C', 'k']);
    const m = cardModel(o.P, o);
    assert.equal(m.asks, 3, 'k under the child, the child head, the outcome head');
    assert.equal(m.askId, 'k');
    assert.equal(cardModel(o.C, o).asks, 2);
    // a head that waits on a merge or its review (no open question listed) is no question
    ctx.asking = new Set(['k']);
    assert.equal(cardModel(o.P, o).asks, 1);
    // an outcome with no tickets of its own: its head asks like any ticket; the badge opens it
    ctx.asking = new Set(['S']);
    const s = by([T('S', null, 'waiting', { body: 'Done when\n- a\n' })]);
    assert.deepEqual([cardModel(s.S, s).asks, cardModel(s.S, s).askId], [1, 'S']);
    // an older engine with no list: a waiting head with tickets under it is not counted (it may wait on a merge)
    resetCtx();
    assert.equal(cardModel(o.P, o).asks, 1, 'k only');
  } finally { resetCtx(); }
});

test('an outcome own question belongs to that outcome', () => {
  const ts = [T('P', null, 'waiting', { body: 'Done when\n- a\n' }), T('k', 'P', 'ready')];
  const o = outcomes(ts, { now: 5 });
  const list = asks(ts, {}, o);
  assert.equal(list.find(a => a.t.id === 'P').outcome.id, 'P');
});

test('the answer form and each option carry their own ticket, so a pane that lists several tickets answers the one in view', () => {
  const t = T('X', 'P', 'waiting', { title: '![shot](a.png)' });
  const q = Qe(1, { choices: ['Ubuntu', 'Alpine'], suggestion: 'Ubuntu' });
  const html = needsHtml([{ t, q, outcome: null, at: 1 }], { sel: 'X', detail: { X: { id: 'X', entries: [q] } }, pick: undefined });
  assert.match(html, /<form class="answer[^"]*" data-act="answer" data-id="X"/);
  assert.equal((html.match(/data-act="pick:[A-Za-z]+" data-for="X"/g) ?? []).length, 3, 'two choices and Something else');
  assert.doesNotMatch(html, /!\[shot\]/, 'a title that is only a picture shows as the id');
});

test('the Needs page draws an answered question while others are open (its Next question link needs the page link function)', () => {
  const t1 = T('A', 'P', 'waiting'), t2 = T('B', 'P', 'waiting');
  const open = [{ t: t2, q: Qe(1), outcome: null, at: 2 }];
  const answered = [{ id: 'A', round: 1, at: 3, question: 'Which?', title: 'A', text: 'Yes', outcome: 'P', pending: true }];
  const html = needsHtml([{ t: t1, q: null, outcome: null, at: 1 }, ...open], { sel: 'A', detail: {}, answered });
  assert.match(html, /Next question/);
  assert.match(html, /href="#\/needs\/B"/);
  const elsewhere = needsHtml(open, { sel: 'A', detail: {}, answered: [{ ...answered[0], pending: false, elsewhere: true, text: 'Green' }] });
  assert.match(elsewhere, /Answered elsewhere[\s\S]*Green[\s\S]*first, so your answer was not sent/);
});

// The page's wiring (the form answers its own ticket, a round closed first reads as answered elsewhere, the beacon and the badge open the box)
// is tested through the controllers in ctl-answer.test.mjs and ctl-graph.test.mjs.

test('a finished ticket the engine lists an open question for (an audit pick taken back while the tracker reads Done) waits on you', () => {
  const ts = [T('D', 'P', 'done'), T('E', 'P', 'done'), T('W', 'P', 'waiting')];
  const out = splitWaits(ts, {}, new Set(['D', 'W']));
  assert.deepEqual(out.map(t => t.stage), ['waiting', 'done', 'waiting']);
  // without the list a done ticket stays done, and a waiting one that no open question holds waits on a check
  assert.deepEqual(splitWaits(ts, {}, null).map(t => t.stage), ['done', 'done', 'waiting']);
  assert.equal(splitWaits(ts, {}, new Set()).find(t => t.id === 'W').stage, 'held');
});
