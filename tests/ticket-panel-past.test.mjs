// A ticket's panel shows its past: every question, choice, answer, picture and file, with no open question.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sheetHtml } from '../web/views/sheet.js';

const A = h => ({ hash: h.repeat(64).slice(0, 64), name: `${h}.png`, type: 'image/png' });
const d = {
  id: 'T-1', title: 'Done ticket', stage: 'done', entries: [
    { kind: 'question', round: 1, at: 1, body: { text: 'Which look?', choices: [{ label: 'Light', images: [{ src: A('a').hash, label: 'Light pic' }] }, 'Dark'], attachments: [A('b')] } },
    { kind: 'answer', round: 1, at: 2, body: { text: 'Light' } },
    { kind: 'question', round: 2, at: 3, body: { text: 'Ship it?', choices: ['Yes', 'No'], attachments: [A('c'), { hash: 'd'.repeat(64), name: 'notes.txt', type: 'text/plain' }] } },
    { kind: 'answer', round: 2, at: 4, body: { text: 'Yes' } },
    { kind: 'attachment', at: 5, body: A('e') },
  ],
};

test('a done ticket with two answered questions shows both, both answers and every picture', () => {
  const html = sheetHtml(d, { now: 10, ctx: { byId: {} }, api: 'http://x' });
  for (const t of ['Which look?', 'Ship it?', '“Light”', '“Yes”']) assert.ok(html.includes(t), t);
  assert.ok(!/Open<\/span>/.test(html));
  for (const h of ['a', 'b', 'c', 'e']) assert.ok(html.includes(`/api/blobs/${h.repeat(64)}`), h);
  assert.ok(html.includes('notes.txt'));
  assert.equal((html.match(/class="oimg"/g) ?? []).length, 4);
});

test('the open question comes first', () => {
  const e = [...d.entries, { kind: 'question', round: 3, at: 6, body: { text: 'Open one?' } }];
  const html = sheetHtml({ ...d, entries: e }, { now: 10, ctx: { byId: {} }, api: '' });
  assert.ok(html.indexOf('Open one?') < html.indexOf('Which look?'));
});

test('an answer with no words shows no empty quotes', () => {
  const e = [{ kind: 'question', round: 1, at: 1, body: { text: 'Pick?', choices: ['A', 'B'] } }, { kind: 'answer', round: 1, at: 2, body: { text: '', choice: 0 } }];
  const html = sheetHtml({ ...d, entries: e }, { now: 10, ctx: { byId: {} }, api: '' });
  assert.ok(!html.includes('“”'));
});

test('a done ticket has no why box, and a history row with no words is left out', () => {
  const e = [{ kind: 'instruction', at: 1, body: {} }, { kind: 'status', at: 2, body: {} }, { kind: 'stage', at: 3, body: { stage: 'done' } }];
  const html = sheetHtml({ ...d, entries: e }, { now: 10, ctx: { byId: {} }, api: '', why: { tone: 'neutral', text: 'x' } });
  assert.ok(!html.includes('Why it is not moving'));
  assert.ok(!/>Instruction</.test(html) && !/>Status</.test(html));
});
