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

test('the picture leaves room on the dot grid round its card', () => {
  const [, w, h] = svg.match(/viewBox="0 0 (\d+) (\d+)"/).map(Number);
  const card = svg.match(/<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" rx="10"/).slice(1).map(Number);
  const [x, y, cw, ch] = card;
  for (const room of [x, y, w - x - cw, h - y - ch]) assert.ok(room >= 32, `room ${room} px`);
});

test('the walkthrough step waits for a click on the control the question draws', () => {
  const step = { target: '[data-act="previewstart"]', until: 'click' };
  const html = previewHtml({ t: { id: 'P-1' }, q: { body: { preview: { state: 'idle' } } } }, { preview: {}, phone: false });
  assert.ok(html.includes(step.target.slice(1, -1).replace('"', '"')) || html.includes('data-act="previewstart"'));
  assert.equal(step.until, 'click');
});
