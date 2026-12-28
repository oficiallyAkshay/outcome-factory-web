// The hidden window sleeps (ctl/sleep.js): told by the app that its window is hidden, the page reads and draws nothing, and on its
// return reads once and draws once with the page as it was. Busy work keeps it awake. The app side is read as source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { S, onDraw, invalidate, asleep } from '../web/core/store.js';
import { load, loadRunning as reading_ } from '../web/ctl/load.js';
import { freshen } from '../web/ctl/fresh.js';
import { setHidden, busy } from '../web/ctl/sleep.js';
import { uploadAll, uploading } from '../web/ctl/attach.js';
import { makeEnv, engineRoutes, T, later } from './fe-env.mjs';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const tickets = [T('P', null, 'running'), T('P-1', 'P', 'ready')];
const details = { P: { id: 'P', entries: [] }, 'P-1': { id: 'P-1', entries: [] } };
const fakeTimers = () => { const q = []; return { q, setTimeout: (f, ms) => { q.push({ f, ms }); return q.length; }, clearTimeout: () => { q.length = 0; } }; };

test('asleep, the page reads nothing and draws nothing; on return it reads once and draws, with the page as it was', async () => {
  const env = makeEnv(engineRoutes({ tickets, details }));
  const draws = []; onDraw(w => draws.push(w));
  env.setRoute({ view: 'outcomes', id: 'P', tab: 'tickets', ticket: 'P-1' }, '#/outcomes/P/tickets/P-1');
  await load(); env.frame();
  S.draft['P-1'] = 'a typed answer'; S.noteOpen['P-1'] = true; const route = { ...S.r };
  setHidden(true);
  assert.equal(asleep(), true);
  env.calls.length = 0; draws.length = 0;
  await load(); await freshen(['P-1'], { force: true }); invalidate(); invalidate('bar');
  env.frame(); await new Promise(r => setTimeout(r, 120)); // past the 100 ms fallback of a draw
  assert.equal(env.calls.length, 0, 'no read while asleep');
  assert.deepEqual(draws, [], 'no draw while asleep');
  await setHidden(false); env.frame();
  assert.equal(asleep(), false);
  assert.equal(env.sent('GET', /^tickets\?/).length, 1, 'one full read on return');
  assert.ok(draws.includes('all'), 'drawn on return');
  assert.deepEqual(S.r, route, 'the same page');
  assert.equal(S.draft['P-1'], 'a typed answer', 'the typed draft stays');
  assert.equal(S.noteOpen['P-1'], true, 'the open box stays open');
});

test('a recording, an upload or a message being sent keeps the window awake until it ends', async () => {
  for (const [what, on, off] of [
    ['a voice note', () => { S.voice = { key: 'P-1', state: 'rec' }; }, () => { S.voice = null; }],
    ['dictation', () => { S.dict = { state: 'on' }; }, () => { S.dict = null; }],
    ['an answer being sent', () => { S.sending = { t: {}, d: {} }; }, () => { S.sending = null; }],
    ['a note being sent', () => { S.note = { state: 'busy' }; }, () => { S.note = null; }],
  ]) {
    makeEnv({}); const timers = fakeTimers();
    on(); assert.equal(busy(), true, what);
    setHidden(true, { timers });
    assert.equal(asleep(), false, `${what} keeps it awake`);
    off(); timers.q.shift().f();
    assert.equal(asleep(), true, `asleep once ${what} ended`);
    setHidden(false, { read: async () => {} });
  }
  const env = makeEnv({}); const held = later();
  env.routes['POST tickets/P-1/attachments'] = () => held.p;
  S.attach = { 'P-1': [{ name: 'a.png', file: new Uint8Array([1]), type: 'image/png' }] };
  const up = uploadAll('P-1', 'P-1');
  assert.equal(uploading(), true);
  setHidden(true, { timers: fakeTimers() });
  assert.equal(asleep(), false, 'an upload keeps it awake');
  held.resolve({}); await up;
  assert.equal(uploading(), false);
  setHidden(false, { read: async () => {} });
});

test('the app: off at first, hidden only when no part of the window shows, and its menu bar and notices read on their own', () => {
  const main = read('mac/main.swift'), settings = read('mac/settings.swift');
  assert.match(settings, /"window\.sleeps": false/, 'ships off');
  // macOS keeps .visible in the occlusion state while any part of the window shows: a partly covered window never sleeps.
  assert.match(main, /let hidden = Settings\.windowSleeps && !window\.occlusionState\.contains\(\.visible\)/);
  assert.match(main, /func windowDidChangeOcclusionState\(_ n: Notification\) \{ sendHidden\(\) \}/);
  assert.match(main, /Timer\.scheduledTimer\(withTimeInterval: 5, repeats: true\) \{ \[weak self\] _ in self\?\.monitor\.read\(\) \}/, 'the menu bar and notices keep their own 5-second read');
  assert.doesNotMatch(read('mac/monitor.swift'), /sleeps|occlusion/, 'nothing in the menu bar read waits on the window');
});

test('each hide and show sends one reading: ok when nothing was read while hidden and the page, place and draft are the same', async () => {
  const env = makeEnv(engineRoutes({ tickets, details }));
  const sent = []; env.routes['POST trials/sleep/readings'] = b => { sent.push(b); return {}; };
  env.setRoute({ view: 'outcomes', id: 'P', tab: 'tickets', ticket: 'P-1' }, '#/outcomes/P/tickets/P-1');
  await load(); env.frame();
  S.draft['P-1'] = 'a typed answer';
  setHidden(true);
  await load(); // asleep: reads nothing
  await setHidden(false); await new Promise(r => setTimeout(r, 20));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].ok, true); assert.equal(sent[0].reads, 0);
  setHidden(true); S.draft['P-1'] = 'changed while hidden';
  await setHidden(false); await new Promise(r => setTimeout(r, 20));
  assert.equal(sent.length, 2); assert.equal(sent[1].ok, false); assert.equal(sent[1].same, false);
});

test('a read still running when the window hides keeps it awake until the read ends, so the page it finishes never differs on return', async () => {
  const env = makeEnv(engineRoutes({ tickets, details }));
  env.setRoute({ view: 'outcomes', id: 'P', tab: 'tickets', ticket: 'P-1' }, '#/outcomes/P/tickets/P-1');
  const first = load(); // a read is on its way when the hide arrives
  assert.equal(reading_(), true);
  const timers = fakeTimers();
  setHidden(true, { timers });
  assert.equal(asleep(), false, 'a running read keeps it awake');
  assert.equal(timers.q.length, 1, 'it looks again later');
  await first; env.frame();
  assert.equal(reading_(), false);
  timers.q.shift().f();
  assert.equal(asleep(), true, 'asleep once the read ended');
  await setHidden(false);
});
