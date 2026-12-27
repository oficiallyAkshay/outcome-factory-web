// The ticket sheet draws Start preview on an open question round that carries a preview, through the shared previewHtml.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sheetHtml } from '../web/views/sheet.js';

const d = (answered, preview) => ({ id: 'X-1', title: 'Pick', stage: 'waiting', entries: [
  { kind: 'question', round: 1, at: 1, body: { text: 'Which look?', ...(preview ? { preview } : {}) } },
  ...(answered ? [{ kind: 'answer', round: 1, at: 2, body: { text: 'A' } }] : []),
] });
const draw = (x, preview = {}) => sheetHtml(x, { now: 10, ctx: {}, preview });

test('an open round with a preview shows Start preview, Open and Stop by state', () => {
  assert.match(draw(d(false, { state: 'idle' })), /data-act="previewstart" data-id="X-1"[^>]*>Start preview/);
  assert.match(draw(d(false, { state: 'ready', url: 'https://p.example/x' })), /data-open-preview[^>]*>Open[\s\S]*data-act="previewstop"/);
  assert.match(draw(d(false, { state: 'idle' }), { 'X-1': { busy: 'starting' } }), /Starting preview/);
});
test('no preview, or an answered round, shows no preview control', () => {
  assert.doesNotMatch(draw(d(false, null)), /data-preview/);
  assert.doesNotMatch(draw(d(true, { state: 'idle' })), /data-preview/);
});
