// The one chat panel's model: pure. A panel is for an object (its kind and id) and reads the rest from that kind's contract; nothing
// here names a proof or a question. One store holds each object's chat by its key, so a reply on its way belongs to the object that
// asked, whatever the panel shows by then.

export const PANEL_VERSION = 1;

// A contract is { routes: { history, send, press, act }, words, closed? } or a function of the id that gives one.
const contracts = new Map();
export const registerContract = (kind, c) => { contracts.set(kind, c); };
export const contractOf = (kind, id) => {
  const c = contracts.get(kind);
  return !c ? null : typeof c === 'function' ? c(id) : c;
};
export const keyOf = (kind, id) => `${kind}:${id}`;

// The eight states of the design: never asked, asked before, reading, replying (with Stop), failed (with Try again), an action that
// waits for a press, an action done, closed.
export const STATES = ['never', 'before', 'reading', 'replying', 'failed', 'action-wait', 'action-done', 'closed'];
export function stateOf(chat = {}) {
  if (chat.closed) return 'closed';
  if (chat.phase === 'reading' || chat.phase === 'replying' || chat.phase === 'failed') return chat.phase;
  const msgs = chat.messages ?? [], last = msgs.at(-1);
  if (last?.action) return last.action.done ? 'action-done' : 'action-wait';
  return msgs.length ? 'before' : 'never';
}

export const newChat = () => ({ messages: [], draft: '', phase: 'idle', error: '', closed: false, loaded: false });

export function makeStore() {
  const chats = new Map();
  return { get: (kind, id) => { const k = keyOf(kind, id); if (!chats.has(k)) chats.set(k, newChat()); return chats.get(k); } };
}

// The press log: a start and an end for every kind, with the object's kind and id and the panel's version.
export function makePresses() {
  const list = [];
  return {
    start(kind, id, at = Date.now()) { const p = { kind, id, version: PANEL_VERSION, start: at, end: null }; list.push(p); return p; },
    end(kind, id, at = Date.now(), extra = {}) { const p = [...list].reverse().find(x => x.kind === kind && x.id === id && x.end === null); if (p) Object.assign(p, extra, { end: at }); return p ?? null; },
    list: () => list.map(p => ({ ...p })),
  };
}
