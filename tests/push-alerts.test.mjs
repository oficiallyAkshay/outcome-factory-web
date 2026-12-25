// Phone alerts: the service worker, the manifest, the model, the controller and the Settings page.
// The engine's answers are tests/fixtures/push-live.json (the shapes of the engine's push routes, see its _source).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { configure, missing } from '../web/core/api.js';
import { S } from '../web/core/store.js';
import { keyBytes, subscriptionBody, phase, fault, WORDS } from '../web/model/push.js';
import { readPush, turnOn, turnOff, sendTest, supported } from '../web/ctl/push.js';
import { setupHtml } from '../web/views/setup.js';

const live = JSON.parse(readFileSync(new URL('./fixtures/push-live.json', import.meta.url), 'utf8'));
const file = p => readFileSync(new URL(`../web/${p}`, import.meta.url), 'utf8');

// ---- the service worker ----
function worker() {
  const handlers = {}, shown = [], opened = [], focused = [];
  const clients = [{ url: 'https://x.test/app/', focus: () => focused.push('app') }];
  const self = { registration: { scope: 'https://x.test/app/', showNotification: (t, o) => { shown.push([t, o]); return Promise.resolve(); } },
    clients: { claim: () => 0, matchAll: async () => clients, openWindow: u => opened.push(u) }, skipWaiting: () => 0,
    addEventListener: (n, f) => { handlers[n] = f; } };
  vm.runInNewContext(file('sw.js'), { self, URL, JSON });
  const run = (name, e) => { let p; handlers[name]({ ...e, waitUntil: x => { p = x; } }); return p; };
  return { run, shown, opened, focused, clients };
}
test('the worker shows the alert text the engine sends, one notification for each kind', async () => {
  const w = worker();
  await w.run('push', { data: { json: () => live.alert } });
  assert.deepEqual(JSON.parse(JSON.stringify(w.shown[0])), ['Outcome Factory', { body: '2 questions wait', tag: 'questions', renotify: true, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: '/' } }]);
});
test('the worker shows a plain line when the payload is empty, broken or not an object', async () => {
  const w = worker();
  await w.run('push', { data: null });
  await w.run('push', { data: { json: () => { throw new Error('not json'); } } });
  await w.run('push', { data: { json: () => ({ text: 5, url: 'https://evil.test/' }) } });
  assert.deepEqual(w.shown.map(s => [s[1].body, s[1].data.url, s[1].tag]), Array(3).fill(['Outcome Factory needs a look', './', 'alert']));
});
test('a tap focuses the open page, or opens one', async () => {
  const w = worker(); let closed = 0;
  await w.run('notificationclick', { notification: { close: () => closed++, data: { url: '/' } } });
  assert.deepEqual([closed, w.focused], [1, ['app']]);
  w.clients.length = 0;
  await w.run('notificationclick', { notification: { close: () => closed++, data: {} } });
  assert.deepEqual(w.opened, ['https://x.test/app/']);
});

// ---- the manifest and the page head ----
test('the manifest and the page head name the Home Screen app and its icons', () => {
  const m = JSON.parse(file('manifest.json'));
  assert.equal(m.display, 'standalone');
  assert.ok(m.name && m.start_url && m.icons.some(i => i.sizes === '192x192') && m.icons.some(i => i.sizes === '512x512'));
  for (const i of m.icons) assert.ok(readFileSync(new URL(`../web/${i.src}`, import.meta.url)).length > 0, i.src);
  const html = file('index.html');
  assert.match(html, /<link rel="manifest" href="manifest\.json">/);
  assert.match(html, /<link rel="apple-touch-icon" href="icons\/apple-touch-icon\.png">/);
  assert.ok(readFileSync(new URL('../web/icons/apple-touch-icon.png', import.meta.url)).length > 0);
});

// ---- the model ----
test('the engine key becomes the 65 bytes a browser subscribes with', () => {
  const k = keyBytes(live['GET /api/push'].key);
  assert.equal(k.length, 65); assert.equal(k[0], 4);
});
test('the subscription body keeps only what the engine reads', () => {
  const s = live.subscription;
  assert.deepEqual(subscriptionBody({ toJSON: () => s }), { endpoint: s.endpoint, keys: s.keys });
});
test('phase: each state of the device and the engine', () => {
  const on = { supported: true, permission: 'granted', subscribed: true };
  assert.equal(phase({ supported: false }, live['GET /api/push']), 'unsupported');
  assert.equal(phase(on, null), 'old-engine');
  assert.equal(phase(on, live['GET /api/push']), 'on');
  assert.equal(phase({ ...on, subscribed: false }, live['GET /api/push']), 'off');
  assert.equal(phase({ supported: true, permission: 'denied', subscribed: false }, live['GET /api/push']), 'denied');
  for (const p of ['unsupported', 'old-engine', 'denied', 'off', 'on']) assert.equal(WORDS[p].length, 2);
  assert.match(fault({ status: 403 }), /login/); assert.equal(fault({ reason: 'x' }), 'x'); assert.match(fault({}), /Try again/);
});

// ---- the controller, against a fake browser and the engine's answers ----
function rig({ engine = true, permission = 'default', subscribed = false } = {}) {
  missing.clear(); // a route the engine lacked is remembered until the engine changes
  const calls = [];
  configure({ base: '', token: '', fetch: async (url, init = {}) => {
    const key = `${init.method ?? 'GET'} ${url}`; calls.push([key, init.body ? JSON.parse(init.body) : null]);
    const body = live[key];
    if (!engine && key === 'GET /api/push') return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => body ?? {} };
  } });
  let sub = subscribed ? { endpoint: live.subscription.endpoint, toJSON: () => live.subscription, unsubscribe: async () => { sub = null; } } : null;
  const subscribeArgs = [];
  const reg = { pushManager: { getSubscription: async () => sub, subscribe: async o => { subscribeArgs.push(o); sub = { endpoint: live.subscription.endpoint, toJSON: () => live.subscription, unsubscribe: async () => { sub = null; } }; return sub; } } };
  const g = { isSecureContext: true, PushManager: {}, Notification: { permission, requestPermission: async () => { g.Notification.permission = permission === 'denied' ? 'denied' : 'granted'; return g.Notification.permission; } },
    navigator: { serviceWorker: { register: async u => { calls.push([`register ${u}`, null]); return reg; }, getRegistration: async () => (sub || calls.some(c => c[0].startsWith('register')) ? reg : undefined), ready: Promise.resolve(reg) } } };
  return { g, calls, subscribeArgs };
}
const names = calls => calls.map(c => c[0]);

test('supported: needs a secure page with a worker, push and notifications', () => {
  assert.equal(supported(rig().g), true);
  assert.equal(supported({ ...rig().g, isSecureContext: false }), false);
  assert.equal(supported({ ...rig().g, navigator: {} }), false);
});
test('the page reads off, on, unsupported and old engine', async () => {
  let r = rig(); await readPush(r.g);
  assert.deepEqual([S.push.phase, S.push.count, S.push.key], ['off', 1, live['GET /api/push'].key]);
  r = rig({ subscribed: true, permission: 'granted' }); await readPush(r.g); assert.equal(S.push.phase, 'on');
  r = rig({ engine: false }); await readPush(r.g); assert.equal(S.push.phase, 'old-engine');
  await readPush({ ...rig().g, isSecureContext: false }); assert.equal(S.push.phase, 'unsupported');
});
test('turning on registers the worker, subscribes with the engine key and saves the subscription', async () => {
  const r = rig(); await readPush(r.g); await turnOn(r.g);
  assert.deepEqual(names(r.calls).filter(n => n !== 'GET /api/push'), ['register sw.js', 'POST /api/push/subscriptions']);
  assert.equal(r.subscribeArgs[0].userVisibleOnly, true);
  assert.deepEqual([...r.subscribeArgs[0].applicationServerKey], [...keyBytes(live['GET /api/push'].key)]);
  assert.deepEqual(r.calls.find(c => c[0] === 'POST /api/push/subscriptions')[1], { endpoint: live.subscription.endpoint, keys: live.subscription.keys });
  assert.deepEqual([S.push.phase, S.push.msg.text], ['on', 'Alerts are on for this device.']);
});
test('a refused permission saves nothing and says so', async () => {
  const r = rig({ permission: 'denied' }); await readPush(r.g); await turnOn(r.g);
  assert.ok(!names(r.calls).includes('POST /api/push/subscriptions'));
  assert.deepEqual([S.push.phase, S.push.msg.err], ['denied', true]);
});
test('turning off removes the subscription from the engine and the browser', async () => {
  const r = rig({ subscribed: true, permission: 'granted' }); await readPush(r.g); await turnOff(r.g);
  assert.deepEqual(r.calls.find(c => c[0] === 'DELETE /api/push/subscriptions')[1], { endpoint: live.subscription.endpoint });
  assert.equal(S.push.phase, 'off');
});
test('the test alert says what the engine sent', async () => {
  const r = rig({ subscribed: true, permission: 'granted' }); await readPush(r.g); await sendTest(r.g);
  assert.ok(names(r.calls).includes('POST /api/push/test'));
  assert.equal(S.push.msg.text, 'A test alert is on its way.');
});

// ---- the page ----
test('Settings > Phone alerts draws the switch for each state and no switch where alerts cannot work', () => {
  const draw = push => setupHtml({ page: 'phone', push });
  assert.match(draw(null), /skel/);
  assert.match(draw({ phase: 'off' }), /role="switch" aria-checked="false"[^>]*data-act="push:on"/);
  const on = draw({ phase: 'on', count: 1 });
  assert.match(on, /aria-checked="true"[^>]*data-act="push:off"/); assert.match(on, /data-act="push:test"/); assert.match(on, /1 device saved/);
  for (const p of ['unsupported', 'old-engine', 'denied']) assert.doesNotMatch(draw({ phase: p }), /role="switch"/);
  assert.match(draw({ phase: 'off', msg: { text: 'Nope', err: true } }), /role="alert"[^>]*>Nope/);
  assert.match(setupHtml({ page: 'general' }), /data-act="setup:phone"/);
});
