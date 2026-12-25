// Voice settings. Whisper is off on a fresh
// install and the mic uses Apple's speech; turning it on opens the setup (both models with their size and speed, Small picked),
// Download asks the app for the picked model and shows its progress with Cancel; once checked, Whisper is on, and turning it off
// tells the app to go back to Apple's speech. Driven on the test DOM through the real controllers and a fake WebKit handler.
// The app's side (the engine the mic uses, the helper's lines) is checked in mac/tests/main.swift.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { makeEnv, engineRoutes } from './fe-env.mjs';
import { whisperStep, progressOf } from '../web/model/whisper.js';

const INDEX = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/g, '').replace(/<link[^>]*>/g, '');
const dom = makeDom(INDEX);
dom.install();
globalThis.addEventListener = dom.window.addEventListener.bind(dom.window);
const posted = [];
globalThis.webkit = { messageHandlers: { of: { postMessage: m => posted.push(JSON.parse(JSON.stringify(m))) } } };
const { S, onDraw, invalidate } = await import('../web/core/store.js');
const { draw } = await import('../web/draw.js');
const { dispatcher } = await import('../web/core/dispatch.js');
const { applyRoute } = await import('../web/ctl/nav.js');
const { load } = await import('../web/ctl/load.js');
const { installWindow } = await import('../web/ctl/native.js');
dispatcher.install(dom.document);
installWindow();
const realST = globalThis.setTimeout;
afterEach(() => new Promise(r => realST(r, 30)));

// What the app sends on a fresh install (mac/core.swift WhisperSetup().json).
const MODELS = [{ key: 'small', name: 'Small', mb: 220 }, { key: 'turbo', name: 'Large turbo', mb: 650 }];
const fresh = () => ({ on: false, model: null, preset: 'small', models: MODELS, job: null });
const $ = sel => dom.document.querySelector(sel);
const $$ = sel => [...dom.document.querySelectorAll(sel)];
const text = sel => $(sel)?.textContent.replace(/\s+/g, ' ').trim() ?? '';
async function open(whisper = fresh()) {
  const env = makeEnv(engineRoutes({ tickets: [] }));
  onDraw(draw);
  S.whisperSetup = null;
  globalThis.ofApp({ startEngine: true, notes: [], perms: [], port: 7420, whisper });
  S.setup = 'voice';
  env.loc.hash = '#/setup'; applyRoute(); await load();
  invalidate(); env.frame();
  posted.splice(0);
  return env;
}
const click = (env, el) => { assert.ok(el, 'the control is drawn'); el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); env.frame(); };
const sent = () => posted.splice(0).filter(m => m.type !== 'bar' && m.type !== 'app:get');
const whisperSwitch = () => $('.st-voice [role="switch"]');

test('a fresh install: Whisper is off, no model is on the Mac, and the mic uses Apple\'s speech', async () => {
  const env = await open();
  assert.ok($$('.st-nav').some(a => a.textContent === 'Voice'), 'Settings > This Mac lists Voice');
  assert.equal(whisperSwitch().getAttribute('aria-checked'), 'false', 'the switch is off');
  assert.match(text('.st-voice'), /None downloaded/);
  assert.match(text('.st-voice'), /Off until a model is on this Mac/);
  assert.equal(S.app.whisper.on, false, 'the app says off, so dictation keeps Apple\'s speech (DictationPlan.engine in mac/core.swift)');
  assert.deepEqual(sent(), [], 'drawing the page sends nothing');
  env.frame();
});

test('turning it on opens the setup: both models with size and speed, Small picked; Download gets the picked model with progress and Cancel', async () => {
  const env = await open();
  click(env, whisperSwitch());
  assert.deepEqual(sent(), [], 'with no model the switch opens the setup and turns nothing on');
  assert.equal(text('.st-vsteps [aria-current]'), 'Pick a model');
  const cards = $$('.st-mdl');
  assert.deepEqual(cards.map(c => c.querySelector('b').textContent), ['Small', 'Large turbo'], 'both models');
  assert.match(cards[0].textContent, /About 220 MB[\s\S]*Speed[\s\S]*Fast/);
  assert.match(cards[1].textContent, /About 650 MB[\s\S]*Speed[\s\S]*Slower/);
  assert.deepEqual(cards.map(c => c.getAttribute('aria-checked')), ['true', 'false'], 'Small is picked first');
  click(env, $('[data-act="whisper:get"]'));
  assert.deepEqual(sent(), [{ type: 'app:op', op: 'whisperGet:small' }], 'Download asks the app for Small');
  assert.equal(text('.st-vsteps [aria-current]'), 'Download');
  globalThis.ofWhisper({ ...fresh(), job: { state: 'downloading', model: 'small', got: 99_000_000, total: 217_000_000 } }); env.frame();
  assert.match(text('.st-prog'), /99 of 217 MB\s*45%/, 'the progress, from the app');
  assert.equal($('.st-bar').getAttribute('aria-valuenow'), '45');
  click(env, $('[data-act="whisper:cancel"]'));
  assert.deepEqual(sent(), [{ type: 'app:op', op: 'whisperCancel' }], 'Cancel stops the download');
  assert.equal(text('.st-vsteps [aria-current]'), 'Pick a model', 'and goes back to the pick');
  // The other model, picked and downloaded.
  click(env, $('[data-act="whisper:pick:turbo"]'));
  assert.deepEqual($$('.st-mdl').map(c => c.getAttribute('aria-checked')), ['false', 'true']);
  click(env, $('[data-act="whisper:get"]'));
  assert.deepEqual(sent(), [{ type: 'app:op', op: 'whisperGet:turbo' }]);
});

test('after setup the mic uses Whisper; turned off, Apple\'s speech again; on again with no new download', async () => {
  const env = await open();
  click(env, whisperSwitch());
  click(env, $('[data-act="whisper:get"]'));
  sent();
  globalThis.ofWhisper({ ...fresh(), job: { state: 'checking', model: 'small' } }); env.frame();
  assert.match(text('.st-prog'), /Checking the model/);
  globalThis.ofWhisper({ ...fresh(), on: true, model: 'small', folder: undefined }); env.frame(); // checked: the app turns it on
  assert.equal(text('.st-vsteps [aria-current]'), 'Ready');
  assert.match(text('.st-voice'), /Whisper is ready\s*Small · 220 MB on this Mac/);
  assert.equal(whisperSwitch().getAttribute('aria-checked'), 'true', 'the mic uses Whisper');
  click(env, $('[data-act="whisper:close"]'));
  assert.match(text('.st-voice'), /uses Whisper/);
  click(env, whisperSwitch());
  assert.deepEqual(sent(), [{ type: 'app:set', key: 'whisper', value: false }], 'off: the app goes back to Apple\'s speech');
  assert.equal(whisperSwitch().getAttribute('aria-checked'), 'false');
  assert.match(text('.st-voice'), /Off: dictation uses Apple's speech/);
  click(env, whisperSwitch());
  assert.deepEqual(sent(), [{ type: 'app:set', key: 'whisper', value: true }], 'on again: the model is there, so no setup');
});

test('a failed download says why, keeps Apple\'s speech, and offers Try again', async () => {
  const env = await open({ ...fresh(), job: { state: 'failed', model: 'small', error: 'The network is down.' } });
  assert.match(text('.st-voice [role="alert"]'), /The download failed: The network is down\. Dictation still uses Apple's speech\./);
  click(env, $('[data-act="whisper:retry:small"]'));
  assert.deepEqual(sent(), [{ type: 'app:op', op: 'whisperGet:small' }]);
});

test('an app built without Whisper, and a browser, show no Voice page', async () => {
  const env = await open(null);
  assert.ok(!$$('.st-nav').some(a => a.textContent === 'Voice'));
  env.frame();
});

test('the step and the progress are decided apart from the drawing', () => {
  assert.equal(whisperStep(null, null), null);
  assert.equal(whisperStep(fresh(), null), 'rest');
  assert.equal(whisperStep(fresh(), { pick: 'small' }), 'pick');
  assert.equal(whisperStep({ ...fresh(), job: { state: 'downloading' } }, null), 'download', 'a running download shows even after the setup was closed');
  assert.equal(whisperStep({ ...fresh(), model: 'small' }, { pick: 'small', getting: 'small' }), 'done');
  assert.deepEqual(progressOf({ got: 300, total: 200 }), { mb: '0 of 0 MB', pct: 100 }, 'never past the whole');
  assert.deepEqual(progressOf({ model: 'small', got: 110e6 }, MODELS), { mb: '110 of 220 MB', pct: 50 }, 'the size from the model when the app sent none');
});
