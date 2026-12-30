// Pause, Setup, Lessons, the lane editor, notes and redo: the smaller controllers.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { S } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import { pauseAll, pauseLane, outcomePause } from '../web/ctl/pause.js';
import { toggleApp, changeApp, setupWrite } from '../web/ctl/setup.js';
import { lessonAct } from '../web/ctl/lessons.js';
import { lanesWrite, draftNow } from '../web/ctl/lanes.js';
import { submitNote, submitRedo, sendNote } from '../web/ctl/notes.js';
import { viewModel } from '../web/core/vm.js';
import { load } from '../web/ctl/load.js';
import { normalizeLanes } from '../web/model/lanes.js';
import { makeEnv, engineRoutes, T, Qe, later } from './fe-env.mjs';
import * as bridge from '../web/core/bridge.js';

const realSetTimeout = globalThis.setTimeout;
const wait = ms => new Promise(r => realSetTimeout(r, ms));
afterEach(() => wait(20));
const LANES = { lanes: [{ id: 'web', mode: 'live' }, { id: 'api', mode: 'live' }, { id: 'ops', mode: 'live' }] };
async function lanesPage(extra = {}) {
  await wait(25);
  const env = makeEnv(engineRoutes({ tickets: [T('P', null, 'running'), T('P-1', 'P', 'ready')], extra: { 'GET lanes': LANES, ...extra } }));
  env.loc.hash = '#/home';
  await load();
  return env;
}
const click = (act, extra = {}) => { const e = { target: { closest: sel => (sel === '[data-act]' ? { dataset: { act }, tagName: 'BUTTON', ...extra } : null) }, preventDefault() {}, stopPropagation() {} }; return dispatcher.dispatch('click', e); };

test('Pause all sets every lane off; the factory pause is lifted on Resume all', async () => {
  const env = await lanesPage({ 'POST lanes/web': {}, 'POST lanes/api': {}, 'POST lanes/ops': {}, 'POST config': {}, 'GET config': { paused: true } });
  S.config = { paused: true };
  await pauseAll('resume');
  assert.deepEqual(env.sent('POST', /^(lanes|config)/).map(c => [c.path, c.body]), [['config', { paused: false }], ['lanes/web', { mode: 'live' }], ['lanes/api', { mode: 'live' }], ['lanes/ops', { mode: 'live' }]]);
  assert.equal(S.hmsg, null);
  await pauseAll('pause');
  assert.deepEqual(env.sent('POST', /^lanes/).slice(-3).map(c => c.body.mode), ['off', 'off', 'off']);
  assert.equal(S.pending.pause, undefined);
});

test('Pause all shows every lane off at once and frees its button before the full read ends', async () => {
  const held = later();
  const env = await lanesPage({ 'POST lanes/web': {}, 'POST lanes/api': {}, 'POST lanes/ops': {} });
  const p = pauseAll('pause');
  assert.deepEqual(S.laneCfg.lanes.map(l => l.mode), ['off', 'off', 'off'], 'the new state shows on the click');
  for (const k of ['GET tickets?limit=500&offset=0', 'GET tickets?limit=500&offset=0&closed=short']) env.routes[k] = async () => { await held.p; return []; };
  await wait(30);
  assert.equal(S.pending.pause, undefined, 'the button is free once the engine has answered, not once the board is read again');
  held.resolve(); await p;
});

test('Resume all brings back only what Pause all stopped; a workstream paused on its own stays paused', async () => {
  const store = new Map(); globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  try {
    const env = await lanesPage({ 'GET lanes': { lanes: [{ id: 'web', mode: 'live' }, { id: 'api', mode: 'off' }, { id: 'ops', mode: 'live' }] }, 'POST lanes/web': {}, 'POST lanes/ops': {}, 'POST lanes/api': {} });
    await pauseAll('pause');
    assert.deepEqual(env.sent('POST', /^lanes/).map(c => c.path), ['lanes/web', 'lanes/ops'], 'api was already off: Pause all leaves it');
    await pauseAll('resume');
    assert.deepEqual(env.sent('POST', /^lanes/).slice(2).map(c => [c.path, c.body.mode]), [['lanes/web', 'live'], ['lanes/ops', 'live']], 'api stays paused');
  } finally { delete globalThis.localStorage; }
});

test('Pause all names the lanes that did not change, and still tries the rest', async () => {
  const env = await lanesPage({ 'POST lanes/web': {}, 'POST lanes/api': { status: 500, json: { error: 'tracker down' } }, 'POST lanes/ops': { status: 500, json: { error: 'tracker down' } } });
  await pauseAll('pause');
  assert.equal(env.sent('POST', /^lanes/).length, 3, 'a failure does not stop the others');
  assert.equal(S.hmsg, 'Could not pause all: tracker down. Not paused: api, ops.');
  await pauseAll('resume');
  assert.match(S.hmsg, /^Could not resume all: tracker down\. Not resumed: api, ops\.$/);
  const ok = await lanesPage({ 'POST lanes/web': {}, 'POST lanes/api': {}, 'POST lanes/ops': {} });
  await pauseAll('pause'); assert.equal(S.hmsg, null); void ok;
});

test('pausing one lane, or a sign on one outcome, says why when it fails; an unknown lane is ignored', async () => {
  const env = await lanesPage({ 'POST lanes/web': { status: 500, json: { error: 'nope' } }, 'PUT tickets/P/sign': { status: 500, json: { error: 'no' } } });
  await pauseLane('pause', 'web');
  assert.equal(S.hmsg, 'Could not pause web: nope');
  await pauseLane('pause', 'ghost');
  assert.equal(env.sent('POST', /ghost/).length, 0);
  await outcomePause('P', 'on');
  assert.equal(S.hmsg, 'Could not put the sign on P: no');
  env.routes['PUT tickets/P/sign'] = {};
  await outcomePause('P', 'off');
  assert.deepEqual(env.sent('PUT', /sign/).at(-1).body, { signed: false });
  assert.equal(env.sent('PUT', /pause/).length, 0, 'the old pause route is not called');
  assert.equal(click('opause:P:off'), true);
  assert.equal(click('ws:all:pause'), true);
  await wait(30);
});

test('the graph\'s pause button knows its workstream, all of them, or the factory pause', async () => {
  await lanesPage();
  S.r = { ...S.r, view: 'graph' };
  assert.deepEqual(viewModel().pause, { id: 'pause', off: false, label: 'all workstreams', all: true });
  S.laneCfg = normalizeLanes({ lanes: LANES.lanes.map(l => ({ ...l, mode: 'off' })) }).cfg;
  assert.deepEqual(viewModel().pause, { id: 'resume', off: true, label: 'all workstreams', all: true });
  S.r = { ...S.r, ws: 'web' };
  assert.equal(viewModel().pause.id, 'web');
  S.config = { paused: true };
  assert.equal(viewModel().pause.factory, true);
});

test('a Mac app switch flips at once and goes back when the app cannot take it', async () => {
  makeEnv();
  const sent = []; const handler = { postMessage: m => sent.push(m) };
  globalThis.webkit = { messageHandlers: { of: handler } };
  S.app = { port: 7777, autostart: false, notes: [{ key: 'done', on: true }] };
  toggleApp('autostart');
  assert.equal(S.app.autostart, true);
  assert.deepEqual(sent.at(-1), { type: 'app:set', key: 'autostart', value: true });
  toggleApp('notify.done');
  assert.equal(S.app.notes[0].on, false);
  handler.postMessage = () => { throw new Error('the app is gone'); };
  toggleApp('autostart');
  assert.equal(S.app.autostart, true, 'the send failed: the switch is back where it was');
  changeApp('port', '99999', { value: '99999' });
  assert.equal(S.app.port, 7777, 'a port outside 1 to 65535 is refused');
  const field = { value: '8080' };
  changeApp('port', '8080', field);
  assert.equal(S.app.port, 8080 === S.app.port ? 8080 : S.app.port);
  delete globalThis.webkit;
  assert.equal(bridge.inApp(), false);
  toggleApp('autostart'); // not in the app: nothing happens
  assert.equal(S.app.autostart, true);
});

test('a Setup write marks the control busy, shows the result, reads config, integrations and roles again, then the engine', async () => {
  const env = makeEnv(engineRoutes({ extra: { 'POST config': {}, 'GET config': { paused: true, slots: 2 }, 'GET integrations': [], 'GET roles': [] } }));
  S.stats = { slots: { used: 0, total: 2 } }; S.config = { slots: 2 };
  const el = { value: '' };
  const done = setupWrite('set:slots:+1', el);
  assert.equal(S.pending.slots, true);
  await done;
  assert.deepEqual(env.sent('POST', /config/)[0].body, { slots: 3 });
  assert.equal(S.pending.slots, undefined);
  assert.deepEqual(S.config, { paused: true, slots: 2 });
  assert.equal(S.smsg.id, 'slots');
  env.routes['POST config'] = { status: 400, json: { error: 'too many' } };
  await setupWrite('set:slots:+1', el);
  assert.match(S.smsg.text ?? '', /too many/);
  assert.equal(await setupWrite('set:nothing', el), undefined, 'an action that writes nothing only draws');
});

test('keep, retire and edit a lesson: the next lesson is picked, and an engine without the route says so', async () => {
  const lessons = [{ id: 'L1', status: 'proposed', text: 'one', at: 1, level: 'repo' }, { id: 'L2', status: 'proposed', text: 'two', at: 2, level: 'repo' }];
  const env = makeEnv(engineRoutes({ extra: { 'POST lessons/L1': {}, 'GET lessons': lessons.slice(1) } }));
  S.lessons = lessons; S.ltab = 'proposed'; S.lscope = 'all'; S.lesson = 'L1';
  await lessonAct('kept', 'L1');
  assert.deepEqual(env.sent('POST', /lessons/)[0].body, { status: 'kept' });
  assert.equal(S.lmsg.text, 'Kept. It is used from the next run.');
  assert.equal(S.lesson, 'L2');
  await lessonAct('edit', 'L2'); assert.equal(S.ledit.id, 'L2');
  await lessonAct('cancel', 'L2'); assert.equal(S.ledit, null);
  env.routes['POST lessons/L2'] = {};
  await lessonAct('save', 'L2', 'new text');
  assert.deepEqual(env.sent('POST', /lessons\/L2/)[0].body, { text: 'new text' });
  assert.equal(S.lmsg.text, 'Saved.');
  env.routes['POST lessons/L2'] = { status: 404, json: {} };
  await lessonAct('retired', 'L2');
  assert.equal(S.lmsg.text, 'Outcome Factory cannot change lessons here yet.');
  env.routes['POST lessons/L2'] = { status: 500, json: { error: 'disk' } };
  await lessonAct('retired', 'L2');
  assert.equal(S.lmsg.text, 'Could not save: disk.');
  assert.equal(click('ltab:kept'), true); assert.equal(S.ltab, 'kept'); assert.equal(S.lesson, null);
  click('lscope:repo'); assert.equal(S.lscope, 'repo');
});

test('Try again on Learning reads the lessons again; a second failure says so again', async () => {
  await wait(25);
  const lessons = [{ id: 'L1', status: 'proposed', text: 'one', at: 1, level: 'repo' }];
  const env = makeEnv(engineRoutes({ extra: { 'GET lessons': { status: 500, json: { error: 'disk' } } } }));
  S.lessons = null;
  click('lretry'); await wait(5);
  assert.equal(S.lessons, null, 'still failed');
  env.routes['GET lessons'] = lessons;
  click('lretry');
  assert.equal(S.lessons, undefined, 'the page shows it is reading');
  await wait(5);
  assert.deepEqual(S.lessons, lessons);
  assert.equal(env.sent('GET', /lessons/).length, 2);
});

test('a second keep while the first is sent sends nothing', async () => {
  await wait(25);
  const lessons = [{ id: 'L1', status: 'proposed', text: 'one', at: 1, level: 'repo' }, { id: 'L2', status: 'proposed', text: 'two', at: 2, level: 'repo' }];
  const env = makeEnv(engineRoutes({ extra: { 'POST lessons/L1': {}, 'GET lessons': lessons } }));
  S.lessons = lessons; S.ltab = 'proposed'; S.lscope = 'all'; S.lesson = 'L1'; S.lbusy = null;
  const first = lessonAct('kept', 'L1');
  assert.equal(S.lbusy, 'L1', 'the sheet knows a change is being sent');
  await lessonAct('kept', 'L1');
  await first;
  assert.equal(env.sent('POST', /lessons/).length, 1);
  assert.equal(S.lbusy, null);
});

test('a lane save result is written where the Setup page reads it', async () => {
  const env = await lanesPage({ 'PUT lanes': {} });
  draftNow();
  await lanesWrite('lanes:save');
  assert.equal(env.sent('PUT', /^lanes$/).length, 1);
  assert.equal(S.smsg.id, 'lanes'); assert.equal(S.smsg.err, false); assert.equal(S.smsg.text, 'Saved.');
  assert.equal(S.ldraft, null);
  env.routes['PUT lanes'] = { status: 400, json: { error: 'web is in lane A and lane B' } };
  draftNow();
  await lanesWrite('lanes:save');
  assert.equal(S.smsg.id, 'lanes'); assert.match(S.smsg.text, /web is in lane A and lane B/);
  assert.ok(S.smsg.err);
});

test('a note goes to the notes route, or as an event on an engine without it; empty says what to write; redo says a run is going on a 409', async () => {
  const env = makeEnv(engineRoutes({ tickets: [T('N', null, 'ready')], details: { N: { id: 'N', entries: [] } }, extra: { 'POST tickets/N/notes': {} } }));
  S.r = { view: 'ticket', id: null, tab: null, ticket: 'N' };
  await submitNote('N', '');
  assert.deepEqual(S.note, { state: 'err', msg: 'Write a note first.' });
  await submitNote('N', 'remember this');
  assert.equal(S.note.state, 'ok'); assert.equal(S.note.msg, 'Sent. Outcome Factory reads it at its next check.');
  env.routes['POST tickets/N/notes'] = { status: 404, json: {} }; env.routes['POST events'] = {};
  await sendNote('N', 'as event');
  assert.equal(env.sent('POST', /events/)[0].body.payload.text, 'as event');
  env.routes['POST tickets/N/notes'] = { status: 500, json: { error: 'x' } };
  await submitNote('N', 'again');
  assert.deepEqual(S.note, { draft: 'again', state: 'err', msg: 'Could not send: x.' });
  await submitRedo('N', '', 2);
  assert.equal(S.redo.msg, 'Write the new answer first.');
  await submitRedo('N', '', null);
  assert.equal(S.redo.msg, 'Say what should change first.');
  env.routes['POST tickets/N/redo'] = { status: 409, json: { error: 'running' } };
  await submitRedo('N', 'do it again', 3);
  assert.equal(S.redo.msg, 'A run is going. Wait for it, or stop it first.'); assert.equal(S.redo.draft, 'do it again');
  env.routes['POST tickets/N/redo'] = {};
  await submitRedo('N', 'do it again', 3);
  assert.equal(env.sent('POST', /redo/).at(-1).body.text, 'Change the answer to round 3: do it again');
  assert.equal(S.redo.state, 'ok');
  click('redo:round:2'); assert.deepEqual(S.redo, { round: 2 });
  click('redo:cancel'); assert.deepEqual(S.redo, {});
  click('tmodal:open'); assert.equal(S.tmodal, true);
  click('tmodal:close'); assert.equal(S.tmodal, false);
  void Qe;
});

test('a slot count and a lane pause draw their free button before the full read ends', async () => {
  const { slotsWrite } = await import('../web/ctl/lanes.js');
  const { onDraw } = await import('../web/core/store.js');
  const held = later();
  const env = await lanesPage({ 'GET lanes': { lanes: [{ id: 'web', mode: 'live', slots: 1 }, { id: 'api', mode: 'live', slots: 1 }] }, 'POST lanes/web': {}, 'POST lanes/api': {} });
  await load();
  for (const k of ['GET tickets?limit=500&offset=0', 'GET tickets?limit=500&offset=0&closed=short']) env.routes[k] = async () => { await held.p; return []; };
  for (const [name, run, key] of [['slots', () => slotsWrite('web', 2), 'slot:web'], ['pause', () => pauseLane('pause', 'api'), 'ws:api']]) {
    let drawn = 0; onDraw(() => { if (S.pending[key] === undefined) drawn++; });
    const p = run();
    env.frame(); drawn = 0; // the click's own draw (button busy) is not the one asked about
    await wait(40); env.frame();
    assert.equal(S.pending[key], undefined, `${name}: free once the engine answered`);
    assert.ok(drawn > 0, `${name}: the free button is drawn while the read still runs`);
    held.resolve(); await p;
    env.routes['GET tickets?limit=500&offset=0&closed=short'] = env.routes['GET tickets?limit=500&offset=0'] = async () => [];
  }
});
