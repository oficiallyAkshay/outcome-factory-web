// A reader for the AI SDK UI message stream (protocol v1), the format of POST /api/planner/stream.
// The page has no build step, so it reads the protocol itself instead of vendoring the `ai` package; the messages it
// builds have the AI SDK's UIMessage shape ({ id, role, parts }), so a later move to the SDK's Chat class keeps them.

let n = 0;
export const userMsg = text => ({ id: `u${Date.now().toString(36)}${n++}`, role: 'user', parts: [{ type: 'text', text }] });

// Server-sent events: the data of each whole event, and the unfinished tail to keep for the next read.
export function sseData(buf) {
  const blocks = buf.split(/\r?\n\r?\n/);
  const rest = blocks.pop();
  const events = blocks.map(b => b.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).replace(/^ /, '')).join('\n')).filter(Boolean);
  return { events, rest };
}

// Apply one chunk to the assistant message. Pure: returns a new message.
export function applyChunk(m, c) {
  const parts = [...m.parts];
  const last = parts.at(-1);
  switch (c?.type) {
    case 'start': return { ...m, id: c.messageId ?? m.id };
    case 'text-start': parts.push({ type: 'text', text: '', state: 'streaming' }); break;
    case 'text-delta':
      if (last?.type === 'text') parts[parts.length - 1] = { ...last, text: last.text + (c.delta ?? '') };
      else parts.push({ type: 'text', text: c.delta ?? '', state: 'streaming' });
      break;
    case 'text-end': if (last?.type === 'text') parts[parts.length - 1] = { ...last, state: 'done' }; break;
    case 'tool-input-available': parts.push({ type: `tool-${c.toolName}`, toolCallId: c.toolCallId, state: 'input-available', input: c.input ?? {} }); break;
    case 'tool-output-available': {
      const i = parts.findIndex(p => p.toolCallId === c.toolCallId);
      if (i >= 0) parts[i] = { ...parts[i], state: 'output-available', output: c.output };
      break;
    }
    case 'error': return { ...m, error: String(c.errorText ?? 'the planner failed') };
    default: return m; // start-step, finish-step, finish, and any chunk this page does not draw
  }
  return { ...m, parts };
}

const parts = msgs => msgs.flatMap(m => (m.role === 'assistant' ? m.parts : []));
// The question that waits for an answer: the last tool part of the last assistant message, when it is a question.
export function openAsk(msgs) {
  const m = [...msgs].reverse().find(x => x.role === 'assistant' && x.parts.some(p => p.toolCallId));
  const p = m?.parts.filter(x => x.toolCallId).at(-1);
  return p?.type === 'tool-askQuestion' && p.state === 'input-available' ? p : null;
}
export const proposal = msgs => parts(msgs).filter(p => p.type === 'tool-proposeOutcome').at(-1) ?? null;
// Answer a question: its tool part gets the output, as the SDK's addToolResult would.
export const answer = (msgs, id, text) => msgs.map(m => (m.parts.some(p => p.toolCallId === id)
  ? { ...m, parts: m.parts.map(p => (p.toolCallId === id ? { ...p, state: 'output-available', output: { answer: text } } : p)) } : m));

// An engine with only POST /api/planner (JSON): the same message shape. A plan makes a proposal; else the reply is a
// question with the suggestions as its choices.
export function fromJsonPlan(r, id) {
  if (r.plan?.length) return { id, role: 'assistant', parts: [{ type: 'text', text: r.reply ?? '', state: 'done' },
    { type: 'tool-proposeOutcome', toolCallId: `${id}-p`, state: 'input-available', input: { title: r.title ?? '', lines: r.lines ?? [], plan: r.plan } }] };
  return { id, role: 'assistant', parts: [{ type: 'tool-askQuestion', toolCallId: `${id}-q`, state: 'input-available', input: { question: r.reply ?? '', choices: r.suggestions ?? [] } }] };
}

// Read a stream response: calls onMessage with each new state of the assistant message. Resolves to the last state.
export async function readStream(res, onMessage) {
  let m = { id: null, role: 'assistant', parts: [] }, buf = '';
  const reader = res.body.getReader(), dec = new TextDecoder();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const { events, rest } = sseData(buf + dec.decode(value, { stream: true }));
    buf = rest;
    for (const d of events) { if (d === '[DONE]') continue; try { m = applyChunk(m, JSON.parse(d)); } catch {} }
    onMessage(m);
  }
  return m;
}
