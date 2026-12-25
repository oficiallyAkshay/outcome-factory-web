// The Chat tab's island. After each draw: a [data-chat] box with no chat gets a fresh one (the AI SDK chat in
// vendor/chat/chat.js, loaded on first use with its styles), and a chat whose box left the page is unmounted, so the next open
// is a new agent session. The engine answers POST /api/outcomes/:id/chat in the AI SDK's UI message stream format.
import { base, token, currentFetch } from './core/api.js';

export const chatRoute = id => ({ method: 'POST', path: `/api/outcomes/${encodeURIComponent(id)}/chat` });
const open = new Map(); // box -> its unmount (null while the bundle loads)
let lib;
const load = (doc) => (lib ??= (() => {
  const css = Object.assign(doc.createElement('link'), { rel: 'stylesheet', href: new URL('./vendor/chat/chat.css', import.meta.url).href });
  doc.head.append(css);
  return import('./vendor/chat/chat.js');
})());

export function mountChats(root, { doc = globalThis.document, importChat = load } = {}) {
  for (const [box, off] of open) if (!box.isConnected) { off?.(); open.delete(box); }
  for (const box of root.querySelectorAll('[data-chat]')) {
    if (open.has(box)) continue;
    open.set(box, null);
    const id = box.dataset.chat;
    importChat(doc).then(({ mountChat }) => {
      if (!box.isConnected || open.get(box) !== null) return;
      box.textContent = '';
      open.set(box, mountChat(box, { outcome: { id, title: box.dataset.title ?? id }, api: `${base()}${chatRoute(id).path}`,
        headers: token() ? { authorization: `Bearer ${token()}` } : {}, fetch: currentFetch() }));
    }).catch(() => { lib = undefined; open.set(box, () => {}); box.innerHTML = '<p class="chat-wait" role="alert">The chat could not load. Open the tab again to retry.</p>'; });
  }
}
