// Phone alerts: the Settings > Phone alerts page. Turning them on registers the service worker (sw.js), asks the browser for its
// permission, subscribes with the engine's public key (GET /api/push) and saves the subscription (POST /api/push/subscriptions).
// Turning them off removes it in both places. The decisions are in model/push.js; the browser comes in as `env` so a test can give its own.
import { S, invalidate } from '../core/store.js';
import { optional, post } from '../core/api.js';
import { register } from '../core/dispatch.js';
import { inApp } from '../core/bridge.js';
import { keyBytes, subscriptionBody, phase, fault } from '../model/push.js';

// The Mac app's page cannot show a web push (it has its own notifications), and a service worker needs https or this computer.
export const supported = (g = globalThis) => !inApp() && !!g.isSecureContext && 'serviceWorker' in (g.navigator ?? {}) && 'PushManager' in g && 'Notification' in g;
const registration = (g, create) => (create ? g.navigator.serviceWorker.register('sw.js') : g.navigator.serviceWorker.getRegistration()).then(r => r ?? null);

// Reads the engine's key and this browser's state into S.push: { phase, key, count, msg, busy }.
export async function readPush(g = globalThis) {
  const ok = supported(g);
  let engine = null, sub = null;
  if (ok) {
    engine = await optional('push').catch(() => null);
    sub = await registration(g, false).then(r => r?.pushManager.getSubscription()).catch(() => null);
  }
  S.push = { phase: phase({ supported: ok, permission: g.Notification?.permission, subscribed: !!sub }, engine), key: engine?.key ?? null, count: engine?.subscriptions ?? 0, msg: null, busy: false };
  invalidate();
}

async function step(g, work, ok) {
  if (!S.push || S.push.busy) return;
  S.push = { ...S.push, busy: true, msg: null }; invalidate();
  try { const msg = await work(); await readPush(g); S.push.msg = { text: msg ?? ok }; }
  catch (e) { await readPush(g); S.push.msg = { text: fault(e), err: true }; }
  invalidate();
}

export const turnOn = (g = globalThis) => step(g, async () => {
  const perm = await g.Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Alerts stay off: the browser did not allow them.');
  const reg = await registration(g, true);
  await g.navigator.serviceWorker.ready; // a worker that is still installing cannot subscribe
  const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(S.push.key) });
  await post('push/subscriptions', subscriptionBody(sub));
}, 'Alerts are on for this device.');

export const turnOff = (g = globalThis) => step(g, async () => {
  const sub = await registration(g, false).then(r => r?.pushManager.getSubscription());
  if (sub) { await post('push/subscriptions', { endpoint: sub.endpoint }, 'DELETE'); await sub.unsubscribe(); }
}, 'Alerts are off for this device.');

export const sendTest = (g = globalThis) => step(g, async () => {
  const r = await post('push/test', {});
  return r.sent ? 'A test alert is on its way.' : 'No phone took the test alert.';
}, '');

register('push', ({ arg }) => ({ on: turnOn, off: turnOff, test: sendTest })[arg]?.() ?? false);
