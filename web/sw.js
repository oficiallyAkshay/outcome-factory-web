// The service worker of the phone page: it shows an alert the engine pushes and opens the page when the alert is tapped.
// The engine's alert holds only { kind, count?, text, url } (a count, never a ticket title or a question), so this file shows `text` as it is.
// A plain script, not a module: a worker registered the usual way cannot use `export`.
const FALLBACK = { text: 'Outcome Factory needs a look', url: './' };
function alertOf(data) {
  let a = null;
  try { a = data?.json(); } catch { a = null; }
  if (!a || typeof a !== 'object') return { ...FALLBACK };
  return {
    kind: typeof a.kind === 'string' ? a.kind : undefined,
    text: typeof a.text === 'string' && a.text ? a.text : FALLBACK.text,
    url: typeof a.url === 'string' && a.url.startsWith('/') ? a.url : FALLBACK.url,
  };
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  const a = alertOf(e.data);
  // One notification for each kind: a second questions alert replaces the first instead of stacking.
  e.waitUntil(self.registration.showNotification('Outcome Factory', { body: a.text, tag: a.kind ?? 'alert', renotify: true, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: a.url } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url ?? './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(all => {
    const open = all.find(c => c.url.startsWith(self.registration.scope));
    return open ? open.focus() : self.clients.openWindow(url);
  }));
});
