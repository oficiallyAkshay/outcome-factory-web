// A step met by his pick: the pick in full first, then the question and the options not picked. A record, never a control.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { pickOf } from '../web/model/pick.js';
import { pickPanelHtml, popPlace } from '../web/card/pick-panel.js';

// Invented: a garden sign. One round per kind of option.
const AT = 1_700_000_000_000, P = n => `data:image/png;base64,${n}`;
const detail = (round, body, answer) => ({ entries: [
  { kind: 'question', round, at: AT - 1000, body },
  { kind: 'answer', round, at: AT, body: answer },
] });
const read = (round, body, answer) => pickOf({ ticket: 'T-7', round, at: AT }, detail(round, body, answer));
const NAMES = { text: 'Which name goes on the `gate` sign?', choices: [
  { label: 'Fern (suggested)', description: 'Short and easy to say' },
  { label: 'Moss', description: 'Quiet and green' },
  { label: 'Ivy', description: 'Climbs the wall' },
  { label: 'Something else', description: 'Type the name' }] };

test('the pick is the headline with when, suggested and its round, then its words; the others are names with a preview', () => {
  const p = read(23, NAMES, { choice: 'Fern (suggested)', text: 'Paint it white.' });
  assert.equal(p.choice, 'Fern');
  assert.equal(p.text, 'Short and easy to say');
  assert.equal(p.note, 'Paint it white.');
  assert.equal(p.suggested, true);
  assert.equal(p.round, 23);
  assert.equal(p.question, 'Which name goes on the gate sign?');
  assert.deepEqual(p.options.map(o => [o.label, o.picked, o.kind]), [['Fern', true, 'text'], ['Moss', false, 'text'], ['Ivy', false, 'text']]);
  const html = pickPanelHtml(p);
  assert.match(html, /<span class="lx-big ok"><b>Fern<\/b><\/span><span class="lx-meta"><span>You picked it <span class="tm" data-since="1700000000000" data-mode="sago"><\/span><\/span><span>Suggested<\/span><span>Round 23<\/span><\/span>/);
  assert.match(html, /Short and easy to say.*Your note: Paint it white\..*Which name goes on the gate sign\?.*<span class="lx-pk-list text" role="list" aria-label="Not picked">/);
  assert.equal((html.match(/role="listitem" tabindex="0"/g) ?? []).length, 2);
  assert.match(html, /role="tooltip" id="lx-pk-T-7-23-0"><span class="lx-pk-text">Quiet and green/);
  assert.equal(html, pickPanelHtml(p), 'the same html every time');
});

test('nothing in the panel answers: no button, no input, no data-act; the box to type in shows only when it was the pick', () => {
  const html = pickPanelHtml(read(1, NAMES, { choice: 'Moss', text: '' }));
  assert.doesNotMatch(html, /<button|<input|<textarea|data-act|data-pick|Something else/);
  assert.doesNotMatch(html, /Round|Suggested/);
  assert.equal(read(1, NAMES, { choice: 'Something else', text: 'Call it Reed' }).choice, 'Something else');
  const written = read(1, NAMES, { choice: null, text: 'Call it Reed' });
  assert.deepEqual([written.choice, written.text, written.note], ['Your own answer', 'Call it Reed', '']);
});

test('every word from a question is escaped', () => {
  const bad = '<img src=x onerror=1>"';
  const html = pickPanelHtml(read(2, { text: bad, choices: [{ label: `A${bad}`, description: bad }, { label: `B${bad}`, rows: [[bad, bad], ['k', 'v']] }] }, { choice: `A${bad}`, text: bad }));
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&lt;img src=x onerror=1&gt;&quot;/);
});

test('pictures are 16:9 cards, a video has a play mark and its length, the pick shows its picture', () => {
  const body = { text: 'Which sign?', attachments: [{ hash: 'c'.repeat(64), name: 'walk.mp4', type: 'video/mp4' }], choices: [
    { label: 'Oak', description: 'Carved', image: P('AA') },
    { label: 'Tin', description: 'Painted', image: P('BB') },
    { label: 'Walk', description: 'A short film', video: 'walk.mp4', length: 24 }] };
  const p = read(1, body, { choice: 'Oak', text: '' });
  assert.deepEqual(p.options.map(o => o.kind), ['image', 'image', 'video']);
  assert.equal(p.options[2].video, `/api/blobs/${'c'.repeat(64)}`);
  const html = pickPanelHtml(p);
  assert.match(html, /<span class="lx-pk-own"><span class="lx-pk-pic"><img src="data:image\/png;base64,AA" alt="Oak">/);
  assert.match(html, /<span class="lx-pk-thumb" aria-hidden="true"><img src="data:image\/png;base64,BB" alt="">/);
  assert.match(html, /class="lx-pk-play".*?<span class="lx-pk-len">0:24<\/span>/);
});

test('a document is a small tall page; a list is key above value', () => {
  const docs = { text: 'Which note?', choices: [{ label: 'Long', description: 'All of it', document: 'long.md' }, { label: 'Brief', description: 'Steps first', document: 'brief.md' }] };
  const d = pickPanelHtml(read(1, docs, { choice: 'Brief', text: '' }));
  assert.match(d, /<span class="lx-pk-own lx-pk-doc"><span class="lx-pk-page"><span>Brief<\/span>/);
  assert.match(d, /<span class="lx-pk-list doc one"[^>]*>.*<span class="lx-pk-thumb" aria-hidden="true"><span class="lx-pk-page">/);
  const lists = { text: 'Send it?', choices: [{ label: 'Yes', description: 'Sent: Mondays\nHolds: open items' }, { label: 'No', description: 'Sent: Nothing\nLook: the home screen' }] };
  const l = pickPanelHtml(read(1, lists, { choice: 'Yes', text: '' }));
  assert.match(l, /<span class="lx-pk-own"><span class="lx-pk-rows"><span><span>Sent<\/span><span>Mondays<\/span><\/span>/);
  assert.match(l, /lx-pk-list list one/);
  assert.doesNotMatch(l, /lx-pk-why/);
});

test('a pick of several names them all, and a round with no answer is no pick', () => {
  const p = read(3, { ...NAMES, multi: true }, { choice: null, text: 'Moss, Ivy\nBoth, please' });
  assert.deepEqual([p.choice, p.note], ['Moss, Ivy', 'Both, please']);
  assert.equal(pickOf({ ticket: 'T-7', round: 2, at: AT }, detail(1, NAMES, { choice: 'Moss' })), null);
  assert.equal(pickOf(null, null), null);
  assert.equal(pickOf({ ticket: 'T-7', round: 1, at: AT }, undefined), null);
  assert.equal(pickPanelHtml(null), '');
});

test('the preview goes beside the panel, right then left, else under the row or over it', () => {
  const view = { width: 1200, height: 800 }, h = () => 200;
  const at = (panel, row, v = view) => popPlace({ panel, wrap: { left: panel.left, width: panel.right - panel.left }, row, view: v }, h);
  assert.deepEqual(at({ left: 100, right: 460 }, { top: 700, bottom: 720 }), { width: 320, left: 468, top: 592 });
  assert.deepEqual(at({ left: 800, right: 1160 }, { top: 100, bottom: 120 }), { width: 320, left: 472, top: 100 });
  const narrow = { width: 400, height: 800 };
  assert.deepEqual(at({ left: 20, right: 380 }, { top: 100, bottom: 120 }, narrow), { width: 320, left: 34, top: 124 });
  assert.equal(at({ left: 20, right: 380 }, { top: 700, bottom: 720 }, narrow).top, 496);
});

test('the sheet keeps every text at 12 px or more, cuts nothing, and holds its own preview rule', () => {
  const css = readFileSync(new URL('../web/pick-panel.css', import.meta.url), 'utf8');
  for (const m of css.matchAll(/font-size:(\d+)px/g)) assert.ok(Number(m[1]) >= 12, m[0]);
  assert.doesNotMatch(css, /ellipsis|line-clamp/);
  assert.match(css, /\.lx-pk-row:hover > \.lx-pk-pop, \.lx-pk-row:focus-visible > \.lx-pk-pop \{ display:block \}/);
  const { document } = makeDom(`<div>${pickPanelHtml(read(1, NAMES, { choice: 'Fern (suggested)', text: '' }))}</div>`);
  assert.equal(document.querySelectorAll('.lx-pk-row .lx-pk-pop').length, 2);
});
