// The release note of Start preview: its picture is a drawn .svg (no raster, text at least 10 px) and its walkthrough
// target is the control the question really draws.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { previewHtml } from '../web/views/question.js';

const svg = readFileSync(new URL('../.github/notes/site-preview.svg', import.meta.url), 'utf8');

test('the note picture is a drawn svg of the Start preview button', () => {
  assert.match(svg, /^<svg /);
  assert.match(svg, />Start preview</);
  assert.doesNotMatch(svg, /<image|<script|<foreignObject/);
  const sizes = [...svg.matchAll(/font-size="(\d+(?:\.\d+)?)"/g)].map(m => Number(m[1]));
  assert.ok(sizes.length > 0 && sizes.every(s => s >= 10));
  assert.equal((svg.match(/#E0A458/g) ?? []).length, 1, 'one amber accent');
});

test('the walkthrough target matches the drawn Start preview button', () => {
  const a = { t: { id: 'P-1' }, q: { body: { preview: { state: 'idle' } } } };
  const html = previewHtml(a, { preview: {}, phone: false });
  assert.match(html, /data-act="previewstart"/);
  assert.match(html, />Start preview</);
});

test('the picture shows the Open and Stop controls the ready preview really draws', () => {
  const a = { t: { id: 'P-1' }, q: { body: { preview: { state: 'ready', url: 'http://localhost:4100/' } } } };
  const html = previewHtml(a, { preview: {}, phone: false });
  assert.match(html, /data-open-preview/);
  assert.match(html, />Stop</);
  assert.match(svg, />Open ↗</);
  assert.match(svg, />Stop</);
});
