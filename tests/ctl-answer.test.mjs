// Answering, through the controller: one submitAnswer for the Needs page, an outcome's Needs tab, the graph's pane and its question box.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { S, flush } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import { submitAnswer, saidOf, sendAnswer, answeredFirst, readingAnswer } from '../web/ctl/answer.js';
import { load } from '../web/ctl/load.js';
import { nextAskAfter } from '../web/core/model.js';
import { stopChasing } from '../web/ctl/fresh.js';
import { applyRoute } from '../web/ctl/nav.js';
import { closeKey, openQuestion } from '../web/model/questions.js';
import { makeEnv, keepOutcomesPage, engineRoutes, T, Qe } from './fe-env.mjs';
import { graphSideHtml } from '../web/draw.js';
import { needsHtml } from '../web/views/question.js';
import { viewModel } from '../web/core/vm.js';

keepOutcomesPage(); // these cover the Outcomes page itself, which only the tour still shows

// The page's own timers (Reading your answer polls, the notice that goes away) are held, not run: a test runs them when it means to.
const realSetTimeout = globalThis.setTimeout, timers = [];
globalThis.setTimeout = (fn, ms) => { timers.push([fn, ms]); return timers.length; };
const wait = ms => new Promise(r => realSetTimeout(r, ms));
afterEach(() => wait(30)); // a page change starts a read that the test does not wait for
const rows = ids => ids.map((id, i) => ({ ticket: id, round: 1, at: i + 1, text: 'Which?', choices: [{ label: 'Yes' }, { label: 'No' }] }));
// An engine with P holding P-1 and P-2, both asking; answering one makes it ready.
function engine(extra = {}) {
  const asking = { 'P-1': true, 'P-2': true };
  const open = () => Object.keys(asking).filter(k => asking[k]);
  const env = makeEnv(engineRoutes({
    tickets: [T('P', null, 'running'), T('P-1', 'P', 'waiting', { updated: 1 }), T('P-2', 'P', 'waiting', { updated: 2 })],
    extra: {
      'GET tickets?limit=500&offset=0': () => [T('P', null, 'running'), T('P-1', 'P', asking['P-1'] ? 'waiting' : 'ready', { updated: 1 }), T('P-2', 'P', asking['P-2'] ? 'waiting' : 'ready', { updated: 2 })],
      'GET questions?state=open&limit=1000': () => rows(open()),
      'GET tickets/P-1': () => ({ id: 'P-1', entries: [Qe(1), ...(asking['P-1'] ? [] : [{ kind: 'answer', round: 1, body: { choice: 'Yes' } }])] }),
      'GET tickets/P-2': () => ({ id: 'P-2', entries: [Qe(1), ...(asking['P-2'] ? [] : [{ kind: 'answer', round: 1, body: { choice: 'Yes' } }])] }),
      'POST tickets/P-1/answer': () => { asking['P-1'] = false; return { ok: true }; },
      'POST tickets/P-2/answer': () => { asking['P-2'] = false; return { ok: true }; },
      ...extra,
    },
  }));
  return env;
}
const fresh = async extra => { await wait(30); return engine(extra); }; // the page's reads from the last scenario have ended
const go = async (env, hash, gtab) => { env.loc.hash = hash; applyRoute(); if (gtab) S.gtab = gtab; await load(); };
const clickEv = (el, extra = {}) => ({ target: { closest: sel => (sel === '[data-act]' ? el : null), ...extra }, preventDefault() {}, stopPropagation() {} });
const form = (act, data, text = '') => ({ dataset: { act, ...data }, text: { value: text } });

test('the Needs page answers its ticket and goes on to the next question', async () => {
  const env = engine();
  await go(env, '#/needs/P-1');
  S.pick['P-1'] = 'A';
  await submitAnswer('P-1', '', { where: 'page' });
  assert.deepEqual(env.sent('POST', /answer/).map(c => [c.path, c.body]), [['tickets/P-1/answer', { round: 1, choice: 'Yes', text: '' }]]);
  assert.equal(env.loc.hash, '#/needs/P-2', 'the next question');
  assert.equal(S.r.ticket, 'P-2');
  assert.equal(S.answered[0].id, 'P-1'); assert.equal(S.answered[0].outcome, 'P');
  assert.equal(S.sent, null); assert.equal(S.draft['P-1'], '');
  assert.ok(S.reading.has('P-1'), 'the card says Reading your answer');
});

test('on the last question the Needs page stays and draws; an outcome\'s Needs tab goes on to the next one', async () => {
  const env = engine();
  await go(env, '#/needs/P-2');
  S.pick['P-2'] = 'B';
  await submitAnswer('P-2', '', { where: 'page' });
  assert.equal(env.loc.hash, '#/needs/P-1', 'P-1 is still open, so it is next');
  const env2 = await fresh();
  await go(env2, '#/outcomes/P/needs');
  S.pick['P-1'] = 'A';
  await submitAnswer('P-1', '', { where: 'page' });
  assert.equal(env2.loc.hash, '#/outcomes/P/needs/P-2', 'the tab stays on the outcome, on the next question');
  assert.equal(S.r.ticket, 'P-2');
});

test('the next question is the one after the answered one, not the first', () => {
  const list = ['a', 'b', 'c', 'd'].map(id => ({ t: { id } }));
  S.answered = [];
  assert.equal(nextAskAfter('b', list), 'c');
  assert.equal(nextAskAfter('d', list), 'a', 'past the end it starts over');
  S.answered = [{ id: 'c' }];
  assert.equal(nextAskAfter('b', list), 'd', 'an answered one is passed over');
  S.answered = [];
});

test('a person who moved on while the answer was sent is not moved again', async () => {
  const env = engine();
  await go(env, '#/needs/P-1');
  S.pick['P-1'] = 'A';
  const sending = submitAnswer('P-1', '', { where: 'page' });
  env.loc.hash = '#/learning'; S.r = { view: 'learning', id: null, tab: null, ticket: null }; // the owner switched page during the request
  await sending;
  assert.equal(env.loc.hash, '#/learning');
  assert.equal(env.hist.pushed.length, 0, 'no history entry was made for them');
  assert.equal(S.answered[0].id, 'P-1', 'the answer itself still counts');
});

test('in the graph pane the next open question of the outcome shows, and the pane closes when none is left', async () => {
  const env = engine();
  await go(env, '#/graph/P', 'needs');
  S.r = { view: 'graph', id: null, tab: null, ticket: 'P' }; env.loc.hash = '#/graph/~/P';
  S.pick['P-1'] = 'A';
  await submitAnswer('P-1', '', { where: 'page' });
  assert.equal(S.gq, 'P-2'); assert.equal(S.gtab, 'needs');
  S.pick['P-2'] = 'A';
  await submitAnswer('P-2', '', { where: 'page' });
  assert.equal(S.gq, null); assert.equal(S.r.ticket, null, 'the pane is closed');
  assert.equal(graphSideHtml(), '');
});

// A report: after an answer the rich question went away and the ticket's raw markdown showed for seconds, and after
// the last one an empty Needs you screen stayed. The engine here lags as the real one does: the answer is in the entries while the ticket
// list still says waiting. Every engine read along the way draws the page; none may show the raw body, or a blank.
function laggingEngine() {
  const answered = { 'P-1': false, 'P-2': false };
  const body = '## Raw heading\n\n**bold body** and `code`';
  const doc = { hash: 'h1', name: 'report.md', type: 'text/markdown' };
  const entries = id => [Qe(1, { text: `Ship ${id}?`, attachments: [doc] }), ...(answered[id] ? [{ kind: 'answer', round: 1, body: { choice: 'Yes' } }] : [])];
  const tickets = () => [T('P', null, 'running'), T('P-1', 'P', 'waiting', { updated: 1, body }), T('P-2', 'P', 'waiting', { updated: 2, body })];
  const shots = [], shoot = () => shots.push(S.r.view === 'needs'
    ? needsHtml(viewModel().asks, { sel: S.r.ticket, detail: viewModel().detail, answered: viewModel().answered, sent: S.sent })
    : graphSideHtml());
  const env = makeEnv(engineRoutes({
    tickets: tickets(),
    extra: {
      'GET tickets?limit=500&offset=0': () => { shoot(); return tickets(); }, // still waiting: the engine has not moved them yet
      'GET questions?state=open&limit=1000': () => rows(Object.keys(answered).filter(k => !answered[k])),
      'GET tickets/P-1': () => { shoot(); return { id: 'P-1', entries: entries('P-1') }; },
      'GET tickets/P-2': () => { shoot(); return { id: 'P-2', entries: entries('P-2') }; },
      'POST tickets/P-1/answer': () => { answered['P-1'] = true; return { ok: true }; },
      'POST tickets/P-2/answer': () => { answered['P-2'] = true; return { ok: true }; },
    },
  }));
  return { env, shots };
}
const rawOrBlank = html => /bold body|Raw heading|\*\*|class="skel"|Nothing waits for you/.test(html);

test('in the graph pane an answer never shows the raw ticket text or a blank; after the last one the pane closes', async () => {
  await wait(30);
  const { env, shots } = laggingEngine();
  await go(env, '#/graph/P', 'needs');
  S.r = { view: 'graph', id: null, tab: null, ticket: 'P' }; env.loc.hash = '#/graph/~/P';
  S.gq = 'P-1'; S.pick['P-1'] = 'A';
  shots.length = 0;
  await submitAnswer('P-1', '', { where: 'page' });
  assert.ok(shots.length > 1, 'the page was drawn during the send');
  for (const h of shots) { assert.ok(!rawOrBlank(h), h); assert.match(h, /Ship P-1\?|Ship P-2\?/); assert.match(h, /report/, 'the document stays'); }
  assert.match(graphSideHtml(), /Ship P-2\?/, 'the next question, whole');
  S.pick['P-2'] = 'A'; shots.length = 0;
  await submitAnswer('P-2', '', { where: 'page' });
  for (const h of shots) assert.ok(!rawOrBlank(h) && /Ship P-2\?/.test(h), h);
  assert.equal(S.r.ticket, null, 'the last answer closes the pane');
  assert.equal(graphSideHtml(), '');
});

test('on the Needs page an answer never shows the raw ticket text; after the last one the page goes Home', async () => {
  await wait(30);
  const { env, shots } = laggingEngine();
  await go(env, '#/needs/P-1');
  S.pick['P-1'] = 'A'; shots.length = 0;
  await submitAnswer('P-1', '', { where: 'page' });
  for (const h of shots) assert.ok(!rawOrBlank(h) && /Ship P-[12]\?/.test(h), h);
  assert.equal(S.r.ticket, 'P-2');
  S.pick['P-2'] = 'A'; shots.length = 0;
  await submitAnswer('P-2', '', { where: 'page' });
  for (const h of shots) assert.ok(!rawOrBlank(h) && /Ship P-2\?/.test(h), h);
  assert.equal(S.r.view, 'home', 'no empty Needs you screen is left');
  // the answered one, opened again from the list, reads as the question did: never its raw text
  const h = needsHtml(viewModel().asks, { sel: 'P-1', detail: viewModel().detail, answered: viewModel().answered });
  assert.ok(!rawOrBlank(h) && /You answered/.test(h), h);
});

test('a failed send keeps the question drawn and the typed answer, and says so', async () => {
  await wait(30);
  const { env, shots } = laggingEngine();
  env.routes['POST tickets/P-1/answer'] = { status: 500, json: { error: 'down' } };
  await go(env, '#/needs/P-1');
  S.pick['P-1'] = 'A'; shots.length = 0;
  await submitAnswer('P-1', 'my words', { where: 'page' });
  assert.equal(S.sending, null);
  assert.equal(S.draft['P-1'], 'my words');
  const h = needsHtml(viewModel().asks, { sel: 'P-1', detail: viewModel().detail, answered: viewModel().answered, sent: S.sent, draft: S.draft['P-1'] });
  assert.match(h, /Ship P-1\?/); assert.match(h, /msg-err/); assert.match(h, /my words/);
  assert.equal(shots.filter(rawOrBlank).length, 0);
});

test('the form answers its own ticket, not the one open; the graph box answers its own too', async () => {
  const env = engine();
  await go(env, '#/needs/P-1');
  S.pick['P-2'] = 'B';
  dispatcher.dispatch('submit', clickEv(form('answer', { id: 'P-2' })));
  await wait(20);
  assert.equal(env.sent('POST', /answer/)[0].path, 'tickets/P-2/answer');
  const env2 = await fresh();
  await go(env2, '#/needs/P-1');
  S.pick['P-1'] = 'A';
  dispatcher.dispatch('submit', clickEv(form('answer', {}))); // no data-id: the open ticket
  await wait(20);
  assert.equal(env2.sent('POST', /answer/)[0].path, 'tickets/P-1/answer');
  const env3 = await fresh();
  await go(env3, '#/graph/~/P');
  S.detail['P-2'] ??= { id: 'P-2', entries: [Qe(1)] };
  S.pick['P-2'] = 'A';
  dispatcher.dispatch('submit', clickEv(form('ganswer', { id: 'P-2' })));
  await wait(20);
  assert.equal(env3.sent('POST', /answer/)[0].path, 'tickets/P-2/answer');
});

test('the graph box closes its question by round, files it as answered and shows Reading your answer; it does not move the page', async () => {
  const env = engine();
  await go(env, '#/graph/~/P');
  S.pick['P-1'] = 'A';
  await submitAnswer('P-1', '', { where: 'box' });
  assert.equal(S.gclosed[closeKey('P-1', { round: 1 })], true);
  assert.equal(S.gclosed['P-1'], undefined, 'keyed by ticket and round, not by ticket');
  assert.equal(S.answered[0].id, 'P-1');
  assert.ok(S.reading.has('P-1'));
  assert.equal(env.hist.pushed.length, 0);
});

test('a round that was closed first reads as answered elsewhere, from the Needs form and from the graph box alike', async () => {
  for (const where of ['page', 'box']) {
    const env = await fresh({ 'POST tickets/P-1/answer': { status: 409, json: { error: 'no question in that round', code: 'answer_conflict', details: { answer: { choice: 'Green', text: '' } } } } });
    await go(env, where === 'page' ? '#/needs/P-1' : '#/graph/~/P');
    S.pick['P-1'] = 'A'; S.draft['P-1'] = 'typed';
    await submitAnswer('P-1', 'typed', { where });
    assert.equal(S.answered[0].elsewhere, true, where);
    assert.equal(S.answered[0].text, 'Green', where);
    assert.equal(S.gmsg, 'Answered somewhere else first: Green. Your answer was not sent.', where);
    assert.equal(S.sent, null, where); assert.equal(S.draft['P-1'], '', where);
    assert.equal(S.reading.has('P-1'), false, `${where}: nothing waits to be read`);
  }
  const bare = await fresh({ 'POST tickets/P-1/answer': { status: 409, json: { error: 'no question in that round' } } });
  await go(bare, '#/needs/P-1'); S.pick['P-1'] = 'A';
  await submitAnswer('P-1', '', { where: 'page' });
  assert.equal(S.gmsg, 'This question is no longer open. Your answer was not sent.');
  assert.equal(answeredFirst({ status: 409, code: 'answer_conflict' }), true);
  assert.equal(answeredFirst({ status: 409, message: 'other' }), false);
  assert.equal(answeredFirst({ status: 500, code: 'answer_conflict' }), false);
});

test('another failure shows what went wrong; the page keeps what was typed, the graph box does not need to', async () => {
  const env = engine({ 'POST tickets/P-1/answer': { status: 401, json: {} } });
  await go(env, '#/needs/P-1'); S.pick['P-1'] = 'A';
  await submitAnswer('P-1', 'my words', { where: 'page' });
  assert.deepEqual(S.sent, { id: 'P-1', err: true, msg: 'Could not send: Outcome Factory needs a token for writes.' });
  assert.equal(S.draft['P-1'], 'my words');
  await submitAnswer('P-1', 'box words', { where: 'box' });
  assert.equal(S.sent.err, true);
  assert.equal(S.draft['P-1'], 'my words', 'the box leaves the draft alone');
  assert.equal(S.answered.length, 0, 'nothing was answered');
});

test('an answer that cannot be formed says what is missing, and the box opens its note field when nothing was written', async () => {
  const env = engine();
  await go(env, '#/needs/P-1');
  await submitAnswer('P-1', '', { where: 'page' });
  assert.equal(S.sent.code, 'pick-one');
  assert.equal(S.noteOpen['P-1'], undefined);
  await submitAnswer('P-1', '', { where: 'box' });
  assert.equal(S.noteOpen['P-1'], true);
  assert.equal(env.sent('POST', /./).length, 0, 'nothing was sent');
  S.detail['P-1'] = { id: 'P-1', entries: [] };
  await submitAnswer('P-1', '', { where: 'page' });
  assert.equal(S.sent.code, 'write-answer', 'no open question and no words');
});

test('with no open question the words go as a note; an engine without the answer route takes the answer as a note too', async () => {
  const env = engine({ 'POST tickets/P-1/notes': { ok: true } });
  await go(env, '#/needs/P-1');
  S.detail['P-1'] = { id: 'P-1', entries: [] };
  await submitAnswer('P-1', 'just words', { where: 'page' });
  assert.equal(env.sent('POST', /notes/)[0].body.text, 'just words');
  const env2 = await fresh({ 'POST tickets/P-1/answer': { status: 404, json: {} }, 'POST tickets/P-1/notes': { ok: true } });
  await go(env2, '#/needs/P-1'); S.pick['P-1'] = 'A';
  await submitAnswer('P-1', 'with words', { where: 'page' });
  assert.equal(env2.sent('POST', /notes/)[0].body.text, 'Yes: with words');
  const env3 = await fresh({ 'POST tickets/P-1/answer': { status: 404, json: {} }, 'POST tickets/P-1/notes': { status: 405, json: {} }, 'POST events': { ok: true } });
  await go(env3, '#/needs/P-1'); S.pick['P-1'] = 'A';
  await submitAnswer('P-1', '', { where: 'page' });
  const ev = env3.sent('POST', /events/)[0].body;
  assert.equal(ev.type, 'note'); assert.equal(ev.payload.text, 'Yes');
  assert.equal(saidOf({ choice: 'A', text: 'b' }), 'A: b'); assert.equal(saidOf({ choice: null, text: 'b' }), 'b');
  void sendAnswer;
});

test('Reading your answer ends when the engine has read it, or after the timeout; the waits back off', async () => {
  const env = engine();
  await go(env, '#/graph/~/P');
  S.pick['P-1'] = 'A';
  await submitAnswer('P-1', '', { where: 'box' });
  assert.ok(S.reading.has('P-1'));
  S.reading.delete('P-1'); stopChasing(); await wait(5); // the ended chases clear their own marks
  timers.length = 0;
  readingAnswer('P-2');
  assert.ok(S.reading.has('P-2'));
  assert.equal(timers.at(-1)[1], 1500, 'asked again after 1.5 s');
  await timers.at(-1)[0]();         // the loop's wait is over; P-2 still asks: the engine has not read it yet
  await wait(20);
  assert.ok(S.reading.has('P-2'));
  assert.equal(timers.at(-1)[1], 3000, 'the next wait is twice as long');
  const realNow = Date.now; Date.now = () => realNow() + 46000; // and after 45 s the page stops waiting
  try { timers.at(-1)[0](); await wait(20); } finally { Date.now = realNow; }
  assert.equal(S.reading.has('P-2'), false);
  stopChasing();
  flush();
});

test('pick lists: Select all and Select none set every card on or off; a pick toggles; None of these stands alone', async () => {
  const env = engine();
  const multi = Qe(1, { multi: true, choices: [{ label: 'a-one' }, { label: 'b-two' }, { label: 'c-three' }] });
  env.routes['GET tickets/P-1'] = { id: 'P-1', entries: [multi] };
  await go(env, '#/needs/P-1');
  const click = act => dispatcher.dispatch('click', clickEv({ dataset: { act }, tagName: 'BUTTON' }));
  click('mall:P-1:all');
  assert.equal(S.pick['P-1'].length, 3);
  click('mall:P-1:none');
  assert.deepEqual(S.pick['P-1'], []);
  click('mpick:P-1:A');
  assert.deepEqual(S.pick['P-1'], ['A']);
  click('mpick:P-1:C');
  assert.deepEqual(S.pick['P-1'], ['A', 'C']);
  click('mpick:P-1:A');
  assert.deepEqual(S.pick['P-1'], ['C']);
  // a pick-one list holds the key chosen (the Needs page's own pick: and the graph's gpick:)
  const q1 = Qe(1, { choices: [{ label: 'Yes' }, { label: 'No' }] });
  env.routes['GET tickets/P-2'] = { id: 'P-2', entries: [q1] };
  await load();
  dispatcher.dispatch('click', clickEv({ dataset: { act: 'pick:B', for: 'P-2' }, tagName: 'A' }));
  assert.equal(S.pick['P-2'], 'B');
  dispatcher.dispatch('click', clickEv({ dataset: { act: 'gpick:P-2:A' }, tagName: 'BUTTON' }));
  assert.equal(S.pick['P-2'], 'A');
  assert.equal(openQuestion(S.detail['P-2'].entries).round, 1);
});

test('Send answer is busy while the answer saves: the button says so, and a second press sends nothing', async () => {
  const env = await fresh();
  await go(env, '#/needs/P-1');
  S.pick['P-1'] = 'A';
  const first = submitAnswer('P-1', '', { where: 'page' });
  assert.equal(S.sent?.busy, true, 'the save shows as in progress at once');
  await submitAnswer('P-1', '', { where: 'page' });
  await first;
  assert.equal(env.sent('POST', /answer/).length, 1, 'one write for two presses');
  assert.ok(!S.sent?.busy, 'the busy mark goes when the save ends');
});
