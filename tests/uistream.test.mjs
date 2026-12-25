import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sseData, applyChunk, fromJsonPlan, answer, openAsk, proposal, userMsg } from '../web/uistream.js';

const chunks = [
  { type: 'start', messageId: 'm1' }, { type: 'start-step' },
  { type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: 'Got ' }, { type: 'text-delta', id: 't', delta: 'it.' }, { type: 'text-end', id: 't' },
  { type: 'tool-input-available', toolCallId: 'q1', toolName: 'askQuestion', input: { question: 'Who reads them?', choices: ['Customers', 'Finance'] } },
  { type: 'finish-step' }, { type: 'finish' },
];

test('the stream reader splits server-sent events into data lines and keeps a partial event for the next read', () => {
  const { events, rest } = sseData('data: {"type":"start"}\n\ndata: [DONE]\n\ndata: {"ty');
  assert.deepEqual(events, ['{"type":"start"}', '[DONE]']);
  assert.equal(rest, 'data: {"ty');
});

test('chunks build one UI message in the AI SDK shape: a text part and a tool part waiting for input', () => {
  const m = chunks.reduce(applyChunk, { id: null, role: 'assistant', parts: [] });
  assert.equal(m.id, 'm1');
  assert.deepEqual(m.parts[0], { type: 'text', text: 'Got it.', state: 'done' });
  assert.deepEqual(m.parts[1], { type: 'tool-askQuestion', toolCallId: 'q1', state: 'input-available', input: { question: 'Who reads them?', choices: ['Customers', 'Finance'] } });
  assert.equal(openAsk([m]).toolCallId, 'q1');
  const e = applyChunk(m, { type: 'error', errorText: 'the planner failed' });
  assert.equal(e.error, 'the planner failed');
});

test('an answer closes the open question; the newest proposal is the one shown', () => {
  const m = chunks.reduce(applyChunk, { id: null, role: 'assistant', parts: [] });
  const msgs = answer([userMsg('invoices'), m], 'q1', 'Customers');
  assert.equal(msgs[1].parts[1].state, 'output-available');
  assert.deepEqual(msgs[1].parts[1].output, { answer: 'Customers' });
  assert.equal(openAsk(msgs), null);
  const p = { id: 'm2', role: 'assistant', parts: [{ type: 'tool-proposeOutcome', toolCallId: 'p1', state: 'input-available', input: { title: 'T', lines: ['a'], plan: [] } }] };
  assert.equal(proposal([...msgs, p]).input.title, 'T');
  assert.equal(openAsk([...msgs, p]), null, 'a proposal is not a question');
});

test('an engine with only the old planner route: its reply becomes a question with the suggestions as choices, or a proposal when it sends a plan', () => {
  const q = fromJsonPlan({ reply: 'How fast?', suggestions: ['1 s', '2 s'] }, 'x');
  assert.deepEqual(q.parts.map(p => p.type), ['tool-askQuestion']);
  assert.deepEqual(q.parts[0].input, { question: 'How fast?', choices: ['1 s', '2 s'] });
  const p = fromJsonPlan({ reply: 'Here.', title: 'Fast', lines: ['loads in 1 s'], plan: [{ text: 'Measure', after: [] }] }, 'y');
  assert.deepEqual(p.parts.map(x => x.type), ['text', 'tool-proposeOutcome']);
  assert.deepEqual(p.parts[1].input.lines, ['loads in 1 s']);
});
