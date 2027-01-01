// The contracts of the kinds that mount the one chat panel (chatpanel.js). A kind is a route and its words; the panel names none of them.
import { base, authedFetch } from './core/api.js';
import { savedFetch } from './core/saved.js';
import { registerContract } from './model/chatpanel.js';
import { panelLib } from './chatpanel.js';

const json = { 'content-type': 'application/json' };
// The engine's one chat route for any object: GET reads it (messages and the actions a reply may propose), POST sends (an AI SDK message
// stream). A press is two calls of /api/chat-presses; an action runs the route the engine's own contract names for it.
const pressIds = new Map();
function routed(kind, words = {}) {
  const url = id => `${base()}/api/chats/${kind}/${encodeURIComponent(id)}`;
  return id => ({
    words,
    history: async () => { const r = await authedFetch(url(id), { headers: {} }); if (!r.ok) throw new Error(`history ${r.status}`); const j = await r.json(); return Array.isArray(j?.messages) ? j.messages : []; },
    send: async ({ text, signal }) => {
      const r = await authedFetch(url(id), { method: 'POST', headers: json, body: JSON.stringify({ text }), signal });
      // An engine that answers in the AI SDK message stream is read part by part by the vendored parts; one that answers JSON is read whole.
      if (r.ok && String(r.headers?.get?.('content-type') ?? '').includes('text/event-stream')) return (await panelLib()).replyParts(r);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error ?? `The engine answered ${r.status}`);
      return [...(j.messages ?? [])].reverse().find(m => m?.from === 'agent')?.text ?? '';
    },
    act: async action => {
      const g = await authedFetch(url(id), { headers: {} });
      if (!g.ok) throw new Error(`The action failed (${g.status})`);
      const found = ((await g.json())?.acts ?? []).find(a => a.id === action.id);
      if (!found?.route) throw new Error('The action failed (this chat has no such action)');
      const [method, path] = found.route.split(' ');
      const body = method === 'GET' ? undefined : JSON.stringify({ ...(found.body ?? {}), ...(action.reason ? { reason: action.reason } : {}) });
      const r = await (method === 'GET' ? authedFetch : savedFetch)(`${base()}${path}`, { method, headers: json, body });
      if (!r.ok) throw new Error(`The action failed (${r.status})`);
    },
    press: async body => {
      const key = `${kind}:${id}`;
      if (body?.event === 'end') {
        const start = await pressIds.get(key); pressIds.delete(key);
        if (!start) return { ok: false, status: 0 };
        return savedFetch(`${base()}/api/chat-presses/${encodeURIComponent(start)}/end`, { method: 'POST', headers: json, body: JSON.stringify({ outcome: body.ready === false ? 'failed' : 'ready' }) });
      }
      const sent = savedFetch(`${base()}/api/chat-presses`, { method: 'POST', headers: json, body: JSON.stringify({ kind, id, place: body?.place ?? 'needs', version: body?.version }) });
      pressIds.set(key, sent.then(r => (r.ok ? r.json().then(j => j.id) : null), () => null));
      return sent;
    },
  });
}
// The kinds and the routes each one answers: the case list (tests/chat-cases/cases.mjs) is built from these, so a new one with no test shows at once.
export const CONTRACT_KINDS = ['question', 'proof'];
export const CONTRACT_ROUTES = ['history', 'send', 'act', 'press'];
let registered = false;
export const registerContracts = () => {
  if (registered) return; registered = true;
  registerContract('question', routed('question'));
  registerContract('proof', routed('proof', { neverText: 'Ask about this proof. The reply comes from a separate agent that only reads.' }));
};
