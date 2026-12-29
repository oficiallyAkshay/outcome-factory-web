// Edit layout: the stripped tools, the Grid and Snake presets, and the frame controls that show only on the clicked frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import { graphHtml } from '../web/views/graph-chrome.js';
import { userFrameHtml } from '../web/graph/render.js';
import { presetLayout, flowRows, fitOf, PAD } from '../web/model/frames.js';

const data = { nodes: [{ id: 'o:A', key: 'A', kind: 'outcome', stage: 'running', title: 'A' }], links: [], streams: [], lanes: null };
const page = (on, extra = {}) => graphHtml(data, { ws: 'w', arrange: { scope: 's', on, has: true, framing: true }, nums: true, meters: true, hideDone: false, ...extra });
const words = h => h.replace(/<[^>]+>/g, '|').split('|').map(x => x.trim()).filter(Boolean);

test('while Edit layout is on no meter, switch, Stop sign or Find shows, and each is back when it ends', () => {
  const on = page(true), off = page(false);
  for (const w of ['Hide done', 'Order numbers', 'Meters', 'Stop sign', 'Find']) { assert.ok(words(off).some(x => x.startsWith(w)), `${w} shows off the mode`); assert.ok(!words(on).some(x => x.startsWith(w)), `${w} is hidden in the mode`); }
  assert.doesNotMatch(on, /id="meters"|g-find/);
  assert.match(off, /id="meters"/);
  for (const w of ['Save layout', 'Reset layout', 'Grid', 'Snake', 'Frame', 'Fit']) assert.ok(words(on).some(x => x.startsWith(w)), `${w} shows in the mode`);
  assert.doesNotMatch(on + off, /Move cards|Drag a card/);
  assert.match(on, /role="status">Edit layout is on</);
});

const box = (x, y, w = 630, h = 100) => ({ x, y, w, h });
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const boxes = () => new Map([['o:A', box(0, 0)], ['o:B', box(700, 40)], ['o:C', box(700, 400)], ['o:D', box(1300, 900)], ['o:E', box(40, 1400)]]);
const order = ['o:A', 'o:B', 'o:C', 'o:D', 'o:E'];
const place = (r, b) => new Map([...b].map(([k, v]) => [k, r.spots[k] ? { ...v, x: r.spots[k][0], y: r.spots[k][1] } : v]));

test('Grid runs left to right then down; Snake runs every second row right to left; no overlap, order kept', () => {
  const g = presetLayout('grid', { order, boxes: boxes(), frames: [] }), s = presetLayout('snake', { order, boxes: boxes(), frames: [] });
  assert.ok(g.spots['o:A'][0] < g.spots['o:B'][0] && g.spots['o:A'][1] === g.spots['o:B'][1], 'row one left to right');
  assert.ok(g.spots['o:D'][1] > g.spots['o:A'][1] && g.spots['o:D'][0] === g.spots['o:A'][0], 'row two starts at the left');
  assert.ok(s.spots['o:D'][0] > s.spots['o:E'][0], 'in Snake row two runs right to left');
  for (const r of [g, s]) { const m = [...place(r, boxes()).values()]; for (const a of m) for (const b of m) if (a !== b) assert.ok(!overlap(a, b)); }
});

test('with cards selected a preset moves only those cards', () => {
  const r = presetLayout('grid', { order, boxes: boxes(), frames: [], selected: ['o:A', 'o:B'] });
  assert.deepEqual(Object.keys(r.spots).sort(), ['o:A', 'o:B']);
  const m = [...place(r, boxes()).values()]; for (const a of m) for (const b of m) if (a !== b) assert.ok(!overlap(a, b));
});

test('cards stay in their frame, the frame fits them, and a whole-stream preset moves each frame as one block', () => {
  const b = boxes(), f = { id: 'f1', title: '', ...fitOf([b.get('o:B'), b.get('o:C')]), members: ['o:B', 'o:C'] };
  for (const kind of ['grid', 'snake']) for (const selected of [[], ['o:B']]) {
    const r = presetLayout(kind, { order, boxes: b, frames: [f], selected });
    assert.ok(!r.err, r.err); const fr = r.frames[0], at = place(r, b);
    for (const k of f.members) { const c = at.get(k); assert.ok(c.x >= fr.x + PAD && c.y >= fr.y + PAD && c.x + c.w <= fr.x + fr.w - PAD && c.y + c.h <= fr.y + fr.h - PAD, `${k} inside its fitted frame`); }
    for (const k of ['o:A', 'o:D', 'o:E']) assert.ok(!overlap(at.get(k), fr), `${k} clear of the frame`);
  }
});

test('the preset never asks for a new slot order', () => {
  const src = JSON.stringify(flowRows([{ id: 'a', w: 1, h: 1 }], 'grid'));
  assert.ok(src.includes('"a"'));
  assert.ok(!/keepOrder/.test(String(presetLayout)), 'the pure preset has no order edit');
});

test('S, M, L, XL and Remove frame are drawn only in the mode and show only on the clicked frame', () => {
  const f = { id: 'f', title: 'T', x: 0, y: 0, w: 100, h: 100, size: 'M' };
  assert.doesNotMatch(userFrameHtml(f, false, true), /gfr-x|tsz/, 'never outside the mode');
  assert.match(userFrameHtml(f, true, false), /gfr-x/); assert.doesNotMatch(userFrameHtml(f, true, false), /class="gfr picked/);
  assert.match(userFrameHtml(f, true, true), /class="gfr picked"/);
});
