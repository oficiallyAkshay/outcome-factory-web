// Marks on the card: no role mark on a cell, no findings chip on a done ticket, one tip at a time and never over the row.
// Cells use the one alphabet (web/model/cells.js CELLS: d r a p q g x n, class c-<letter>); the card context comes in as ctx (tests/helpers/ctx.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { outcomes } from '../web/model/outcomes.js';
import { cardHtml } from '../web/card/view.js';
import { tipPlace } from '../web/card/hover.js';
import { cardModel, ctx, resetCtx } from './helpers/ctx.mjs';
import { ticketRow as T } from './helpers/rows.mjs';

const by = ts => Object.fromEntries(outcomes(ts, { now: 5 }).map(o => [o.id, o]));
const css = readFileSync(new URL('../web/card.css', import.meta.url), 'utf8');
const appCss = readFileSync(new URL('../web/app.css', import.meta.url), 'utf8'), cellsCss = readFileSync(new URL('../web/cells.css', import.meta.url), 'utf8');
const html = () => {
  resetCtx(); ctx.asking = new Set();
  const b = by([T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('d', 'P', 'done', { line: 1, roles: ['audit-pick'] }), T('o', 'P', 'ready', { line: 1, roles: ['audit-pick'] }), T('q', 'P', 'ready', { line: 1, job: 'owner' })]);
  return { h: cardHtml(cardModel(b.P, b)), m: cardModel(b.P, b) };
};

test('no cell carries a role mark: no fy class on a cell, no dot rule for one', () => {
  const { h } = html();
  assert.doesNotMatch(h, /<a class="c [^"]*\bfy\b/);
  assert.doesNotMatch(css, /\.oc-tk\.fy/);
  resetCtx();
});

test('a done ticket shows no findings chip; an open ticket whose findings come to him still does', () => {
  const { m, h } = html();
  const cell = id => m.lines[0].cells.find(c => c.id === id);
  assert.equal(cell('d').fy, null);
  assert.equal(cell('o').fy, 'f');
  assert.equal(cell('q').fy, 'y');
  const tipOf = id => h.match(new RegExp(`data-tk="${id}"[\\s\\S]*?</a>`))[0];
  assert.doesNotMatch(tipOf('d'), /Findings to you|For you/);
  assert.match(tipOf('o'), /Findings to you/);
  resetCtx();
});

test('one tip at a time: cells draw no tip of their own on hover; one box is set beside the card', () => {
  assert.doesNotMatch(css, /\.oc-tk:hover\s*>\s*\.oc-tip\s*\{[^}]*visibility:\s*visible/);
  assert.match(css, /\.oc-tk > \.oc-tip \{ display:none \}/);
  const b = by([T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('k', 'P', 'ready', { line: 1 })]);
  assert.doesNotMatch(cardHtml(cardModel(b.P, b)), /class="lb" title=/, 'no native title tip on a line');
});

test('tipPlace never covers the card: right of it, else left, level with the cell, inside the window', () => {
  const card = { left: 700, right: 1120, top: 400, bottom: 900 }, cell = { top: 520, height: 18 }, size = { width: 300, height: 120 }, view = { width: 2000, height: 1200 };
  let p = tipPlace(cell, card, size, view);
  assert.ok(p.left >= card.right, 'right of the card'); assert.equal(p.top, 520 + 9 - 60);
  p = tipPlace(cell, card, size, { width: 1300, height: 1200 });
  assert.ok(p.left + size.width <= card.left, 'no room on the right: left of the card');
  p = tipPlace({ top: 1190, height: 18 }, card, size, view);
  assert.ok(p.top + size.height <= 1200, 'kept inside the window');
});

test('the cell alphabet: done is a grey well with a large tick, not started is an empty ringed well (one look, in app.css)', () => {
  assert.match(css, /\.oc-tk\.d::after \{ width:88%/);
  assert.match(cellsCss, /\.c:is\(\.n, \.p, \.g\)::before \{[^}]*border:1\.5px solid var\(--line3\); border-radius:var\(--r-cell\)/, 'the grey ring is a border, even on its four sides');
  assert.match(css, /\.oc-tk:not\(\.more\) \{[^}]*border-radius:calc\(var\(--r-cell\) \+ 3px\)/, 'the hit-area border is not taken off the corner');
});

test('his next step puts a dot inside an open square cell; a done ticket that asked him shows the answered mark; cells are always square', () => {
  const { h } = html();
  const tk = id => h.match(new RegExp(`<a class="c [^>]*data-tk="${id}"[\\s\\S]*?</a>`))[0];
  assert.match(tk('o'), /class="c n oc-tk own"[\s\S]*<i class="od"><\/i>/);
  assert.match(tk('d'), /class="c d asked oc-tk"/); assert.doesNotMatch(tk('d'), /class="od"/);
  assert.match(tk('q'), /class="c n oc-tk own"[\s\S]*<i class="od"><\/i>/);
  ctx.asking = new Set(['w']);
  const b = by([T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('w', 'P', 'waiting', { line: 1, job: 'owner' })]), hw = cardHtml(cardModel(b.P, b));
  assert.match(hw, /class="c q oc-tk"/); assert.doesNotMatch(hw, /<i class="od">/, 'the blue question cell has its own mark'); resetCtx();
  assert.match(css, /\.oc-tk \.od \{ position:absolute; left:50%; top:50%/);
  assert.match(cellsCss, /\.c\.d\.asked \{ --cell-glyph:url\("data:image\/svg\+xml/);
  assert.doesNotMatch(appCss + css, /\.asked \{ --cell-glyph:var\(--qmark\)/, 'a done ticket never shows the question mark');
  assert.doesNotMatch(css.replace(/^\.oc-tk \.od .*$/m, ''), /\.oc-tk[^{]*\{[^}]*border-radius:\s*(50%|999px)/);
});

test('one glyph per cell: his cell shows only the dot (no number); a plain to-do cell shows only its number, sized for two and three digits; every cell is one square size', () => {
  resetCtx(); ctx.asking = new Set();
  const b = by([T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('mine', 'P', 'ready', { line: 1, roles: ['audit-pick'] }), T('plain', 'P', 'ready', { line: 1 }), T('big', 'P', 'ready', { line: 1 })]);
  const h = cardHtml(cardModel(b.P, b, { place: { mine: 3, plain: 12, big: 123 } }));
  const tk = id => h.match(new RegExp(`<a class="c [^>]*data-tk="${id}"[^>]*>([\\s\\S]*?)<span class="oc-tip">`));
  assert.equal(tk('mine')[1], '<i class="od"></i>', 'the dot alone');
  assert.equal(tk('plain')[1], '12', 'the number alone');
  assert.match(h, /class="c n oc-tk n3"[^>]*data-tk="big"/);
  assert.match(css, /\.oc-tk:not\(\.more\) \{ min-width:var\(--cell\); max-width:var\(--cell\)/);
  assert.match(cellsCss, /\.c\.r \{[^}]*--cell-ring:inset 0 0 0 1px var\(--acc-line\)/, 'the running square is whole: its ring is always drawn, the light runs round it');
  resetCtx();
});

test('a line\'s cells decide their column: the label never runs under them, whatever the number of marks', () => {
  assert.doesNotMatch(css, /\.oc-row \.tks \{[^}]*max-width:60%/);
  assert.match(css, /\.oc-row \{ display:grid; grid-template-columns:minmax\(0,1fr\) max-content/);
});

test('tipPlace near the window edge: the card narrows to stay beside the outcome card, whole, and never lies on it', () => {
  const card = { left: 300, right: 980, top: 100, bottom: 700 }, cell = { top: 400, height: 32 }, size = { width: 360, height: 520 }, view = { width: 1280, height: 800 };
  const p = tipPlace(cell, card, size, view);
  assert.ok(p.width < 360 && p.width >= 260, 'narrowed to the room on the right');
  assert.ok(p.left >= card.right && p.left + p.width <= view.width - 8, 'beside the card, inside the window');
  assert.ok(p.top >= 8 && p.top + size.height <= view.height - 8, 'whole, top to bottom');
  const wide = { left: 100, right: 1180, top: 100, bottom: 700 }, small = { width: 360, height: 300 }, q = tipPlace(cell, wide, small, view);
  assert.equal(q.width, 360);
  assert.ok(q.top + small.height <= cell.top || q.top >= cell.top + cell.height, 'no room on either side: above or below the hovered row, never on it');
  assert.ok(q.top >= 8 && q.top + small.height <= view.height - 8, 'inside the window');
});

test('tipPlace at 420 px: a line card with no room beside its card lies below or above the whole card, never on its other lines', () => {
  // The live 420 by 900 shape: a 7-line card the width of the window, its line card 423 px high.
  const view = { width: 420, height: 900 }, size = { width: 360, height: 423 }, rows = [0, 1, 2, 3, 4, 5, 6].map(i => ({ top: 172 + 40 * i, height: 32 }));
  const off = (p, card) => p.top >= card.bottom || p.top + size.height <= card.top;
  const high = { left: 24, right: 384, top: 60, bottom: 448 }; // the card panned up: room below it
  for (const r of rows.map(r => ({ ...r, top: r.top - 140 }))) assert.ok(off(tipPlace(r, high, size, view), high), `line at ${r.top}: below the card`);
  const low = { left: 24, right: 384, top: 460, bottom: 848 }; // the card panned down: room above it
  for (const r of rows.map(r => ({ ...r, top: r.top + 260 }))) assert.ok(off(tipPlace(r, low, size, view), low), `line at ${r.top}: above the card`);
});
