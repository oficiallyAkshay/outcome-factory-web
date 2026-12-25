// Phone alerts: the decisions, with no page and no browser in them. The controller is ctl/push.js and the markup views/setup.js.
// The engine's routes: GET /api/push { key, subscriptions }, POST and DELETE /api/push/subscriptions, POST /api/push/test { sent, gone, failed }.

// The public key the engine gives (base64url) as the bytes pushManager.subscribe wants.
export function keyBytes(b64) {
  const s = String(b64 ?? '').replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(s + '='.repeat((4 - (s.length % 4)) % 4)), c => c.charCodeAt(0));
}

// The body of POST /api/push/subscriptions: what the engine reads, from the browser's subscription (toJSON()).
export const subscriptionBody = sub => {
  const j = typeof sub?.toJSON === 'function' ? sub.toJSON() : sub;
  return { endpoint: j?.endpoint, keys: { p256dh: j?.keys?.p256dh, auth: j?.keys?.auth } };
};

// Where the page stands. `env` is what the browser gives: { supported, permission, subscribed }; `engine` the answer of GET /api/push
// (null when the engine has no such route). One of: unsupported, old-engine, denied, off, on.
export function phase({ supported, permission, subscribed } = {}, engine) {
  if (!supported) return 'unsupported';
  if (engine == null) return 'old-engine';
  if (subscribed) return 'on';
  return permission === 'denied' ? 'denied' : 'off';
}

export const WORDS = {
  unsupported: ['Not on this device', 'Alerts need a browser that can show them, opened over https or on this computer. The Mac app shows its own notifications.'],
  'old-engine': ['Not on this engine yet', 'This Outcome Factory does not send phone alerts yet. Update it to turn them on.'],
  denied: ['Blocked', 'This browser blocks alerts for this page. Allow them in the browser settings, then come back.'],
  off: ['Off', 'Turn on to get an alert when a question waits for you, when the factory has no work, and when it stops.'],
  on: ['On', 'This device gets an alert when a question waits for you, when the factory has no work, and when it stops. An alert holds a count, never a ticket title or question text.'],
};

// What a failed step says, in plain words.
export function fault(err) {
  if (err?.status === 403) return 'Your login may not change alerts.';
  return err?.reason || err?.message || 'Something went wrong. Try again.';
}
