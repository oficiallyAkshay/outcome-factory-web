// An outcome card's notches are big handles at every zoom, and a drag from one draws a line with no mode turned on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { apply } from '../web/graph/camera.js';
import { attachInput } from '../web/graph/input.js';

const css = readFileSync(new URL('../web/card.css', import.meta.url), 'utf8');
const rule = sel => css.split('\n').find(l => l.startsWith(`${sel} {`)) ?? '';
const prop = (r, p) => r.match(new RegExp(`(?:^|[{;\\s])${p}:([^;}]+)`))?.[1].trim();
// What the browser does with the notch's scale: calc(a / b / var(--gk, 1)) at zoom k.
const scaleAt = (expr, k) => expr.match(/^calc\((.+)\)$/)[1].split('/').map(s => s.trim()).reduce((acc, s, i) => { const v = s.startsWith('var(--gk') ? k : Number(s); return i ? acc / v : v; }, 0);

test('the camera gives the canvas its zoom, so a notch can undo it', () => {
  const set = {};
  const cam = { box: { style: {}, classList: { toggle() {} } }, st: { view: { x: 0, y: 0, k: 0.27 } }, world: { style: { setProperty: (n, v) => { set[n] = v; } } }, vw: { style: {} }, zoom: null, pinH: [], ms: 0.1, bb: { x0: 0, y0: 0 }, W: 1000, H: 800 };
  apply(cam);
  assert.equal(set['--gk'], 0.27);
});

test('an outcome card shows both notches at 14px on screen at the fitted view and at 100%, and grows the hovered one', () => {
  const base = rule('.gn.ocn > .port'), hot = rule('.gn.ocn > .port:hover, .linking .gn.ocn > .port.hot');
  assert.equal(prop(base, 'width'), '14px'); assert.equal(prop(base, 'height'), '14px');
  // Above the card, so the half of each notch over the card still takes the drag (the in notch sits before the card in the DOM).
  assert.equal(prop(base, 'z-index'), 'var(--z-raised)');
  for (const k of [0.25, 1]) {
    assert.equal(Math.round(14 * scaleAt(prop(base, 'scale'), k) * k), 14, `notch at ${k * 100}%`);
    assert.equal(Math.round(14 * scaleAt(prop(hot, 'scale'), k) * k), 20, `hovered notch at ${k * 100}%`);
  }
  // Both notches are centred on the card's edge, where the wires end.
  assert.match(css, /\.gn\.ocn > \.port\.in \{ left:-7px \}/); assert.match(css, /\.gn\.ocn > \.port\.out \{ right:-7px \}/);
});

test('a drag from a notch to another card draws the line at the fitted view, with no mode turned on', () => {
  const L = {}, links = [];
  const box = { classList: { add() {}, remove() {}, toggle() {} }, dataset: {}, addEventListener: (t, f) => (L[t] ??= []).push(f), removeEventListener: (t, f) => { L[t] = L[t].filter(x => x !== f); }, getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture() {}, querySelectorAll: () => [] };
  // As in a browser: a listener that stops the event keeps the canvas's later listeners from seeing it (Link stops the pan).
  const fire = (t, e) => { let stop = false; const ev = { button: 0, clientX: 0, clientY: 0, preventDefault() {}, stopPropagation: () => { stop = true; }, ...e }; for (const f of [...(L[t] ?? [])]) { if (stop) break; f(ev); } };
  const a = { id: 'A', kind: 'ticket', key: 'OSS-1' }, b = { id: 'B', kind: 'ticket', key: 'OSS-2' };
  const card = id => ({ dataset: { id }, classList: { add() {}, remove() {} }, closest: s => (s.startsWith('.gn') ? card(id) : null), querySelector: () => null });
  const port = { classList: { contains: c => c === 'out' }, closest: s => (s === '.gn .port' ? port : s === '.gn' ? card('A') : null) };
  box._g = { cam: { st: { view: { x: 40, y: 30, k: 0.25 } } }, arr: { on: false }, pos: new Map(), svg: { append() {} }, byId: new Map([['A', a], ['B', b]]), cb: { onLink: l => links.push(l) }, portAt: () => [0, 0], light() {}, picked: () => null };
  const doc = globalThis.document;
  globalThis.document = { createElementNS: () => ({ setAttribute() {}, remove() {} }), elementsFromPoint: () => [card('B')] };
  try {
    attachInput(box);
    fire('pointerdown', { target: port });
    fire('pointermove', { clientX: 300, clientY: 40 });
    fire('pointerup', {});
  } finally { globalThis.document = doc; }
  assert.deepEqual(links, [{ blocker: a, blocked: b }]);
});
