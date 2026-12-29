// The npm setup card: one card for the question that asks to set npm up, in six states (ready, running, approve, done, failed, cannot).
// It shows only while the setting cards.npm is on; with it off, or when the engine call fails, the question keeps today's form.
import test from 'node:test';
import assert from 'node:assert/strict';
import { S } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import { useSettings } from '../web/model/owner-settings.js';
import { openQuestion } from '../web/model/questions.js';
import { npmCardOf } from '../web/model/npm-card.js';
import { askNodeHtml, needsHtml } from '../web/views/question.js';
import { load, reread } from '../web/ctl/load.js';
import { startNpm, stopNpm, npmNote, npmPrimary } from '../web/ctl/npm.js';
import { sendByKey } from '../web/ctl/answer.js';
import { makeEnv, engineRoutes, T, Qe } from './fe-env.mjs';

const STEPS = [['Check the package', 'd'], ['Ask npm for the right to publish', 'r'], ['Wait for your approval', 'n'], ['Confirm', 'n']];
const steps = (...states) => STEPS.map(([label], i) => ({ label, state: { d: 'done', r: 'running', n: 'todo', x: 'failed' }[states[i]] }));
const npm = (extra = {}) => ({ package: 'sample-pkg', repo: 'sample-org/sample-pkg', workflow: 'release.yml', where: 'the Mac in the hall', state: 'idle', steps: steps('n', 'n', 'n', 'n'), ...extra });
const body = n => ({ text: 'Set up npm for sample-pkg. Run this line: npm trust github sample-pkg --repo sample-org/sample-pkg', choices: [], npm: n });
const ask = n => ({ t: { id: 'P-1' }, q: { round: 1, body: body(n) } });
const draw = (n, o = {}) => askNodeHtml(ask(n), { preview: {}, ...o });
const on = () => useSettings({ 'cards.npm': true });
const off = () => useSettings(null);

const SIX = {
  ready: { n: npm(), title: 'Set up sample-pkg on npm?', steps: [], primary: 'Set up npm' },
  running: { n: npm({ state: 'running', steps: steps('d', 'r', 'n', 'n') }), title: 'Setting up sample-pkg on npm', steps: ['done', 'running', 'not started', 'not started'], primary: null },
  approve: { n: npm({ state: 'running', url: 'https://npm.example/approve/1', steps: steps('d', 'd', 'r', 'n') }), title: 'Setting up sample-pkg on npm', steps: ['done', 'done', 'running', 'not started'], primary: 'Open the browser page ↗' },
  done: { n: npm({ state: 'done', releaseUrl: 'https://release.example/1', steps: [...steps('d', 'd', 'd', 'r').slice(0, 3), { label: 'The first release is running', state: 'running', note: 'Later releases publish without you' }] }), title: 'sample-pkg is set up on npm', steps: ['done', 'done', 'done', 'running'], primary: 'Open the release ↗' },
  failed: { n: npm({ state: 'failed', error: 'npm refused the request.\nmore', steps: steps('d', 'x', 'n', 'n') }), title: 'Setting up sample-pkg on npm', steps: ['done', 'failed', 'not started', 'not started'], primary: 'Try again' },
  cannot: { n: npm({ canRun: false, why: 'npm is not signed in on this Mac.' }), title: 'This Mac cannot set up npm', steps: [], primary: null },
};

test('each of the six states shows its title, its steps in words and its buttons', () => {
  on();
  for (const [name, s] of Object.entries(SIX)) {
    const h0 = draw(s.n), h = h0.replace(/<span class="qname">([^<]*)<\/span>/g, '$1'), card = npmCardOf(ask(s.n).q, { on: true });
    assert.equal(card.id, name);
    assert.ok(h.includes(`<h1 class="">${s.title}</h1>`), `${name}: title`);
    const rows = [...h.matchAll(/<li class="qstep"[^>]*data-step="([a-z ]+)"/g)].map(m => m[1]);
    assert.deepEqual(rows, s.steps, `${name}: each step says its state in words`);
    if (name === 'ready') assert.match(h, /Runs on this Mac\. The right to publish goes to sample-org\/sample-pkg\./, 'ready: where it runs'); else assert.doesNotMatch(h, /Runs on this Mac/, `${name}: where it runs is said once, on the first card`);
    if (name === 'done') assert.match(h, /The first release is running[^]*Later releases publish without you/, 'done: the first release runs');
    if (s.primary) assert.match(h, new RegExp(`class="(qadd|qsec)"[^>]*>${s.primary}`), `${name}: primary`); else assert.doesNotMatch(h, /class="qadd" [^>]*data-act|data-act="npm(setup|open)"/, `${name}: no primary`);
    assert.doesNotMatch(h, /Send answer/, `${name}: the card replaces Send answer`);
    if (name === 'ready') assert.match(h0, /<span class="qname">sample-org\/sample-pkg[.,;:]?<\/span>/, `${name}: a name stays whole, never broken at its hyphen`);
  }
  assert.equal([...new Set(Object.keys(SIX))].length, 6);
});

test('the commands sit in the question fold, and the card draws only existing parts', () => {
  on();
  const h = draw(SIX.ready.n);
  assert.match(h, /<details class="qd"><summary>Show the commands<\/summary><div class="qcmds">[^]*data-act="gcopy">Copy/);
  assert.doesNotMatch(draw(SIX.done.n), /Not now/, 'a finished setup has nothing to put off');
});

test('a machine that cannot run the setup gives a card with the reason and the commands, and no Set up npm button', () => {
  on();
  const h = draw(SIX.cannot.n).replace(/<span class="qtok">([^<]*)<\/span>/g, '$1');
  assert.match(h, /npm is not signed in on this Mac\./);
  assert.match(h, /class="qcmds"[^]*npm trust github sample-pkg[^]*>Copy</);
  assert.doesNotMatch(h, /Set up npm</);
  assert.doesNotMatch(h, /data-act="npmsetup"/);
});

test('on a phone the card says to open the question on the Mac, has no main button and keeps Not now', () => {
  on();
  for (const k of ['ready', 'failed']) {
    const c = npmCardOf(ask(SIX[k].n).q, { on: true, phone: true });
    assert.equal(c.primary, null, `${k}: no main button on a phone, as the approved card`);
    assert.match(c.away, /Open this question on the Mac to (set up npm|try again)\./, k);
    assert.equal(c.later, true, `${k}: Not now stays`);
  }
  for (const k of ['running', 'approve', 'done', 'cannot']) assert.doesNotMatch(npmCardOf(ask(SIX[k].n).q, { on: true, phone: true }).away, /Open this question/, k);
  assert.ok(npmCardOf(ask(SIX.approve.n).q, { on: true, phone: true }).primary, 'the approval page opens on a phone, so its button stays');
});

test('Not now is a footer button on ready and failed, and the failed step carries its own reason', () => {
  on();
  for (const k of ['ready', 'failed']) assert.match(draw(SIX[k].n), /class="qsec" data-act="npmlater" data-id="P-1">Not now</, k);
  for (const k of ['running', 'approve', 'done', 'cannot']) assert.doesNotMatch(draw(SIX[k].n), /npmlater/, k);
  assert.match(draw(SIX.failed.n), /data-step="failed"[^]*<p class="qwhy">npm refused the request\. Try again starts from this step\.<\/p>/, 'the reason sits under the step that failed');
  assert.match(draw(SIX.approve.n), /<p class="qwhy">Waits for your passkey in the browser<\/p>/);
  assert.doesNotMatch(draw(SIX.cannot.n), /qstep/, 'a machine that cannot run it shows no steps');
});

test('the commands fold shut on ready, and stay open where the setup cannot run', () => {
  on();
  assert.match(draw(SIX.ready.n), /<details class="qd">/);
  assert.doesNotMatch(draw(SIX.cannot.n), /<details/);
  for (const k of ['running', 'approve', 'done', 'failed']) assert.doesNotMatch(draw(SIX[k].n), /Show the commands/, k);
});

test('Add note is in every state, also on a phone and while the setup runs', () => {
  on();
  for (const [name, s] of Object.entries(SIX)) assert.match(draw(s.n), /data-act="npmnote:P-1">Add note</, name);
  for (const phone of [true, false]) assert.ok(npmCardOf(ask(SIX.running.n).q, { on: true, phone }).note, `phone ${phone}`);
});

test('with the setting off, a question with no npm field, or a failed engine call, the question keeps today\'s form', () => {
  off();
  const today = draw(SIX.ready.n);
  assert.match(today, /Send answer/); assert.doesNotMatch(today, /qstep|npmsetup/);
  on();
  assert.equal(npmCardOf({ round: 1, body: { text: 'Which?' } }, { on: true }), null);
  assert.equal(npmCardOf({ round: 1, body: { npm: { steps: [] } } }, { on: true }), null, 'an npm field with no package is not drawn');
  assert.equal(npmCardOf(ask(SIX.ready.n).q, { on: true, st: { off: true } }), null);
  assert.equal(npmCardOf(ask(SIX.ready.n).q, { on: true, st: { later: true } }), null);
  assert.match(draw(SIX.ready.n, { preview: { 'npm:P-1': { off: true } } }), /Send answer/);
  off();
});

// ---- the page: the engine call, the browser page and the live update ----

function engine(seq) {
  let i = 0, state = 'idle';
  const n = () => { const cur = seq[Math.min(i, seq.length - 1)]; if (state !== 'idle') i++; return state === 'idle' ? npm() : { ...npm(), ...cur }; };
  const env = makeEnv(engineRoutes({
    tickets: [T('P-1', null, 'waiting')],
    questions: [{ ticket: 'P-1', round: 1, at: 1, text: 'Set up npm', choices: [] }],
    extra: {
      'GET tickets/P-1': () => { return { id: 'P-1', entries: [Qe(1, { choices: [], npm: n() })] }; },
      'POST tickets/P-1/npm': () => { state = 'started'; return { ok: true }; },
      'POST tickets/P-1/notes': () => ({ ok: true }),
    },
  }));
  return env;
}
const q = () => openQuestion(S.detail['P-1'].entries);
const cardNow = () => npmCardOf(q(), { on: true, st: S.preview['npm:P-1'] });

test('Set up npm starts the setup, opens the approval page in the default browser once, and the card updates without a reload', async () => {
  on();
  const env = engine([{ state: 'running', steps: steps('d', 'r', 'n', 'n') }, { state: 'running', url: 'https://npm.example/approve/1', steps: steps('d', 'd', 'r', 'n') }, { state: 'running', url: 'https://npm.example/approve/1', steps: steps('d', 'd', 'r', 'n') }, { state: 'done', url: 'https://npm.example/approve/1', steps: steps('d', 'd', 'd', 'd') }]);
  await load(); await reread('P-1');
  assert.equal(cardNow().id, 'ready');
  const opened = [], seen = [];
  await startNpm('P-1', { wait: async () => { seen.push(cardNow().id); }, open: h => opened.push(h) });
  assert.deepEqual(env.sent('POST', /npm$/).map(c => c.body), [{ round: 1 }]);
  assert.deepEqual(opened, ['https://npm.example/approve/1'], 'the approval page opens once, in the default browser');
  assert.deepEqual(seen, ['running', 'approve', 'approve'], 'each step change shows with no reload');
  assert.equal(cardNow().id, 'done');
  assert.equal(S.preview['npm:P-1'], undefined, 'the page holds no state once the engine says it is done');
});

test('Open the browser page opens the same address again', async () => {
  on();
  engine([{ state: 'running', url: 'https://npm.example/approve/1', steps: steps('d', 'd', 'r', 'n') }]);
  await load(); await reread('P-1');
  S.detail['P-1'].entries = [Qe(1, { choices: [], npm: npm({ state: 'running', url: 'https://npm.example/approve/1' }) })];
  const opened = [];
  await npmPrimary('P-1', { open: h => opened.push(h) });
  assert.deepEqual(opened, ['https://npm.example/approve/1']);
});

test('Stop shows on running and approve only, and ends the setup through the engine', async () => {
  on();
  for (const k of ['running', 'approve']) assert.match(draw(SIX[k].n), /class="qsec" data-act="npmstop" data-id="P-1">Stop</, k);
  for (const k of ['ready', 'done', 'failed', 'cannot']) assert.doesNotMatch(draw(SIX[k].n), /npmstop/, k);
  const env = engine([{ state: 'running', steps: steps('d', 'r', 'n', 'n') }]);
  env.routes['POST tickets/P-1/npm/stop'] = () => ({ ok: true });
  await load(); await reread('P-1');
  S.preview['npm:P-1'] = { busy: true };
  await stopNpm('P-1');
  assert.equal(env.sent('POST', /npm\/stop$/).length, 1);
  assert.equal(S.preview['npm:P-1'], undefined, 'the card follows the engine again');
});

test('a failed engine call leaves the question in today\'s form', async () => {
  on();
  const env = engine([]);
  env.routes['POST tickets/P-1/npm'] = { status: 500, json: { error: 'down' } };
  await load(); await reread('P-1');
  await startNpm('P-1', { wait: async () => {}, open: () => {} });
  assert.equal(cardNow(), null);
  assert.match(askNodeHtml({ t: { id: 'P-1' }, q: q() }, { preview: S.preview }), /Send answer/);
});

test('a sent note goes to the ticket, answers nothing and leaves the card as it was, in every state', async () => {
  on();
  for (const [name, s] of Object.entries(SIX)) {
    const env = engine([]);
    env.routes['GET tickets/P-1'] = () => ({ id: 'P-1', entries: [Qe(1, { choices: [], npm: s.n })] });
    await load(); await reread('P-1');
    const before = cardNow();
    S.noteOpen['P-1'] = true; S.draft['P-1'] = 'one word for the ticket';
    await npmNote('P-1');
    assert.deepEqual(env.sent('POST', /notes$/).map(c => c.body), [{ text: 'one word for the ticket' }], name);
    assert.equal(env.sent('POST', /answer/).length + env.sent('POST', /npm$/).length, 0, `${name}: nothing answered, nothing started`);
    const { say, ...was } = before, { say: said, ...now } = cardNow();
    assert.deepEqual(now, was, `${name}: same state`); assert.match(said, /Note sent/);
    assert.equal(S.draft['P-1'], '');
  }
});

test('Add note opens the field first, and an empty note sends nothing', async () => {
  on();
  const env = engine([]);
  await load(); await reread('P-1');
  S.noteOpen['P-1'] = false;
  await npmNote('P-1');
  assert.equal(S.noteOpen['P-1'], true);
  await npmNote('P-1');
  assert.equal(env.sent('POST', /notes$/).length, 0);
  assert.match(S.preview['npm:P-1'].say, /Write a note first/);
});

test('the primary button answers to the same keys as Send answer', async () => {
  on();
  const env = engine([{ state: 'done', steps: steps('d', 'd', 'd', 'd') }]);
  await load(); await reread('P-1');
  await sendByKey({ dataset: { id: 'P-1', act: 'ganswer' }, querySelector: () => ({ value: '' }) }, { wait: async () => {}, open: () => {} });
  assert.equal(env.sent('POST', /npm$/).length, 1, 'Command+Enter runs Set up npm');
  assert.equal(env.sent('POST', /answer/).length, 0, 'and answers nothing');
});

test('the card is one component: page and box both draw it', () => {
  on();
  const a = ask(SIX.ready.n), n = needsHtml([{ t: a.t, q: a.q, at: 1 }], { sel: 'P-1', detail: { 'P-1': { entries: [{ kind: 'question', ...a.q }] } }, preview: {} });
  assert.match(n, /data-npm="ready"/); assert.match(draw(SIX.ready.n), /data-npm="ready"/);
  off();
});

test('a step the engine names by id only still draws, with a readable label', () => {
  on();
  const n = npm({ state: 'running', steps: [{ id: 'sign-in-to-npm', state: 'done' }, { id: 'check-the-package-name', state: 'waiting' }] });
  const c = npmCardOf(ask(n).q, { on: true });
  assert.deepEqual(c.steps.map(s => [s.label, s.word]), [['Sign in to npm', 'done'], ['Check the package name', 'not started']]);
});
