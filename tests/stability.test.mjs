// Nothing on the page moves unless the user moves it or the structure of the data changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stablePositions } from '../web/graph/layout.js';

const P = (...a) => new Map(a.map(([id, x, y]) => [id, { x, y }]));
const S = (...a) => new Map(a.map(([id, w, h]) => [id, { w, h }]));
const size = S(['a', 420, 100], ['b', 420, 100], ['c', 420, 100], ['d', 420, 100], ['n', 420, 100]);

test('a card on the page keeps its place when the flow lays out again with other numbers', () => {
  const first = stablePositions(null, P(['a', 0, 0], ['b', 0, 120], ['c', 0, 240], ['d', 0, 360]), size);
  const again = stablePositions(first.mem, P(['a', 0, 0], ['b', 0, 150], ['c', 0, 300], ['d', 0, 480]), size); // a card above grew: the flow moves the rest
  assert.deepEqual([...again.pos], [...first.pos]);
});

test('only a new node is placed, and never on top of a card that is already there', () => {
  const first = stablePositions(null, P(['a', 0, 0], ['b', 0, 120], ['c', 0, 240], ['d', 0, 360]), size);
  const next = stablePositions(first.mem, P(['a', 0, 0], ['b', 0, 120], ['c', 0, 240], ['d', 0, 360], ['n', 0, 130]), size);
  for (const id of 'abcd') assert.deepEqual(next.pos.get(id), first.pos.get(id));
  const n = next.pos.get('n'), hit = [...'abcd'].some(id => { const q = next.pos.get(id), s = size.get(id); return n.x < q.x + s.w && q.x < n.x + 420 && n.y < q.y + s.h && q.y < n.y + 100; });
  assert.equal(hit, false);
});

test('a node that leaves the data leaves the memory; the others stay', () => {
  const first = stablePositions(null, P(['a', 0, 0], ['b', 0, 120], ['c', 0, 240], ['d', 0, 360]), size);
  const next = stablePositions(first.mem, P(['a', 5, 5], ['b', 5, 125], ['d', 5, 365]), size);
  assert.deepEqual([...next.pos.keys()], ['a', 'b', 'd']);
  assert.deepEqual(next.pos.get('a'), { x: 0, y: 0 });
  assert.equal(next.mem.pos.has('c'), false);
});

test('a change of structure (other column heads, or most nodes new) lays everything out afresh', () => {
  const first = stablePositions(null, P(['a', 0, 0], ['b', 0, 120]), size, [{ text: 'One' }]);
  const heads = stablePositions(first.mem, P(['a', 9, 9], ['b', 9, 129]), size, [{ text: 'Two' }]);
  assert.deepEqual(heads.pos.get('a'), { x: 9, y: 9 });
  const many = stablePositions(first.mem, P(['x1', 0, 0], ['x2', 0, 1], ['x3', 0, 2], ['x4', 0, 3], ['a', 7, 7]), new Map([...size, ...S(['x1', 1, 1], ['x2', 1, 1], ['x3', 1, 1], ['x4', 1, 1])]), [{ text: 'One' }]);
  assert.deepEqual(many.pos.get('a'), { x: 7, y: 7 });
});

// Fit and Reset layout forgetting the remembered places is tested through a real draw in tests/graph-draw.test.mjs.

test('no hover or focus rule changes a card\'s box in the flow: an open card is an overlay, absolute and over what is below', () => {
  const css = ['card.css', 'graph.css'].map(f => readFileSync(new URL('../web/' + f, import.meta.url), 'utf8')).join('\n');
  const bad = [];
  for (const m of css.matchAll(/([^{}]*(?::hover|:focus-within)[^{}]*)\{([^}]*)\}/g)) {
    const sel = m[1].trim(), body = m[2];
    if (/(^|;|\s)(margin|padding|width|height|min-height|max-height|top|left|right|bottom|transform|translate|scale|font-size|border-width|flex|gap)[a-z-]*\s*:/.test(body) && !/position:absolute/.test(body)) bad.push(sel);
  }
  assert.deepEqual(bad.filter(s => /\.(gn|oc|oc-card|oc-hd|oc-row|oc-kid)\b/.test(s) && !/\.oc-(tk|tip|all|tips|pop)/.test(s)), []);
  assert.match(css, /\.oc:not\(\.run\):not\(\.ci\):not\(\.review\):hover \.oc-rows:not\(\.kids\)[^{]*\{[^}]*position:absolute/);
  assert.match(css, /\.oc\.done:hover \.oc-rows[^{]*\{[^}]*position:absolute/);
});

test('a card that grows pushes the cards below it in its column down by the difference; no two cards overlap and other columns stay exactly put', () => {
  const sz = S(['a', 420, 100], ['b', 420, 100], ['c', 420, 100], ['x', 420, 100], ['y', 420, 100]);
  const first = stablePositions(null, P(['a', 0, 0], ['b', 0, 130], ['c', 0, 260], ['x', 600, 40], ['y', 600, 200]), sz);
  const grown = S(['a', 420, 100], ['b', 420, 190], ['c', 420, 100], ['x', 420, 100], ['y', 420, 100]); // b grew by 90
  const next = stablePositions(first.mem, P(['a', 0, 0], ['b', 0, 130], ['c', 0, 260], ['x', 600, 40], ['y', 600, 200]), grown);
  assert.deepEqual(next.pos.get('a'), { x: 0, y: 0 }); assert.deepEqual(next.pos.get('b'), { x: 0, y: 130 });
  assert.deepEqual(next.pos.get('c'), { x: 0, y: 350 }, 'moved down by the 90 it grew');
  assert.deepEqual(next.pos.get('x'), { x: 600, y: 40 }); assert.deepEqual(next.pos.get('y'), { x: 600, y: 200 });
  const ids = [...next.pos.keys()];
  for (const i of ids) for (const j of ids) if (i < j) { const p = next.pos.get(i), q = next.pos.get(j), a = grown.get(i), b = grown.get(j); assert.equal(p.x < q.x + b.w && q.x < p.x + a.w && p.y < q.y + b.h && q.y < p.y + a.h, false, `${i} overlaps ${j}`); }
  const again = stablePositions(next.mem, P(['a', 0, 0], ['b', 0, 130], ['c', 0, 260], ['x', 600, 40], ['y', 600, 200]), grown);
  assert.deepEqual([...again.pos], [...next.pos], 'a second draw with the same sizes moves nothing');
});

// The page patched in place is a behaviour test of core/mount.js setHtml: tests/core-mount.test.mjs.
