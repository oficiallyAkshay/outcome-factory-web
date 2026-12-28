// The Chat tab's island. After each draw: a [data-chat] box with no chat gets a fresh one (the AI SDK chat in
// vendor/chat/chat.js, loaded on first use with its styles), and a chat whose box left the page is unmounted, so the next open
// is a new agent session. The engine answers POST /api/outcomes/:id/chat in the AI SDK's UI message stream format.
// A question's chat is not here: it is the one chat panel (chatpanel.js), opened by ctl/qchat.js.
import { base, token, authedFetch } from './core/api.js';
import { localTimes } from './model/local-time.js';

// Every call of the chat goes through here: the engine's current token goes with it, even after the engine restarted.
export const chatFetch = authedFetch;
export const chatRoute = id => ({ method: 'POST', path: `/api/outcomes/${encodeURIComponent(id)}/chat` });

const open = new Map(); // box -> { off, dead } of the chat mounted in it
let lib;
const load = (doc) => (lib ??= (() => {
  const css = Object.assign(doc.createElement('link'), { rel: 'stylesheet', href: new URL('./vendor/chat/chat.css', import.meta.url).href });
  doc.head.append(css);
  return import('./vendor/chat/chat.js');
})());

export function mountChats(root, { doc = globalThis.document, importChat = load } = {}) {
  for (const [box, e] of open) if (!box.isConnected) { e.dead = true; e.off?.(); open.delete(box); }
  for (const box of root.querySelectorAll('[data-chat]')) {
    if (open.has(box)) continue;
    const e = { off: null, dead: false };
    open.set(box, e);
    const id = box.dataset.chat;
    const headers = token() ? { authorization: `Bearer ${token()}` } : {};
    box.textContent = '';
    const inner = doc.createElement('div');
    inner.className = 'qchat-inner'; box.append(inner);
    importChat(doc).then(mod => {
      if (e.dead || !box.isConnected) return;
      const guard = async (url, init) => { if (e.dead) throw new DOMException('The chat moved to another outcome', 'AbortError'); return chatFetch(url, init); };
      e.off = mod.mountChat(inner, { outcome: { id, title: box.dataset.title ?? id }, api: `${base()}${chatRoute(id).path}`, headers, fetch: guard, say: t => localTimes(t) });
    }).catch(() => { lib = undefined; e.dead = true; open.set(box, { ...e, off: () => {} }); box.innerHTML = '<p class="chat-wait" role="alert">The chat could not load. Open the tab again to retry.</p>'; });
  }
}
