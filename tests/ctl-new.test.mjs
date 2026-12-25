// New outcome: the planner chat, the form it fills, and saving.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { S } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import { chat, saveOutcome, fillForm } from '../web/ctl/new.js';
import { setLive } from '../web/ctl/load.js';
import { applyRoute } from '../web/ctl/nav.js';
import { makeEnv, engineRoutes } from './fe-env.mjs';
import { newHtml } from '../web/views/new.js';
import { readFileSync, readdirSync } from 'node:fs';

const realSetTimeout = globalThis.setTimeout, held = [];
const wait = ms => new Promise(r => realSetTimeout(r, ms));
afterEach(() => wait(10));
const sse = chunks => chunks.map(c => `data: ${JSON.stringify(c)}\n\n`);
const click = (act, extra = {}) => { const e = { target: { closest: sel => (sel === '[data-act]' ? { dataset: { act }, ...extra } : null) }, preventDefault() { this.prevented = true; } }; dispatcher.dispatch('click', e); return e; };
const startNew = extra => { const env = makeEnv(engineRoutes({ extra })); env.loc.hash = '#/new'; applyRoute(); return env; };

test('the planner\'s message has its own field: the connection state is never overwritten while it streams, and the finished message is there once', async () => {
  startNew({ 'POST planner/stream': { status: 200, stream: sse([{ type: 'start', messageId: 'm1' }, { type: 'text-start' }, { type: 'text-delta', delta: 'Hello' }, { type: 'text-end' }, { type: 'finish' }]) } });
  S.live = 'live';
  const seen = [];
  const run = chat('Make it fast');
  assert.equal(S.busy, true);
  await wait(0);
  setLive('polling'); // the stream drops in the middle of a chat
  await run;
  assert.equal(S.live, 'polling', 'a string of the connection state, never a message');
  assert.equal(typeof S.live, 'string');
  const assistant = S.msgs.filter(m => m.role === 'assistant');
  assert.equal(assistant.length, 1, 'no copy of the message that was in progress');
  assert.equal(assistant[0].parts[0].text, 'Hello');
  assert.equal(S.chatLive, null);
  assert.equal(S.busy, false);
  assert.equal(S.planner, true);
  void seen; void held;
});

test('a proposal fills the form; the person\'s later edits stay until the next proposal', async () => {
  const env = startNew({ 'POST planner/stream': { status: 200, stream: sse([{ type: 'tool-input-available', toolName: 'proposeOutcome', toolCallId: 'c1', input: { title: 'Ship it', lines: ['It runs'], plan: [{ text: 'Build', job: 'build' }] } }]) } });
  await chat('go');
  assert.equal(S.form.title, 'Ship it'); assert.deepEqual(S.form.lines, ['It runs']); assert.equal(S.form.plan[0].text, 'Build');
  S.form.title = 'Mine';
  fillForm({ lines: ['Another'] });
  assert.equal(S.form.title, 'Mine', 'no title in the proposal: the edit stays');
  assert.deepEqual(S.form.lines, ['Another']);
  assert.deepEqual(env.sent('POST', /planner\/stream/)[0].body.outcome, { title: '', lines: [], plan: [] }, 'the outcome sent is the form as it was');
});

test('an engine without the stream route uses the JSON planner; one with no planner says so; an error shows in the chat', async () => {
  const env = startNew({ 'POST planner/stream': { status: 404, json: {} }, 'POST planner': { reply: 'What for?', suggestions: ['Speed', 'Cost'], lessons: ['L1'] } });
  await chat('hi');
  assert.equal(S.planner, true);
  assert.equal(S.msgs.at(-1).parts[0].input.question, 'What for?');
  assert.deepEqual(S.form.lessons, ['L1']);
  assert.equal(env.sent('POST', /^planner$/)[0].body.message, 'hi');
  const none = startNew({ 'POST planner/stream': { status: 501, json: {} } });
  await chat('hi'); assert.equal(S.planner, false); void none;
  const bad = startNew({ 'POST planner/stream': { status: 500, json: { error: 'boom' } } });
  await chat('hi');
  assert.equal(S.msgs.at(-1).error, 'Could not ask the planner: boom.'); void bad;
  const noPlanner = startNew({ 'POST planner/stream': { status: 404, json: {} }, 'POST planner': { status: 501, json: {} } });
  await chat('hi'); assert.equal(S.planner, false); void noPlanner;
});

test('an answer to the open question closes it first; a second message while one is working is ignored; the keys 1 to 4 and the choose action answer it', async () => {
  const env = startNew({ 'POST planner/stream': { status: 200, stream: sse([{ type: 'tool-input-available', toolName: 'askQuestion', toolCallId: 'q1', input: { question: 'Which?', choices: ['Red', 'Blue'] } }]) } });
  await chat('start');
  const q = S.msgs.at(-1).parts.at(-1);
  assert.equal(q.state, 'input-available');
  env.routes['POST planner/stream'] = { status: 501, json: {} };
  click('choose:q1:1');
  await wait(10);
  const asked = S.msgs.find(m => m.parts.some(p => p.toolCallId === 'q1')).parts.find(p => p.toolCallId === 'q1');
  assert.equal(asked.state, 'output-available'); assert.deepEqual(asked.output, { answer: 'Blue' });
  S.busy = true; const n = S.msgs.length; await chat('ignored'); assert.equal(S.msgs.length, n);
  await chat(''); assert.equal(S.msgs.length, n);
});

test('the form\'s actions work only on New outcome; adding and removing lines and plan rows keeps one row', async () => {
  const env = startNew();
  click('addline'); assert.equal(S.form.lines.length, 2);
  click('addplan'); assert.equal(S.form.plan.length, 2);
  click('rmline:0'); click('rmline:0'); assert.deepEqual(S.form.lines, ['']);
  click('rmplan:1'); click('rmplan:0'); assert.deepEqual(S.form.plan, [{ text: '' }]);
  env.loc.hash = '#/graph'; applyRoute();
  click('addline'); assert.equal(S.form.lines.length, 1, 'not on the New outcome page: nothing happens');
});

test('typing in the form keeps S.form in step', async () => {
  startNew();
  const inputs = []; dispatcher.install({ addEventListener: (t, fn) => inputs.push([t, fn]) });
  const input = inputs.find(i => i[0] === 'input')[1];
  const field = (props, dataset = {}) => ({ target: { closest: () => null, dataset, ...props } });
  input(field({ name: 'title', value: 'T' })); input(field({ name: 'repo', value: 'r' }));
  input(field({ value: 'L0' }, { line: '0' })); input(field({ value: 'P0' }, { plan: '0' })); input(field({ value: '2' }, { planline: '0' }));
  assert.deepEqual([S.form.title, S.form.repo, S.form.lines[0], S.form.plan[0].text, S.form.plan[0].line], ['T', 'r', 'L0', 'P0', 2]);
});

// The ticket door's live answers (tests/fixtures/filing-live.json, captured from the engine's POST /api/filing on a scratch engine).
const LIVE = JSON.parse(readFileSync(new URL('./fixtures/filing-live.json', import.meta.url), 'utf8'));
const sheet = () => Object.assign(S.form, { title: 'Invoices show their currency', repo: 'r',
  lines: ['Invoices show currency\nEvery invoice shows its currency code.', 'Totals add up\nEach total equals the sum of its rows.'],
  plan: [{ text: 'Add the currency field', line: 1 }, { text: 'Show it on the invoice', line: 1 }, { text: 'Check the totals', line: 2 }] });

test('saving asks for a title first, and for a ticket', async () => {
  const env = startNew({ 'POST filing': LIVE.filed.body });
  await saveOutcome();
  assert.deepEqual(S.newMsg, { err: true, text: 'Say what should be true first.' });
  S.form.title = 'Ship it';
  await saveOutcome();
  assert.equal(S.newMsg.text, 'Add at least one ticket to the plan.');
  assert.equal(env.sent('POST', /./).length, 0, 'nothing is sent');
});

test('the sheet is filed as one plan through the ticket door, and the new card opens under its tracker id', async () => {
  const env = startNew({ 'POST filing': LIVE.filed.body, 'GET tickets': [{ id: 'T-1', title: LIVE.ticket.title, job: 'review', updated: 1 }] });
  sheet();
  await saveOutcome();
  const filed = env.sent('POST', /^filing$/);
  assert.equal(filed.length, 1, 'one call to POST /api/filing');
  assert.equal(env.sent('POST', /^events/).length, 0, 'none to POST /api/events');
  const plan = filed[0].body;
  assert.equal(plan.outcome.title, 'Parent: Invoices show their currency');
  assert.deepEqual(plan.outcome.lines, ['Invoices show currency\nEvery invoice shows its currency code.', 'Totals add up\nEach total equals the sum of its rows.']);
  assert.deepEqual(plan.tickets.map(t => [t.key, t.line, t.repo, t.blockers]), [['step-1', 1, 'r', []], ['step-2', 1, 'r', ['step-1']], ['step-3', 2, 'r', ['step-2']]]);
  assert.deepEqual(plan.tickets.map(t => t.done), [['Invoices show currency'], ['Invoices show currency'], ['Totals add up']]);
  assert.match(plan.key, /^ui-/, 'the sheet\'s own key: a send again of the same sheet files nothing twice');
  assert.equal(S.newMsg.text, 'Filed T-1: T-1-1, T-1-2, T-1-3', 'the ids are the receipt\'s');
  assert.match(env.loc.hash, /^#\/graph\/~\/T-1$/, 'the new card opens under its tracker id');
  assert.equal(S.form.title, '');
});

test('a refused plan shows each fault in the sheet, keeps what was typed, and files nothing', async () => {
  const env = startNew({ 'POST filing': { status: LIVE.refused.status, json: LIVE.refused.body } });
  sheet(); S.form.repo = ''; S.form.lines[0] = 'Invoices show currency';
  const typed = structuredClone({ ...S.form, key: undefined });
  await saveOutcome();
  assert.equal(env.sent('POST', /./).length, 1);
  assert.equal(S.newMsg.err, true);
  assert.equal(S.newMsg.text, 'Nothing was filed. Fix each fault and file again.');
  assert.deepEqual(S.newMsg.faults, [
    { at: 'The outcome', text: 'in no work stream' },
    { at: 'Line 1', text: 'line 1 has no description under it' },
    { at: 'Line 2', text: 'line 2 "Totals add up" has no session ticket' },
    { at: 'Ticket 1', text: 'needs one repo: label, has 0' },
    { at: 'Ticket 1', text: 'in no work stream: nothing would ever start it' },
  ]);
  const html = newHtml(S.form, { planner: false, msg: S.newMsg });
  for (const f of S.newMsg.faults) assert.ok(html.includes(`<li><b>${f.at}</b> ${f.text.replace(/"/g, '&quot;')}</li>`), f.text);
  assert.deepEqual({ ...S.form, key: undefined }, typed, 'what the person typed is still there');
  assert.match(html, /value="Invoices show their currency"/);
  assert.equal(S.busy, false);
  assert.match(env.loc.hash, /^#\/new/, 'the sheet stays open');
});

test('a person who left the page while it filed is not moved to the new outcome', async () => {
  let release; const env = startNew({ 'POST filing': () => new Promise(r => { release = () => r(LIVE.filed.body); }) });
  sheet();
  const saving = saveOutcome();
  await wait(0);
  env.loc.hash = '#/learning'; applyRoute();
  release();
  await saving;
  assert.equal(env.loc.hash, '#/learning');
});

test('a second save while the first is out sends one set of events', async () => {
  let release; const env = startNew({ 'POST filing': () => new Promise(r => { release = () => r(LIVE.filed.body); }) });
  sheet();
  const first = saveOutcome(), second = saveOutcome();
  await wait(0);
  release();
  await Promise.all([first, second]);
  assert.equal(env.sent('POST', /^filing$/).length, 1, 'one call to POST /api/filing');
});

test('a failed send shows why and leaves the form', async () => {
  startNew({ 'POST filing': { status: 401, json: {} } });
  sheet();
  await saveOutcome();
  assert.equal(S.newMsg.text, 'Could not send: Outcome Factory needs a token for writes.');
  assert.equal(S.busy, false); assert.equal(S.form.title, 'Invoices show their currency');
});

test('no code in web/ posts a ticket.upsert: every ticket the app files goes through the ticket door', () => {
  const root = new URL('../web/', import.meta.url), hits = [];
  for (const f of readdirSync(root, { recursive: true })) {
    if (!/\.(m?js|html)$/.test(f)) continue;
    if (readFileSync(new URL(f, root), 'utf8').includes('ticket.upsert')) hits.push(f);
  }
  assert.deepEqual(hits, []);
});
