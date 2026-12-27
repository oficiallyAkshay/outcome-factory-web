// The Chat tab's island. After each draw: a [data-chat] box with no chat gets a fresh one (the AI SDK chat in
// vendor/chat/chat.js, loaded on first use with its styles), and a chat whose box left the page is unmounted, so the next open
// is a new agent session. The engine answers POST /api/outcomes/:id/chat in the AI SDK's UI message stream format.
import { base, token, currentFetch } from './core/api.js';
import { uiMessages, failedOf, questionFetch } from './qchat-wire.js';
import { button } from './ui/parts.js';

export const chatRoute = id => ({ method: 'POST', path: `/api/outcomes/${encodeURIComponent(id)}/chat` });
// A question's chat (views/question.js): one for the whole question, kept by the engine, so it reads the same on the Needs page, in the graph's
// box and after a new round opens. GET gives { messages }, POST sends one message to the read-only reply agent.
export const questionChatRoute = id => ({ method: 'POST', path: `/api/questions/${encodeURIComponent(id)}/chat`, history: `/api/questions/${encodeURIComponent(id)}/chat` });
const QUESTION_WORDS = { placeholder: 'Ask a question here. Write your answer in the answer field above.', emptyTitle: 'Nothing asked yet',
  emptyText: 'Ask about the question, its options or the file it holds. The reply comes from a separate agent that only reads.', reading: 'Reading the question' };
async function history(id, fetchFn) {
  const r = await fetchFn(`${base()}${questionChatRoute(id).history}`, { headers: token() ? { authorization: `Bearer ${token()}` } : {} });
  if (!r.ok) throw new Error(`history ${r.status}`);
  const j = await r.json();
  return Array.isArray(j?.messages) ? j.messages : [];
}
const open = new Map(); // box -> its unmount (null while the bundle loads)
let lib;
const load = (doc) => (lib ??= (() => {
  const css = Object.assign(doc.createElement('link'), { rel: 'stylesheet', href: new URL('./vendor/chat/chat.css', import.meta.url).href });
  doc.head.append(css);
  return import('./vendor/chat/chat.js');
})());

// The question's chat pane is anchored to the right of the screen. The open pane is named on <body data-qchat> (so a redraw keeps it open
// and the pane never covers the page until asked); the button and its Close toggle it. Only the pane is shown: the draft stays in the form.
let wired = null;
export const setQChat = (doc, id) => { if (id) doc.body.dataset.qchat = id; else delete doc.body.dataset.qchat;
  for (const x of doc.querySelectorAll('[data-qchat-pane]')) x.toggleAttribute('data-open', x.dataset.qchatPane === id);
  for (const b of doc.querySelectorAll('[data-qchat-open]')) b.setAttribute('aria-expanded', String(b.dataset.qchatOpen === id)); };
function wire(doc) {
  if (wired === doc) return; wired = doc;
  doc.addEventListener('click', e => {
    const o = e.target.closest?.('[data-qchat-open]'), c = e.target.closest?.('[data-qchat-close]');
    if (o) setQChat(doc, doc.body.dataset.qchat === o.dataset.qchatOpen ? '' : o.dataset.qchatOpen); else if (c) setQChat(doc, '');
  });
  doc.addEventListener('keydown', e => { if (e.key === 'Escape' && doc.body.dataset.qchat && e.target.closest?.('[data-qchat-pane]')) setQChat(doc, ''); });
}
export function mountChats(root, { doc = globalThis.document, importChat = load } = {}) {
  if (doc?.body) { wire(doc); setQChat(doc, doc.body.dataset.qchat && doc.querySelector(`[data-qchat-pane="${doc.body.dataset.qchat}"]`) ? doc.body.dataset.qchat : ''); }
  for (const [box, off] of open) if (!box.isConnected) { off?.(); open.delete(box); }
  for (const box of root.querySelectorAll('[data-chat]')) {
    if (open.has(box)) continue;
    open.set(box, null);
    const id = box.dataset.chat;
    const ask = box.dataset.chatKind === 'question';
    Promise.all([importChat(doc), ask ? history(id, currentFetch()) : []]).then(([{ mountChat }, past]) => {
      if (!box.isConnected || open.get(box) !== null) return;
      box.textContent = '';
      const failed = ask && !('readonly' in box.dataset) ? failedOf(past) : null;
      const headers = token() ? { authorization: `Bearer ${token()}` } : {};
      const host = box;
      let bar = null;
      if (failed) {
        // The history ends in a message whose reply failed: say so, and send it again from here (the chat's own Try again only knows a failure of this visit).
        host.textContent = '';
        const inner = doc.createElement('div'); bar = doc.createElement('div');
        bar.className = 'qchat-fail'; bar.setAttribute('role', 'alert');
        bar.innerHTML = `<span>The reply failed.</span>${button('', 'data-qchat-retry', 'Send again')}`;
        host.append(inner, bar);
        bar.querySelector('button').addEventListener('click', async ev => {
          ev.target.disabled = true;
          const r = await currentFetch()(`${base()}${questionChatRoute(id).path}`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ retry: failed.id }) }).catch(() => null);
          if (r?.ok) { open.get(box)?.(); open.delete(box); mountChats(root, { doc, importChat }); } else { ev.target.disabled = false; bar.firstChild.textContent = 'The reply failed again. Send it again.'; }
        });
      }
      const el = failed ? host.firstChild : box;
      open.set(box, mountChat(el, { outcome: { id, title: box.dataset.title ?? id }, api: `${base()}${(ask ? questionChatRoute : chatRoute)(id).path}`,
        headers, fetch: ask ? questionFetch(currentFetch(), { failed: failed?.id ?? null }) : currentFetch(),
        ...(ask ? { ...QUESTION_WORDS, messages: uiMessages(past), readOnly: 'readonly' in box.dataset } : {}) }));
    }).catch(() => { lib = undefined; open.set(box, () => {}); box.innerHTML = '<p class="chat-wait" role="alert">The chat could not load. Open the tab again to retry.</p>'; });
  }
}
