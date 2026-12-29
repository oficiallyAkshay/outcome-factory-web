// The npm setup card: one card for the question that asks to set npm up, in six states (ready, running, approve, done, failed, cannot).
// It shows only while the setting cards.npm is on; with it off, or when the engine call fails, the question keeps today's form.
import test from 'node:test';
import assert from 'node:assert/strict';
import { S, version } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import { useSettings } from '../web/model/owner-settings.js';
import { openQuestion } from '../web/model/questions.js';
import { npmCardOf } from '../web/model/npm-card.js';
import { askNodeHtml, needsHtml } from '../web/views/question.js';
import { load, reread } from '../web/ctl/load.js';
import { startNpm, stopNpm, npmNote, npmPrimary } from '../web/ctl/npm.js';
import { sendByKey } from '../web/ctl/answer.js';
import { makeEnv, engineRoutes, T, Qe } from './fe-env.mjs';
import { whatsNewBoot } from '../web/ctl/whatsnew.js';

// Fixtures follow the engine's cardOf output (src/npm-setup.mjs): steps carry id and state, a failed step its reason, a done setup its run.
const IDS = ['check-the-package', 'ask-npm-for-the-right', 'wait-for-your-approval', 'confirm'];
const steps = (...states) => IDS.map((id, i) => ({ id, state: { d: 'done', r: 'running', n: 'waiting', x: 'failed' }[states[i]], ...(states[i] === 'x' ? { reason: 'npm refused the request.\nmore' } : {}) }));
const npm = (extra = {}) => ({ package: 'sample-pkg', repo: 'sample-org/sample-pkg', workflow: 'release.yml', where: 'the Mac in the hall', state: 'ready', steps: steps('n', 'n', 'n', 'n'), ...extra });
const body = n => ({ text: 'Set up npm for sample-pkg. Run this line: npm trust github sample-pkg --repo sample-org/sample-pkg', choices: [], npm: n });
const ask = n => ({ t: { id: 'P-1' }, q: { round: 1, body: body(n) } });
const draw = (n, o = {}) => askNodeHtml(ask(n), { preview: {}, ...o });
const on = () => useSettings({ 'cards.npm': true });
const off = () => useSettings(null);

const SIX = {
  ready: { n: npm(), title: 'Set up npm publishing', steps: ['not started', 'not started', 'not started', 'not started'], primary: 'Set up npm' },
  running: { n: npm({ state: 'running', steps: steps('d', 'r', 'n', 'n') }), title: 'Setting up npm', steps: ['done', 'running', 'not started', 'not started'], primary: 'Setting up' },
  approve: { n: npm({ state: 'running', url: 'https://npm.example/approve/1', steps: steps('d', 'd', 'r', 'n') }), title: 'Approve the right to publish on npm', steps: ['done', 'done', 'running', 'not started'], primary: 'Open the browser page' },
  done: { n: npm({ state: 'done', run: 'https://github.com/sample-org/sample-pkg/actions/runs/1', steps: steps('d', 'd', 'd', 'd') }), title: 'npm is set up', steps: ['done', 'done', 'done', 'done'], primary: 'Open the release' },
  failed: { n: npm({ state: 'failed', steps: steps('d', 'x', 'n', 'n') }), title: 'The npm setup stopped', steps: ['done', 'failed', 'not started', 'not started'], primary: 'Try again' },
  cannot: { n: npm({ canRun: false, why: 'npm is not signed in on this Mac.' }), title: 'This Mac cannot set up npm', steps: ['not started', 'not started', 'not started', 'not started'], primary: null },
};

test('each of the six states shows its title, its steps in words and its buttons', () => {
  on();
  for (const [name, s] of Object.entries(SIX)) {
    const h = draw(s.n), card = npmCardOf(ask(s.n).q, { on: true });
    assert.equal(card.id, name);
    assert.ok(h.includes(`<h1 class="">${s.title}</h1>`), `${name}: title`);
    const rows = [...h.matchAll(/<li class="qstep"[^>]*data-step="([a-z ]+)"/g)].map(m => m[1]);
    assert.deepEqual(rows, s.steps, `${name}: each step says its state in words`);
    assert.match(h, /The setup runs on the Mac in the hall\./, `${name}: where it runs`);
    assert.match(h, /may publish (<span class="nb">)?sample-pkg|gets the right to publish (<span class="nb">)?sample-pkg/, `${name}: which repository publishes`);
    if (s.primary) assert.match(h, new RegExp(`class="qadd"[^>]*>${s.primary}`), `${name}: primary`); else assert.doesNotMatch(h, /class="qadd" [^>]*data-act/, `${name}: no primary`);
    assert.doesNotMatch(h, /Send answer/, `${name}: the card replaces Send answer`);
  }
  assert.equal([...new Set(Object.keys(SIX))].length, 6);
});

test('the commands sit in the question fold, and the card draws only existing parts', () => {
  on();
  const h = draw(SIX.ready.n);
  assert.match(h, /<details class="qd"><summary>Show the commands<\/summary><div class="qcmds">[^]*data-act="gcopy">Copy/);
  assert.match(h, /class="st-card"[^]*class="st-row"[^]*data-act="npmlater"[^]*>Not now/, 'the Not now row is a settings card row');
  assert.doesNotMatch(draw(SIX.done.n), /Not now/, 'a finished setup has nothing to put off');
});

test('a machine that cannot run the setup gives a card with the reason and the commands, and no Set up npm button', () => {
  on();
  const h = draw(SIX.cannot.n);
  assert.match(h, /npm is not signed in on this Mac\./);
  assert.match(h, /class="qcmds"[^]*npm trust github sample-pkg[^]*>Copy</);
  assert.doesNotMatch(h, /Set up npm</);
  assert.doesNotMatch(h, /data-act="npmsetup"/);
});

test('on a phone the card says to open the question on the Mac and has no setup button', () => {
  on();
  const card = npmCardOf(ask(SIX.ready.n).q, { on: true, phone: true });
  assert.equal(card.primary, null);
  assert.match(card.text, /Open this question on the Mac/);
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
  assert.match(n, /qstep/); assert.match(draw(SIX.ready.n), /qstep/);
  off();
});

// ---- Stop, Open the release and Try again ----
const RUN = 'https://github.com/sample-org/sample-pkg/actions/runs/1';

test('Set up npm runs through running, approval and done, and the done card opens the release run', async () => {
  on();
  const doneN = { state: 'done', run: RUN, steps: steps('d', 'd', 'd', 'd') };
  const env = engine([{ state: 'running', steps: steps('d', 'r', 'n', 'n') }, { state: 'running', url: 'https://npm.example/approve/1', steps: steps('d', 'd', 'r', 'n') }, doneN]);
  await load(); await reread('P-1');
  const opened = [], seen = [];
  await startNpm('P-1', { wait: async () => { seen.push(cardNow().id); }, open: h => opened.push(h) });
  assert.deepEqual(opened, ['https://npm.example/approve/1']);
  assert.deepEqual(seen.slice(0, 2), ['running', 'approve']);
  const c = cardNow();
  assert.equal(c.id, 'done'); assert.deepEqual(c.primary, { act: 'npmrelease', label: 'Open the release' }); assert.equal(c.release, RUN);
  assert.match(draw(doneN && npm(doneN)), /data-act="npmrelease"[^>]*>Open the release/);
  const rel = []; await npmPrimary('P-1', { open: h => rel.push(h) });
  assert.deepEqual(rel, [RUN]);
  assert.equal(env.sent('POST', /npm$/).length, 1);
});

test('Stop shows in running and approval, calls the Stop route, and the card keeps its finished steps', async () => {
  on();
  for (const n of [npm({ state: 'running', steps: steps('d', 'r', 'n', 'n') }), npm({ state: 'running', url: 'https://npm.example/approve/1', steps: steps('d', 'd', 'r', 'n') })]) assert.match(draw(n), /data-act="npmstop" data-id="P-1">Stop</);
  for (const n of [SIX.ready.n, SIX.done.n, SIX.failed.n]) assert.doesNotMatch(draw(n), /npmstop/);
  const env = engine([]);
  let now = npm({ state: 'running', steps: steps('d', 'r', 'n', 'n') });
  env.routes['GET tickets/P-1'] = () => ({ id: 'P-1', entries: [Qe(1, { choices: [], npm: now })] });
  env.routes['POST tickets/P-1/npm/stop'] = () => { now = npm({ state: 'ready', steps: steps('d', 'n', 'n', 'n') }); return { ok: true }; };
  await load(); await reread('P-1');
  assert.equal(cardNow().id, 'running');
  await stopNpm('P-1');
  assert.equal(env.sent('POST', /npm\/stop$/).length, 1);
  assert.deepEqual(cardNow().steps.map(s => s.word), ['done', 'not started', 'not started', 'not started']);
  assert.equal(cardNow().id, 'ready');
});

test('a failed step shows its reason and Try again, which presses the same route again', async () => {
  on();
  const failed = { state: 'failed', steps: steps('d', 'x', 'n', 'n') };
  const env = engine([failed]);
  await load(); await reread('P-1');
  S.detail['P-1'].entries = [Qe(1, { choices: [], npm: npm(failed) })];
  assert.match(draw(npm(failed)), /npm refused the request[^]*data-act="npmsetup"[^>]*>Try again/);
  await startNpm('P-1', { wait: async () => {}, open: () => {} });
  await startNpm('P-1', { wait: async () => {}, open: () => {} });
  assert.equal(env.sent('POST', /npm$/).length, 2);
});

test('on a phone a failed card keeps the step reason and the names stay whole', () => {
  on();
  const card = npmCardOf(ask(SIX.failed.n).q, { on: true, phone: true });
  assert.ok(card.text.length > 'Open this question on the Mac to try again.'.length, 'the reason comes first');
  assert.match(card.text, /Open this question on the Mac/);
  assert.match(draw(SIX.ready.n), /<span class="nb">sample-pkg<\/span>/);
});

test('on a phone Stop stays in running and approval, with no setup button', () => {
  on();
  for (const k of ['running', 'approve']) {
    const card = npmCardOf(ask(SIX[k].n).q, { on: true, phone: true });
    assert.equal(card.secondary?.act, 'npmstop', k);
    assert.equal(card.primary, null, k);
  }
});

test('each read while the setup runs paints the page again, so a new step or the approval page shows with no reload', async () => {
  on();
  engine([{ state: 'running', steps: steps('d', 'r', 'n', 'n') }, { state: 'running', url: 'https://npm.example/approve/1', steps: steps('d', 'd', 'r', 'n') }, { state: 'done', steps: steps('d', 'd', 'd', 'd') }]);
  await load(); await reread('P-1');
  const painted = [];
  await startNpm('P-1', { wait: async () => { painted.push(version()); }, open: () => {} });
  assert.ok(painted.length >= 2, 'the page read again at least twice');
  painted.forEach((v, i) => { if (i) assert.ok(v > painted[i - 1], `read ${i + 1} asked for a new paint (version ${painted[i - 1]} then ${v})`); });
});

test('the page paints again once it has read cards.npm, so a question already on screen turns into the card', async () => {
  off();
  const store = new Map();
  globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k), key: i => [...store.keys()][i] ?? null, get length() { return store.size; } };
  makeEnv({ 'GET notes': () => ({ entries: [] }) });
  S.engine = { version: '0.14.2' }; S.tickets = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ 'cards.npm': true }) });
  const before = version();
  try { await whatsNewBoot(); } finally { globalThis.fetch = realFetch; }
  assert.equal(npmCardOf(ask(SIX.ready.n).q, { on: true }).id, 'ready');
  assert.ok(version() > before, 'the settings changed what the page draws, so it asked for a new paint');
  off();
});
