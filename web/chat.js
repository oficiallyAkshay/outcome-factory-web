// The Chat tab's island. After each draw: a [data-chat] box with no chat gets a fresh one (the AI SDK chat in
// vendor/chat/chat.js, loaded on first use with its styles), and a chat whose box left the page is unmounted, so the next open
// is a new agent session. The engine answers POST /api/outcomes/:id/chat in the AI SDK's UI message stream format.
import { base, token, authedFetch } from './core/api.js';
import { uiMessages, failedOf, questionFetch } from './qchat-wire.js';
import { button } from './ui/parts.js';

// Every call of a question's chat goes through here: the engine's current token goes with it, even after the engine restarted.
export const chatFetch = authedFetch;
export const chatRoute = id => ({ method: 'POST', path: `/api/outcomes/${encodeURIComponent(id)}/chat` });
// A question's chat (views/question.js): one for the whole question, kept by the engine, so it reads the same on the Needs page, in the graph's
// box and after a new round opens. GET gives { messages }, POST sends one message to the read-only reply agent.
export const questionChatRoute = id => ({ method: 'POST', path: `/api/questions/${encodeURIComponent(id)}/chat`, history: `/api/questions/${encodeURIComponent(id)}/chat` });
const QUESTION_WORDS = { placeholder: 'Ask a question here. Write your answer in the answer field above.', emptyTitle: 'Nothing asked yet',
  emptyText: 'Ask about the question, its options or the file it holds. The reply comes from a separate agent that only reads.', reading: 'Reading the question' };
async function history(id, fetchFn) {
  const r = await fetchFn(`${base()}${questionChatRoute(id).history}`, { headers: {} });
  if (!r.ok) throw new Error(`history ${r.status}`);
  const j = await r.json();
  return Array.isArray(j?.messages) ? j.messages : [];
}
const open = new Map(); // box -> { key, off, dead, sent } of the chat mounted in it
let lib;
const load = (doc) => (lib ??= (() => {
  const css = Object.assign(doc.createElement('link'), { rel: 'stylesheet', href: new URL('./vendor/chat/chat.css', import.meta.url).href });
  doc.head.append(css);
  return import('./vendor/chat/chat.js');
})());
const HISTORY_MS = 10000; // a history read with no answer after this long is reported on the pane, with Read again

// Each press of the chat button is reported to the engine: a start at the press, an end when the field takes text. An engine that lacks
// the route answers 404, 405 or 501: nothing more is reported to it.
export const questionPressRoute = id => ({ method: 'POST', path: `/api/questions/${encodeURIComponent(id)}/chat/press` });
let reportOff = false;
const report = (id, event, extra = {}) => {
  if (reportOff) return;
  const headers = { 'content-type': 'application/json', ...(token() ? { authorization: `Bearer ${token()}` } : {}) };
  Promise.resolve().then(() => chatFetch(`${base()}${questionPressRoute(id).path}`, { method: 'POST', headers, body: JSON.stringify({ event, ...extra }) }))
    .then(r => { if (r && [404, 405, 501].includes(r.status)) reportOff = true; }).catch(() => {});
};
const pressed = new Map(); // question id -> true while its press waits for its field

// The question's chat pane is anchored to the right of the screen. The open pane is named on <body data-qchat> (so a redraw keeps it open
// and the pane never covers the page until asked); the button and its Close toggle it. Only the pane is shown: the draft stays in the form.
// The pane is a manual popover: it sits in the browser's top layer, where a transformed ancestor (the graph canvas) cannot move or clip it.
// A browser without popovers keeps the fixed position the style gives it.
const shown = x => { try { return x.matches(':popover-open'); } catch { return false; } };
function layer(x, on) { if (typeof x.showPopover !== 'function') return; if (on && !shown(x)) x.showPopover(); else if (!on && shown(x)) x.hidePopover(); }
let wired = null;
export const setQChat = (doc, id) => { if (id) doc.body.dataset.qchat = id; else delete doc.body.dataset.qchat;
  for (const x of doc.querySelectorAll('[data-qchat-pane]')) { const on = x.dataset.qchatPane === id; x.toggleAttribute('data-open', on); layer(x, on); }
  for (const b of doc.querySelectorAll('[data-qchat-open]')) b.setAttribute('aria-expanded', String(b.dataset.qchatOpen === id)); };
function wire(doc) {
  if (wired === doc) return; wired = doc;
  doc.addEventListener('click', e => {
    const o = e.target.closest?.('[data-qchat-open]'), c = e.target.closest?.('[data-qchat-close]');
    if (o) { const opening = doc.body.dataset.qchat !== o.dataset.qchatOpen; setQChat(doc, opening ? o.dataset.qchatOpen : ''); if (opening) { pressed.set(o.dataset.qchatOpen, true); report(o.dataset.qchatOpen, 'start'); fieldReady(doc, o.dataset.qchatOpen); } } else if (c) setQChat(doc, '');
  });
  doc.addEventListener('keydown', e => { if (e.key === 'Escape' && doc.body.dataset.qchat && e.target.closest?.('[data-qchat-pane]')) setQChat(doc, ''); });
}
// The press ends when the box of its question holds a field that takes text (or, for a closed question, its note): it looks a few times.
function fieldReady(doc, id, tries = 0) {
  if (!pressed.has(id)) return;
  const box = [...doc.querySelectorAll('[data-chat]')].find(b => b.dataset.chat === id);
  const done = box?.querySelector('textarea') || (box && 'readonly' in box.dataset && open.get(box) && !open.get(box).loading);
  if (done || tries >= 60) { pressed.delete(id); report(id, 'end', { ready: !!done }); return; }
  setTimeout(() => fieldReady(doc, id, tries + 1), 50);
}
const boxKey = box => `${box.dataset.chat}|${'readonly' in box.dataset ? 'ro' : 'rw'}`;

export function mountChats(root, { doc = globalThis.document, importChat = load, historyMs = HISTORY_MS } = {}) {
  if (doc?.body) { wire(doc); setQChat(doc, doc.body.dataset.qchat && doc.querySelector(`[data-qchat-pane="${doc.body.dataset.qchat}"]`) ? doc.body.dataset.qchat : ''); }
  for (const [box, e] of open) if (!box.isConnected) { e.dead = true; e.off?.(); open.delete(box); }
  for (const box of root.querySelectorAll('[data-chat]')) {
    const key = boxKey(box), had = open.get(box);
    if (had?.key === key) continue;
    // A chat belongs to its question and its state: a box given to another question, or one that opened or closed, gets a new chat.
    if (had) { had.dead = true; had.off?.(); open.delete(box); }
    const e = { key, off: null, dead: false, sent: false, loading: true };
    open.set(box, e);
    const id = box.dataset.chat, ask = box.dataset.chatKind === 'question', readOnly = 'readonly' in box.dataset;
    const headers = token() ? { authorization: `Bearer ${token()}` } : {};
    box.textContent = '';
    const status = doc.createElement('div'), inner = doc.createElement('div');
    inner.className = 'qchat-inner'; box.append(inner, status);
    const say = (html) => { status.innerHTML = html; };
    const mountWith = (mod, past, words) => {
      e.off?.();
      const saved = inner.querySelector('textarea')?.value ?? '';
      inner.textContent = '';
      const baseFetch = chatFetch;
      const guard = async (url, init) => { if (e.dead) throw new DOMException('The chat moved to another question', 'AbortError'); if (String(init?.method ?? 'GET').toUpperCase() === 'POST') e.sent = true; return baseFetch(url, init); };
      const failed = ask && !readOnly ? failedOf(past) : null;
      e.off = mod.mountChat(inner, { outcome: { id, title: box.dataset.title ?? id }, api: `${base()}${(ask ? questionChatRoute : chatRoute)(id).path}`,
        headers, fetch: ask ? questionFetch(guard, { failed: failed?.id ?? null }) : guard,
        ...(ask ? { ...QUESTION_WORDS, ...words, messages: uiMessages(past), readOnly } : {}) });
      if (saved) setTimeout(() => { const t = inner.querySelector('textarea'); if (t && !t.value) { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(t), 'value')?.set?.call(t, saved); t.dispatchEvent(new doc.defaultView.Event('input', { bubbles: true })); } }, 0);
      say('');
      if (failed) {
        // The history ends in a message whose reply failed: say so, and send it again from here (the chat's own Try again only knows a failure of this visit).
        status.innerHTML = `<div class="qchat-fail" role="alert"><span>The reply failed.</span>${button('', 'data-qchat-retry', 'Send again')}</div>`;
        const btn = status.querySelector('button');
        btn.addEventListener('click', async ev => {
          ev.target.disabled = true;
          const r = await chatFetch(`${base()}${questionChatRoute(id).path}`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ retry: failed.id }) }).catch(() => null);
          if (r?.ok) { e.dead = true; e.off?.(); open.delete(box); mountChats(root, { doc, importChat, historyMs }); } else { ev.target.disabled = false; status.querySelector('span').textContent = 'The reply failed again. Send it again.'; }
        });
      }
    };
    importChat(doc).then(async mod => {
      if (e.dead || !box.isConnected) return;
      // The field shows at once; the earlier messages are marked as loading and added when the read returns.
      mountWith(mod, [], ask ? { emptyTitle: 'Loading the earlier messages', emptyText: '' } : {});
      if (!ask) { e.loading = false; return; }
      const read = async () => {
        say('');
        let timer;
        const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('no answer')), historyMs); });
        try {
          const past = await Promise.race([history(id, chatFetch), late]);
          clearTimeout(timer);
          if (e.dead) return;
          e.loading = false;
          // Words typed or sent while it loaded are kept: a chat that has sent already shows the history on its next open.
          if (!e.sent) mountWith(mod, past, {});
        } catch {
          clearTimeout(timer);
          if (e.dead) return;
          e.loading = false;
          say(`<div class="qchat-fail" role="alert"><span>The earlier messages did not load. You can still ask.</span>${button('', 'data-qchat-retry data-qchat-reread', 'Read again')}</div>`);
          status.querySelector('[data-qchat-reread]').addEventListener('click', () => read());
        }
      };
      await read();
    }).catch(() => { lib = undefined; e.dead = true; open.set(box, { ...e, off: () => {} }); box.innerHTML = '<p class="chat-wait" role="alert">The chat could not load. Open the tab again to retry.</p>'; });
  }
}
