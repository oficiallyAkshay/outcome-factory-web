// The mic of the answer box and the new-goal box. In the Mac app a click starts
// dictation, the app sends what it heard through window.ofDictate, and the words go into the field at the cursor; a second click
// stops it. A denied microphone or speech recognition says so under the box, and typing still works. Driven on the test DOM over a
// fake engine and a fake WebKit handler, through the real controllers. The app's side is mac/dictate.swift (on device only).
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { sizeGraph } from './helpers/boot.mjs';
import { makeEnv, engineRoutes, T, Qe } from './fe-env.mjs';
import { spliced } from '../web/model/dictate.js';

const INDEX = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/g, '').replace(/<link[^>]*>/g, '');
const dom = makeDom(INDEX);
dom.install();
const posted = [];
globalThis.webkit = { messageHandlers: { of: { postMessage: m => posted.push(JSON.parse(JSON.stringify(m))) } } };
const { S, onDraw, invalidate, blankForm } = await import('../web/core/store.js');
const { draw } = await import('../web/draw.js');
const { dispatcher } = await import('../web/core/dispatch.js');
const { applyRoute } = await import('../web/ctl/nav.js');
const { load } = await import('../web/ctl/load.js');
const { askInPane } = await import('../web/ctl/graph.js');
const { installDictate } = await import('../web/ctl/dictate.js');
await import('../web/ctl/answer.js');
await import('../web/ctl/new.js');
await import('../web/ctl/keys.js');
dispatcher.install(dom.document);
installDictate();
sizeGraph(dom);
const realST = globalThis.setTimeout;
afterEach(() => { S.dict = null; return new Promise(r => realST(r, 30)); });

const tickets = [T('P', null, 'running', { job: 'outcome', body: 'Done when\n- [ ] it works\n' }), T('P-1', 'P', 'waiting')];
const details = { 'P-1': { id: 'P-1', entries: [Qe(1, { text: 'Which retry limit should the deploy step use?' })] } };
const questions = [{ ticket: 'P-1', round: 1, at: 1, text: 'Which retry limit should the deploy step use?' }];
const doc = () => dom.document;
const $ = sel => doc().querySelector(sel);
const BOXES = {
  'the answer box on the question page': { hash: '#/needs/P-1', fid: 'p-ans' },
  'the answer box on the graph': { hash: '#/graph/~/P', fid: 'g-ans' },
  'the answer box in the graph pane': { hash: '#/graph', fid: 'p-ans', open: () => askInPane('P', 'P-1') },
  'the new-goal box': { hash: '#/new', fid: 'goal-text', goal: true },
};
async function open(box, { app = true } = {}) {
  await new Promise(r => realST(r, 30)); // the last page's reads are done
  doc().activeElement?.blur?.();
  if (app) globalThis.ofDictates = true; else delete globalThis.ofDictates;
  const env = makeEnv(engineRoutes({ tickets, details, questions, extra: { 'POST tickets/P-1/answer': {} } }));
  S.form = blankForm(); S.draft = {}; S.noteOpen = {};
  onDraw(draw);
  env.loc.hash = box.hash; applyRoute(); await load();
  box.open?.(); invalidate(); env.frame();
  posted.splice(0);
  return env;
}
const field = box => doc().getElementById(box.fid);
const mic = box => $(`[data-act="dictate:${box.fid}"]`);
const click = (env, el) => { el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); env.frame(); };
const settle = env => new Promise(r => realST(r, 40)).then(() => env.frame());
const type = (el, value) => { el.value = value; el.setSelectionRange?.(value.length, value.length); el.dispatchEvent(new dom.window.Event('input', { bubbles: true })); };
const said = box => (box.goal ? S.form.title : S.draft['P-1']);

test('the words go in at the cursor, with one space where they would touch the text around them', () => {
  assert.deepEqual(spliced({ value: 'Use 3 retries', start: 13, end: 13 }, 'with a 30 second wait'), { value: 'Use 3 retries with a 30 second wait', caret: 35 });
  assert.deepEqual(spliced({ value: 'Use  retries', start: 4, end: 4 }, '3'), { value: 'Use 3 retries', caret: 5 });
  assert.equal(spliced({ value: 'Use 3 retries.', start: 13, end: 13 }, 'now').value, 'Use 3 retries now.', 'no space before punctuation');
  assert.equal(spliced({ value: 'keep THIS here', start: 5, end: 9 }, 'that').value, 'keep that here', 'the selection is replaced');
  assert.equal(spliced({ value: '', start: 0, end: 0 }, '  hello  ').value, 'hello');
});

for (const [where, box] of Object.entries(BOXES)) {
  test(`${where}: the mic puts spoken words into the field at the cursor`, async () => {
    const env = await open(box);
    assert.ok(mic(box), `${where} draws the mic`);
    assert.equal(mic(box).getAttribute('aria-label'), 'Dictate');
    if (!field(box).hidden) type(field(box), 'Use 3 retries');
    click(env, mic(box)); await settle(env);
    assert.deepEqual(posted.filter(m => m.type === 'dictate'), [{ type: 'dictate', on: true }], 'the app is asked to listen');
    assert.equal(mic(box).getAttribute('aria-pressed'), 'true');
    assert.match(mic(box).closest('.qft, .pft').textContent, /Listening/);
    assert.equal(field(box).getAttribute('placeholder'), 'Listening…');
    const before = field(box).value;

    globalThis.ofDictate({ state: 'listening' });
    globalThis.ofDictate({ state: 'text', text: 'with a 30' });
    globalThis.ofDictate({ state: 'text', text: 'with a 30 second wait' });
    const want = before ? `${before} with a 30 second wait` : 'with a 30 second wait';
    assert.equal(field(box).value, want, 'the newest words replace the words before them');
    assert.equal(said(box), want, 'the words are kept as the draft');

    click(env, mic(box));
    assert.deepEqual(posted.filter(m => m.type === 'dictate').at(-1), { type: 'dictate', on: false }, 'a second click stops it');
    globalThis.ofDictate({ state: 'end' }); env.frame();
    assert.equal(mic(box).getAttribute('aria-pressed'), 'false');
    assert.doesNotMatch(mic(box).closest('.qft, .pft').textContent, /Listening/);
    assert.equal(field(box).value, want, 'the words stay');
  });

  test(`${where}: a denied microphone says so under the box, and typing still works`, async () => {
    const env = await open(box);
    click(env, mic(box)); await settle(env);
    globalThis.ofDictate({ state: 'denied', error: 'mic' }); env.frame();
    const note = $('.micnote');
    assert.ok(note, 'the box says why');
    assert.match(note.textContent, /Outcome Factory cannot use the microphone\./);
    assert.ok(mic(box).classList.contains('off'), 'the mic is crossed out');
    click(env, note.querySelector('[data-act="dictfix:mic"]'));
    assert.deepEqual(posted.at(-1), { type: 'app:op', op: 'micSettings' }, 'Open System Settings opens the microphone privacy pane');
    assert.equal(field(box).disabled, false);
    type(field(box), 'Three retries');
    assert.equal(said(box), 'Three retries', 'typed words are kept');
    globalThis.ofDictate({ state: 'text', text: 'stray' });
    assert.equal(field(box).value, 'Three retries', 'nothing is typed in for it after a refusal');
  });
}

test('a denied speech recognition says so and opens its own privacy pane; no speech heard keeps the text and offers Try again', async () => {
  const box = BOXES['the answer box on the question page'];
  const env = await open(box);
  click(env, mic(box)); await settle(env);
  globalThis.ofDictate({ state: 'denied', error: 'speech' }); env.frame();
  assert.match($('.micnote').textContent, /cannot use speech recognition/);
  click(env, $('[data-act="dictfix:speech"]'));
  assert.deepEqual(posted.at(-1), { type: 'app:op', op: 'speechSettings' });
  type(field(box), 'Use 3 retries');
  click(env, mic(box)); await settle(env);
  globalThis.ofDictate({ state: 'error', error: 'nospeech' }); env.frame();
  assert.match($('.micnote').textContent, /No speech heard\. Your text is kept\.Try again/);
  assert.equal(field(box).value, 'Use 3 retries');
});

test('typing while it listens stops the dictation and keeps the typing', async () => {
  const box = BOXES['the new-goal box'];
  const env = await open(box);
  click(env, mic(box)); await settle(env);
  globalThis.ofDictate({ state: 'text', text: 'Invoices go out' });
  type(field(box), 'Invoices go out on time');
  assert.deepEqual(posted.filter(m => m.type === 'dictate').at(-1), { type: 'dictate', on: false });
  globalThis.ofDictate({ state: 'text', text: 'Invoices go out late' });
  assert.equal(field(box).value, 'Invoices go out on time');
  assert.equal(S.form.title, 'Invoices go out on time');
});

test('the dictated goal goes into the prompt the new-goal box copies', async () => {
  const box = BOXES['the new-goal box'];
  const env = await open(box);
  const copied = [];
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: t => copied.push(t) } } });
  click(env, mic(box)); await settle(env);
  globalThis.ofDictate({ state: 'text', text: 'Invoices reach customers in their own currency' });
  globalThis.ofDictate({ state: 'end' }); env.frame();
  click(env, $('[data-act="copyprompt:direct"]'));
  assert.match(copied.at(-1), /My goal: Invoices reach customers in their own currency/);
});

test('a dictated answer is what Send answer sends', async () => {
  const box = BOXES['the answer box on the question page'];
  const env = await open(box);
  click(env, mic(box)); await settle(env);
  globalThis.ofDictate({ state: 'text', text: 'Three retries with a 30 second wait' });
  globalThis.ofDictate({ state: 'end' }); env.frame();
  field(box).dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true, cancelable: true }));
  await settle(env);
  const sent = env.sent('POST', /tickets\/P-1\/answer$/);
  assert.equal(sent.length, 1);
  assert.match(sent[0].body.text, /Three retries with a 30 second wait/);
});

test('in a browser, or an app too old to dictate, no box shows a mic', async () => {
  for (const box of Object.values(BOXES)) {
    await open(box, { app: false });
    assert.equal(mic(box), null, box.fid);
    assert.ok(field(box) || box.fid !== 'goal-text', 'the goal box still takes typing');
  }
});

// The app's side can only be read as source from node (mac/test.sh runs its pure parts).
test('the Mac app recognizes speech on device only: SpeechAnalyzer on macOS 26, else SFSpeechRecognizer with requiresOnDeviceRecognition', () => {
  const swift = readFileSync(new URL('../mac/dictate.swift', import.meta.url), 'utf8');
  assert.match(swift, /req\.requiresOnDeviceRecognition = true/);
  assert.doesNotMatch(swift, /requiresOnDeviceRecognition = false/);
  assert.match(swift, /if #available\(macOS 26, \*\) \{ analyzerReady = await self\.startAnalyzer\(id\) \}/);
  assert.match(swift, /SpeechAnalyzer\(modules: \[transcriber\]\)/);
  assert.match(swift, /AssetInventory\.status\(forModules: \[transcriber\]\) == \.installed/, 'SpeechAnalyzer runs only with its model already on the Mac');
  assert.doesNotMatch(swift, /assetInstallationRequest|URLSession|https?:\/\//, 'nothing is downloaded or sent');
  const build = readFileSync(new URL('../mac/build.sh', import.meta.url), 'utf8');
  assert.match(build, /dictate\.swift/);
  assert.match(build, /NSMicrophoneUsageDescription/);
  assert.match(build, /NSSpeechRecognitionUsageDescription/);
  assert.match(build, /--entitlements build\/app\.entitlements/);
  assert.match(readFileSync(new URL('../mac/release.sh', import.meta.url), 'utf8'), /--entitlements build\/app\.entitlements/);
  assert.match(readFileSync(new URL('../mac/app-entitlements.txt', import.meta.url), 'utf8'), /com\.apple\.security\.device\.audio-input<\/key><true\/>/);
  assert.match(readFileSync(new URL('../mac/main.swift', import.meta.url), 'utf8'), /window\.ofDictates = true/);
});
