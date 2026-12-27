// The question chat's wire: the engine keeps a question's chat as { id, from, text, status } and answers a send with JSON
// ({ messages }), while the vendored chat (vendor/chat/chat.js) reads AI SDK messages and a UI message stream. This file turns one into the other,
// so the chat shows the engine's history and a send, and a send again, reach the engine's route as it is.

// The engine's messages as AI SDK messages: the owner is the user, the reply agent the assistant.
export const uiMessages = list => (Array.isArray(list) ? list : []).filter(m => m && typeof m.text === 'string')
  .map(m => ({ id: String(m.id), role: m.from === 'owner' ? 'user' : 'assistant', parts: [{ type: 'text', text: m.text }] }));

// The owner message whose reply failed and has no newer owner message after it: the chat offers to send it again.
export const failedOf = list => {
  const all = Array.isArray(list) ? list : [];
  const last = [...all].reverse().find(m => m?.from === 'owner');
  return last?.status === 'failed' ? last : null;
};

const textOf = m => (m?.parts ?? []).filter(p => p?.type === 'text').map(p => p.text).join('');
const sse = chunks => `${chunks.map(c => `data: ${JSON.stringify(c)}\n\n`).join('')}data: [DONE]\n\n`;

// A fetch for the chat's transport: it sends the last user message as { text } (or a failed one again as { retry }), and gives the reply
// back as a UI message stream. An answer that is not 200 goes back as it came: its { error } is the words the chat shows. `failed` holds the
// id of the message the engine said failed, which "Try again" sends again.
export function questionFetch(fetchFn, { failed = null } = {}) {
  let again = failed;
  return async (url, init = {}) => {
    if (String(init.method ?? 'GET').toUpperCase() !== 'POST') return fetchFn(url, init);
    let b = {};
    try { b = JSON.parse(init.body ?? '{}'); } catch { /* an unreadable body sends no text */ }
    const last = [...(b.messages ?? [])].reverse().find(m => m?.role === 'user');
    const payload = b.trigger === 'regenerate-message' && again ? { retry: again } : { text: textOf(last) };
    const r = await fetchFn(url, { ...init, body: JSON.stringify(payload) });
    if (!r.ok) {
      try { const j = await r.clone().json(); if (typeof j?.id === 'string') again = j.id; } catch { /* no id: nothing to send again */ }
      return r;
    }
    again = null;
    const j = await r.json(), reply = [...(j.messages ?? [])].reverse().find(m => m?.from === 'agent');
    const id = String(reply?.id ?? `reply-${Date.now()}`);
    return new Response(sse([{ type: 'start', messageId: id }, { type: 'start-step' }, { type: 'text-start', id: `${id}-t` },
      { type: 'text-delta', id: `${id}-t`, delta: String(reply?.text ?? '') }, { type: 'text-end', id: `${id}-t` }, { type: 'finish-step' }, { type: 'finish' }]),
    { status: 200, headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' } });
  };
}
