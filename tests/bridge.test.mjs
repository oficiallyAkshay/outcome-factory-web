// The page and the Mac app talk through one list, mac/bridge.json. The page side is driven for real (the senders post into a fake
// WebKit handler; window.of and window.ofApp are installed and called). The Mac side can only be read as source from node, so its
// lines are matched exactly (the handler's `type ==` lines, the `case` lines of appOp, the `window.of?.name(` calls) and checked
// both ways: every name in the list is in the app, and every name the app uses is in the list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const contract = JSON.parse(read('mac/bridge.json'));
const main = read('mac/main.swift'), statusitem = read('mac/statusitem.swift');
const sorted = a => [...a].sort();

// The fake WebKit handler comes before the page's modules load (draw.js reads it once, on import).
const posted = [];
globalThis.webkit = { messageHandlers: { of: { postMessage: m => posted.push(JSON.parse(JSON.stringify(m))) } } };
const dom = makeDom('<div id="bar"><a href="#/home">Home</a><button>New</button></div><div id="main"></div><button id="g" data-guide>Guide</button><button id="sw" data-act="app:set:startEngine">Switch</button><button id="op" data-act="app:op:guide">Open</button><a id="sv" href="#" data-act="docsave:abc:report.md">Download</a><button id="gr" data-act="attgrab:X-1">Grab a screen region</button><textarea id="d-ans"></textarea><button id="mic" data-act="dictate:d-ans">Dictate</button><button id="vn" data-act="voice:X-1">Record a voice note</button><a id="ch" href="https://signin.example/in" data-act="chromeopen" data-id="X-1">Open</a><div id="help" hidden><div id="help-body"></div></div>');
dom.install();
globalThis.addEventListener = dom.window.addEventListener.bind(dom.window);
const { makeEnv } = await import('./fe-env.mjs');
const { TYPES, MESSAGE_TYPES, send, inApp } = await import('../web/core/bridge.js');
const { S } = await import('../web/core/store.js');
const { dispatcher } = await import('../web/core/dispatch.js');
const { reportBar } = await import('../web/draw.js');
const { installWindow } = await import('../web/ctl/native.js');
const { applyRoute } = await import('../web/ctl/nav.js');
await import('../web/ctl/chrome.js');
await import('../web/ctl/answer.js');
await import('../web/ctl/dictate.js');
await import('../web/ctl/voice.js');
await import('../web/ctl/signin.js');
const { clicked, drawn, heldRows, configureTimes } = await import('../web/core/times.js');
const { VIEWS } = await import('../web/model/route.js');
const { setupHtml } = await import('../web/views/setup.js');
dispatcher.install(dom.document);
const click = id => dom.document.getElementById(id).dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
const take = () => posted.splice(0);

// ---- The page to the Mac app ----

test('the page\'s message types are exactly the list\'s, frozen', () => {
  assert.deepEqual(sorted(MESSAGE_TYPES), sorted(Object.keys(contract.pageToMac)));
  assert.ok(Object.isFrozen(TYPES) && Object.isFrozen(MESSAGE_TYPES));
});

test('send posts the type with its payload, says false when no app listens, and throws on a type outside the list', () => {
  const got = [];
  assert.equal(send(TYPES.appSet, { key: 'port', value: 1 }, { postMessage: m => got.push(m) }), true);
  assert.deepEqual(got, [{ type: 'app:set', key: 'port', value: 1 }]);
  assert.equal(send(TYPES.bar, { height: 40, rects: [] }, null), false);
  assert.throws(() => send('baar', {}, { postMessage() {} }), /Unknown bridge message type/);
  assert.equal(inApp(), true, 'the fake WebKit handler is there');
});

test('every real sender posts a message from the list with exactly the list\'s fields', () => {
  makeEnv({}); take();
  const seen = {};
  const note = () => { for (const m of take()) { const { type, ...rest } = m; seen[type] = sorted(Object.keys(rest)); } };
  reportBar(); note(); // the bar
  click('g'); note(); // the guide link
  S.r = { view: 'outcomes', id: null, tab: 'overview', ticket: null }; S.config = null; S.integrations = null; S.roles = null;
  globalThis.location.hash = '#/setup'; applyRoute(); note(); // the Settings page asks for the app's own settings
  S.app = { startEngine: false, notes: [], perms: [], port: 7890 }; S.pending = {};
  click('sw'); note(); // a switch
  click('op'); note(); // an action button
  S.docs = { abc: { text: '# Report' } }; globalThis.ofSaves = true;
  click('sv'); note(); // a report's Download
  click('gr'); note(); // the + menu's Grab a screen region
  click('mic'); note(); // the mic of an answer box
  click('vn'); note(); // the wave tool of an answer box
  S.detail['X-1'] = { entries: [{ kind: 'question', round: 1, body: { text: 'Sign in', cause: { kind: 'sign-in', site: 'Site', url: 'https://signin.example/in' } } }] };
  click('ch'); note(); // Open <site> on a sign-in question
  for (const [type, spec] of Object.entries(contract.pageToMac)) assert.deepEqual(seen[type], sorted(spec.fields), `${type} is sent with its fields`);
  assert.deepEqual(sorted(Object.keys(seen)), sorted(Object.keys(contract.pageToMac)), 'and nothing else');
});

test('the Settings page offers only app actions and keys that the list has', () => {
  const A = { startEngine: true, updates: true, metrics: false, version: '1', sendsTo: '', port: 7890, engineCommand: '', engineFolder: '', notesAllowed: false,
    notes: [{ key: 'asked', label: 'A question', on: true }],
    perms: [{ id: 'notifications', name: 'Notifications', state: 'todo', why: '', detail: '', action: { op: 'permissionAsk', label: 'Allow' } },
      { id: 'login', name: 'Open at login', state: 'denied', why: '', detail: '', action: { op: 'permissionFix', label: 'Fix' } }] };
  const html = ['app', 'notifications', 'permissions', 'privacy'].map(page => setupHtml({ stats: {}, config: {}, roles: [], page, app: A, pending: {} })).join('\n');
  const ops = new Set([...html.matchAll(/data-act="app:op:([A-Za-z]+)/g)].map(m => m[1]));
  const keys = new Set([...html.matchAll(/data-act="app:set:([^":]+)/g)].map(m => m[1]));
  assert.ok(ops.size >= 3 && keys.size >= 2, 'the page drew its buttons and switches');
  for (const op of ops) assert.ok(contract.appOps.includes(op), `op ${op}`);
  for (const k of keys) assert.ok(contract.appSetKeys.includes(k) || (k.startsWith('notify.') && contract.appSetKeys.includes('notify.<note kind>')), `key ${k}`);
});

// ---- The Mac app to the page ----

test('window.of holds exactly the calls the list names, and view accepts every view the app names', () => {
  makeEnv({});
  delete globalThis.of; installWindow();
  assert.deepEqual(sorted(Object.keys(globalThis.of)), sorted(Object.keys(contract.macToPage.of)));
  for (const v of contract.macToPage.of.view) { assert.ok(VIEWS.includes(v), `${v} is a page view`); globalThis.of.view(v); assert.equal(S.r.view, v); }
});

test('window.ofApp takes the app\'s settings object and replaces the page\'s copy', () => {
  assert.equal(typeof globalThis.ofApp, 'function');
  const app = Object.fromEntries(contract.macToPage.ofApp.fields.map(k => [k, k]));
  globalThis.ofApp(app);
  assert.equal(S.app, app);
});

test('window.ofWhisper takes the Voice settings with the list\'s fields and replaces the app copy\'s whisper', () => {
  const w = Object.fromEntries(contract.macToPage.ofWhisper.fields.map(k => [k, k]));
  globalThis.ofApp({ whisper: null });
  globalThis.ofWhisper(w);
  assert.equal(S.app.whisper, w);
});

// ---- The Mac sources ----

test('the app\'s message handler matches every type in the list, and no type outside it (but its own down page)', () => {
  const matched = new Set([...main.matchAll(/body\["type"\] as\? String == "([^"]+)"/g)].map(m => m[1]));
  assert.deepEqual(sorted(matched), sorted([...Object.keys(contract.pageToMac), ...Object.keys(contract.macInternal)]));
  for (const [type, spec] of Object.entries(contract.pageToMac)) {
    const line = main.split('\n').find(l => l.includes(`body["type"] as? String == "${type}"`));
    for (const f of spec.fields.filter(f => type !== 'bar')) assert.ok(line.includes(`body["${f}"]`), `${type} reads ${f}`);
  }
  for (const f of contract.pageToMac.bar.fields) assert.ok(main.includes(`body["${f}"]`), `bar reads ${f}`);
});

test('appOp has a case for every action in the list, and none outside it', () => {
  const fn = main.slice(main.indexOf('func appOp('), main.indexOf('@objc func openGuide()')); // the whole function
  const cases = [...fn.matchAll(/^\s*case "([A-Za-z]+)":/gm)].map(m => m[1]);
  const asked = [...fn.matchAll(/parts\[0\] == "([A-Za-z]+)"/g)].map(m => m[1]);
  assert.deepEqual(sorted([...cases, ...asked]), sorted(contract.appOps));
});

test('appSet handles every settings key in the list', () => {
  const fn = main.slice(main.indexOf('func appSet('), main.indexOf('func appOp('));
  for (const k of contract.appSetKeys) assert.ok(k.startsWith('notify.') ? fn.includes('hasPrefix("notify.")') : fn.includes(`"${k}"`), k);
});

test('the app calls exactly the window.of functions in the list, with views the page has, and sends the settings through window.ofApp', () => {
  const calls = new Map();
  for (const [, name, arg] of (main + statusitem).matchAll(/window\.of\?\.(\w+)\(([^)]*)\)/g)) (calls.get(name) ?? calls.set(name, new Set()).get(name)).add(arg);
  assert.deepEqual(sorted(calls.keys()), sorted(Object.keys(contract.macToPage.of)));
  const views = [...(calls.get('view') ?? [])].map(a => a.replace(/^'|'$/g, '')).filter(v => !v.includes('\\('));
  for (const v of views) assert.ok(contract.macToPage.of.view.includes(v), `the app opens ${v}`);
  // The status item's Go To menu sends a view by its name.
  for (const m of statusitem.matchAll(/\("[A-Za-z ]+", "(\w+)"\)/g)) assert.ok(contract.macToPage.of.view.includes(m[1]), `Go To ${m[1]}`);
  assert.match(main, /window\.ofApp && window\.ofApp\(/);
  assert.match(main, /window\.ofDictate && window\.ofDictate\(/);
  assert.match(main, /window\.ofDictates = true/);
  assert.match(main, /window\.ofVoice && window\.ofVoice\(/);
  assert.match(main, /window\.ofVoiceNotes = true/);
  assert.match(main, /window\.ofWhisper && window\.ofWhisper\(/);
  const send = main.slice(main.indexOf('func sendAppSettings('), main.indexOf('func appSet('));
  for (const k of contract.macToPage.ofApp.fields) assert.ok(send.includes(`"${k}"`), `the settings object holds ${k}`);
});
