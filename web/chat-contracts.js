// The contracts of the kinds that mount the one chat panel (chatpanel.js). A kind is a route and its words; the panel names none of them.
import { base, authedFetch } from './core/api.js';
import { registerContract } from './model/chatpanel.js';
import { panelLib } from './chatpanel.js';

const json = { 'content-type': 'application/json' };
function routed(path, words = {}) {
  const url = id => `${base()}${path(id)}`;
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
    act: async action => { const r = await authedFetch(`${url(id)}/act`, { method: 'POST', headers: json, body: JSON.stringify({ action: action.id }) }); if (!r.ok) throw new Error(`The action failed (${r.status})`); },
    press: body => authedFetch(`${url(id)}/press`, { method: 'POST', headers: json, body: JSON.stringify(body) }),
  });
}
// The kinds and the routes each one answers: the case list (tests/chat-cases/cases.mjs) is built from these, so a new one with no test shows at once.
export const CONTRACT_KINDS = ['question', 'proof'];
export const CONTRACT_ROUTES = ['history', 'send', 'act', 'press'];
export const registerContracts = () => {
  registerContract('question', routed(id => `/api/questions/${encodeURIComponent(id)}/chat`, { never: 'Ask about this question', neverText: 'It reads the options and what each one changes.' }));
  registerContract('proof', routed(id => `/api/proofs/${encodeURIComponent(id)}/chat`, { neverText: 'Ask about this proof. The reply comes from a separate agent that only reads.' }));
};
