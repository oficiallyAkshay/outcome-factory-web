// Voice notes in the answer box and the new-goal box.
// In the Mac app the wave tool records a note: the app writes it as m4a, writes its transcript with the speech engine of
// dictation, and sends both through window.ofVoice. On send the m4a goes to the ticket (and so to the tracker) and the transcript
// goes in the answer's text, which is what the agent reads. A note stored on a ticket plays back from the ticket view.
// Driven on the test DOM over a fake engine and a fake WebKit handler, through the real controllers.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { sizeGraph } from './helpers/boot.mjs';
import { makeEnv, engineRoutes, T, Qe } from './fe-env.mjs';
import { withTranscripts, noteOf, storedNotes, barsOf, clock, voiceName } from '../web/model/voice.js';

const INDEX = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/g, '').replace(/<link[^>]*>/g, '');
const dom = makeDom(INDEX);
dom.install();
const posted = [];
globalThis.webkit = { messageHandlers: { of: { postMessage: m => posted.push(JSON.parse(JSON.stringify(m))) } } };
// The page's one player, faked: what it plays, and its play and pause.
const players = [];
globalThis.Audio = class { constructor(src) { this.src = src; this.currentTime = 0; this.duration = NaN; this.paused = true; players.push(this); } play() { this.paused = false; return Promise.resolve(); } pause() { this.paused = true; } };
globalThis.URL.createObjectURL = () => 'blob:note'; globalThis.URL.revokeObjectURL = () => {};
const { S, onDraw, invalidate, blankForm } = await import('../web/core/store.js');
const { draw } = await import('../web/draw.js');
const { dispatcher } = await import('../web/core/dispatch.js');
const { applyRoute } = await import('../web/ctl/nav.js');
const { load } = await import('../web/ctl/load.js');
const { installVoice } = await import('../web/ctl/voice.js');
await import('../web/ctl/answer.js');
await import('../web/ctl/new.js');
await import('../web/ctl/keys.js');
dispatcher.install(dom.document);
installVoice();
sizeGraph(dom);
const realST = globalThis.setTimeout;
afterEach(() => { S.voice = null; S.play = null; return new Promise(r => realST(r, 30)); });

const TRANSCRIPT = 'Three retries is fine, but wait thirty seconds between them.';
const M4A = Buffer.from([0, 0, 0, 24, 102, 116, 121, 112, 77, 52, 65, 32]); // the start of an m4a file
const end = { state: 'end', text: TRANSCRIPT, audio: M4A.toString('base64'), type: 'audio/mp4', seconds: 14.2, levels: [0.2, 0.8, 0.5] };
const tickets = [T('P', null, 'running', { job: 'outcome', body: 'Done when\n- [ ] it works\n' }), T('P-1', 'P', 'waiting')];
const ASK = 'Which retry limit should the deploy step use?';
const doc = () => dom.document;
const $ = sel => doc().querySelector(sel);
async function open(hash, { app = true, details = { 'P-1': { id: 'P-1', entries: [Qe(1, { text: ASK })] } }, extra = {} } = {}) {
  await new Promise(r => realST(r, 30));
  if (app) globalThis.ofVoiceNotes = true; else delete globalThis.ofVoiceNotes;
  const env = makeEnv(engineRoutes({ tickets, details, questions: [{ ticket: 'P-1', round: 1, at: 1, text: ASK }], extra }));
  S.form = blankForm(); S.draft = {}; S.noteOpen = {};
  onDraw(draw);
  env.loc.hash = hash; applyRoute(); await load();
  invalidate(); env.frame();
  posted.splice(0);
  return env;
}
const click = (env, el) => { el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); env.frame(); };
const settle = env => new Promise(r => realST(r, 40)).then(() => env.frame());

// ---- The pure parts ----

test('a voice note is its m4a and its transcript; the answer\'s text carries the transcript after the typed words', () => {
  const n = noteOf(end, Date.UTC(2026, 11, 19, 15, 4, 5));
  assert.equal(n.name, 'voice-note-2026-12-19-15-04-05.m4a');
  assert.equal(n.type, 'audio/mp4');
  assert.deepEqual([...n.bytes], [...M4A]);
  assert.deepEqual(n.voice, { transcript: TRANSCRIPT, seconds: 14.2, levels: [0.2, 0.8, 0.5] });
  assert.equal(noteOf({ ...end, text: ' ' }), null, 'no words: no note');
  assert.equal(noteOf({ ...end, audio: '' }), null, 'no audio: no note');
  const items = [{ name: 'a.pdf' }, { name: 'voice-note-1.m4a', voice: { transcript: TRANSCRIPT } }];
  assert.equal(withTranscripts('Use 3 retries', items), `Use 3 retries\n\nVoice note (voice-note-1.m4a): ${TRANSCRIPT}`);
  assert.equal(withTranscripts('', items), `Voice note (voice-note-1.m4a): ${TRANSCRIPT}`, 'a note alone is the answer');
  assert.equal(withTranscripts(' typed ', []), 'typed');
  assert.deepEqual(barsOf([0.5, 2], 4), [0, 0, 0.5, 1]);
  assert.deepEqual([clock(14.9), clock(75)], ['0:14', '1:15']);
  assert.match(voiceName(0), /^voice-note-1970-01-01-00-00-00\.m4a$/);
});

test('a ticket\'s stored voice notes are its audio attachments, each with the transcript its answer carried', () => {
  const entries = [
    { kind: 'attachment', at: 5, body: { name: 'voice-note-1.m4a', type: 'audio/mp4', hash: 'h1' } },
    { kind: 'attachment', at: 6, body: { name: 'shot.png', type: 'image/png', hash: 'h2' } },
    { kind: 'answer', at: 7, body: { text: `Use 3\n\nVoice note (voice-note-1.m4a): ${TRANSCRIPT}` } },
  ];
  assert.deepEqual(storedNotes(entries), [{ name: 'voice-note-1.m4a', hash: 'h1', at: 5, transcript: TRANSCRIPT }]);
});

// ---- The answer box ----

test('a voice note records, writes its transcript, then uploads its m4a to the ticket with the transcript in the answer', async () => {
  const uploads = [];
  const env = await open('#/needs/P-1', { extra: { 'POST tickets/P-1/answer': {}, 'POST tickets/P-1/attachments': (body, path) => { uploads.push({ body, path, type: env.calls.at(-1).type }); return { status: 201, json: { hash: 'h1' } }; } } });
  const wave = $('[data-act="voice:P-1"]');
  assert.ok(wave, 'the answer box shows the wave tool');
  assert.equal(wave.getAttribute('aria-label'), 'Record a voice note');
  click(env, wave);
  assert.deepEqual(posted.splice(0), [{ type: 'voice', on: true, keep: true }]);
  assert.equal($('#p-ans').getAttribute('placeholder'), 'Recording a voice note');
  assert.ok($('.vrec [data-act="voicecancel:P-1"]'), 'Cancel shows while it records');
  assert.equal($('.qadd'), null, 'and no Send while it records');
  globalThis.ofVoice({ state: 'level', level: 0.7 }); env.frame();
  assert.equal($('.vrec .vwave i:last-child').style.height, `${4 + Math.round(0.7 * 18)}px`, 'the bars follow the voice');

  click(env, $('.vrec [data-act="voice:P-1"]')); // stop
  assert.deepEqual(posted.splice(0), [{ type: 'voice', on: false, keep: true }]);
  assert.match($('.athead .vn').textContent, /Writing the transcript…/);
  globalThis.ofVoice({ state: 'stopped' }); env.frame(); // the app's own word that it stopped changes nothing more
  assert.match($('.athead .vn').textContent, /Writing the transcript…/);
  globalThis.ofVoice(end); env.frame();
  const chip = $('.athead .vn');
  assert.match(chip.textContent, new RegExp(TRANSCRIPT));
  assert.match(chip.textContent, /0:14/);
  assert.equal($('#p-ans').getAttribute('placeholder'), 'Add text, or send the note as it is');
  players.length = 0;
  click(env, chip.querySelector('.vplay'));
  assert.equal(players[0]?.src, 'blob:note', 'the note plays back in the box before it is sent');
  players[0].onended(); env.frame();
  assert.equal(S.play, null, 'and stops at its end');

  $('#p-ans').dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true, cancelable: true }));
  await settle(env);
  assert.equal(uploads.length, 1, 'the note goes to the ticket');
  assert.match(uploads[0].path, /^tickets\/P-1\/attachments\?name=voice-note-\d{4}-\d\d-\d\d-\d\d-\d\d-\d\d\.m4a$/);
  assert.equal(uploads[0].type, 'audio/mp4', 'as m4a audio');
  assert.deepEqual([...new Uint8Array(uploads[0].body)], [...M4A], 'its own bytes');
  const answer = env.sent('POST', /tickets\/P-1\/answer$/);
  assert.equal(answer.length, 1);
  assert.match(answer[0].body.text, new RegExp(`^Voice note \\(voice-note-[\\d-]+\\.m4a\\): ${TRANSCRIPT}$`), 'the agent\'s input holds the transcript');
  const order = env.calls.filter(c => c.method === 'POST').map(c => c.path.split('?')[0]);
  assert.deepEqual(order, ['tickets/P-1/attachments', 'tickets/P-1/answer'], 'the audio reaches the ticket before the answer wakes the agent');
});

test('Cancel drops the note, and a note with no speech says so and keeps nothing', async () => {
  const env = await open('#/needs/P-1');
  click(env, $('[data-act="voice:P-1"]')); posted.splice(0);
  click(env, $('[data-act="voicecancel:P-1"]'));
  assert.deepEqual(posted.splice(0), [{ type: 'voice', on: false, keep: false }]);
  assert.equal($('.vn'), null);
  assert.equal(S.voice, null);
  click(env, $('[data-act="voice:P-1"]'));
  globalThis.ofVoice({ state: 'error', error: 'nospeech' }); env.frame();
  assert.equal($('.vn'), null);
  assert.match($('.atmsg').textContent, /No speech heard/);
});

test('a send while the note records waits and says why', async () => {
  const env = await open('#/needs/P-1', { extra: { 'POST tickets/P-1/answer': {} } });
  click(env, $('[data-act="voice:P-1"]'));
  const { submitAnswer } = await import('../web/ctl/answer.js');
  await submitAnswer('P-1', 'Use 3');
  assert.equal(env.sent('POST', /answer$/).length, 0);
  assert.match(S.sent.msg, /voice note is not ready yet/);
});

// ---- The new-goal box ----

test('a voice note in the new-goal box puts its transcript into the prompt it copies', async () => {
  const env = await open('#/new');
  const copied = [];
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: t => copied.push(t) } } });
  click(env, $('[data-act="voice:goal"]'));
  assert.deepEqual(posted.splice(0), [{ type: 'voice', on: true, keep: true }]);
  globalThis.ofVoice({ ...end, text: 'Invoices reach customers in their own currency' }); env.frame();
  assert.match($('.pbox .vn').textContent, /Invoices reach customers in their own currency/);
  click(env, $('[data-act="copyprompt:direct"]'));
  assert.match(copied.at(-1), /My goal: Voice note \(voice-note-[\d-]+\.m4a\): Invoices reach customers in their own currency/);
});

test('in a browser, or an app too old for voice notes, no box shows the wave tool', async () => {
  await open('#/needs/P-1', { app: false });
  assert.equal($('[data-act="voice:P-1"]'), null);
  await open('#/new', { app: false });
  assert.equal($('[data-act="voice:goal"]'), null);
});

// ---- Playback from the ticket ----

test('the ticket plays back its stored voice note from the engine, with its transcript', async () => {
  const entries = [Qe(1, { text: ASK }), { kind: 'attachment', at: 5, body: { name: 'voice-note-1.m4a', type: 'audio/mp4', size: 12, hash: 'abc123' } },
    { kind: 'answer', round: 1, at: 6, body: { choice: null, text: `Voice note (voice-note-1.m4a): ${TRANSCRIPT}` } }];
  const env = await open('#/ticket/P-1', { details: { 'P-1': { id: 'P-1', entries } } });
  const sec = $('.tv-voice');
  assert.ok(sec, 'the ticket shows its voice notes');
  assert.match(sec.textContent, /Voice notes\s*1/);
  assert.match(sec.textContent, new RegExp(TRANSCRIPT));
  players.length = 0;
  click(env, sec.querySelector('[data-act="voiceplay:blob:abc123"]'));
  assert.equal(players.length, 1);
  assert.equal(players[0].src, '/api/blobs/abc123', 'it plays the engine\'s stored copy');
  assert.equal(players[0].paused, false);
  players[0].duration = 14; players[0].currentTime = 3; players[0].ontimeupdate(); env.frame();
  assert.match($('.tv-voice .vtime').textContent, /0:03 \/ 0:14/);
  assert.equal($('.tv-voice .vplay').getAttribute('aria-label'), 'Pause the voice note');
  click(env, $('.tv-voice .vplay'));
  assert.equal(players[0].paused, true, 'a second click pauses it');
  assert.match($('.tv-voice .vwave').innerHTML, /class="p"/, 'the played share shows in the accent');
});

// ---- The app's side (read as source; mac/test.sh runs VoiceNote's checks) ----

test('the Mac app records the note as m4a beside the on-device transcript, and says it can', () => {
  const swift = readFileSync(new URL('../mac/dictate.swift', import.meta.url), 'utf8');
  assert.match(swift, /AVFormatIDKey: kAudioFormatMPEG4AAC/);
  assert.match(swift, /of-voice-.*\.m4a/);
  assert.match(swift, /VoiceNote\.ending\(heard: heard, audio: r\?\.finish\(\)/);
  const main = readFileSync(new URL('../mac/main.swift', import.meta.url), 'utf8');
  assert.match(main, /window\.ofVoiceNotes = true/);
  assert.match(main, /window\.ofVoice && window\.ofVoice\(/);
  assert.match(main, /Dictation\(record: true\)/);
});
