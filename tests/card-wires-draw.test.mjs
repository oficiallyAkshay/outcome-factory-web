// The wire paths, pure (card/wires.js): every wire ends in a bar at the waiting cell, and a wire between two rows runs in the gap
// between them, not through the cells.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wirePath, leadPath, wiresSvg, lightBlockers } from '../web/card/wires.js';

const box = (l, t, s = 18) => ({ l, t, r: l + s, b: t + s });
const nums = d => d.match(/-?\d+(\.\d+)?/g).map(Number);

test('side by side on one row: a straight dashed wire that ends in an upright bar at the waiting cell', () => {
  const p = wirePath(box(0, 10), box(24, 10));
  assert.equal(p.d, 'M18 19H23');
  assert.equal(p.bar, 'M23 15V23');
});

test('apart on one row: the wire runs under the row and ends in a bar under the waiting cell', () => {
  const p = wirePath(box(0, 10), box(72, 10));
  assert.equal(p.d, 'M9 28V32H81V29');
  assert.equal(p.bar, 'M77 29H85');
});

test('a wait across two rows runs in the gap between them', () => {
  const a = box(48, 10), b = box(0, 50), p = wirePath(a, b);
  assert.match(p.d, /^M57 28V44H9V49$/);
  const across = nums(p.d)[2];
  assert.ok(across > a.b && across < b.t, 'the run across is between the rows');
  assert.equal(p.bar, 'M5 49H13');
  assert.match(wirePath(b, a).d, /^M9 50V34H57V29$/, 'a blocker below goes up into the cell');
});

test('a wait from off the card is a short lead into the top of the cell, with its bar', () => {
  assert.deepEqual(leadPath(box(30, 20)), { d: 'M39 11V19', bar: 'M35 19H43' });
});

test('the layer draws one wire and one bar a wait, and nothing for an end that is not drawn', () => {
  const at = { a: box(0, 10), b: box(24, 10) };
  const svg = wiresSvg([['a', 'b'], [null, 'b'], ['gone', 'b'], ['a', 'gone']], k => at[k] ?? null);
  assert.equal((svg.match(/class="wr"/g) ?? []).length, 2);
  assert.equal((svg.match(/class="br"/g) ?? []).length, 2);
});

test('every wire path names the held cell it ends at, so the hover can light that cell\'s wires', () => {
  const svg = wiresSvg([['a', 'b']], k => ({ a: box(0, 10), b: box(24, 10) })[k]);
  assert.equal((svg.match(/data-to="b"/g) ?? []).length, 2);
});

test('hovering a held cell lights each blocker cell (a folded one lights its +N cell) and its own wires; leaving puts them out', () => {
  const el = (name, extra = {}) => { const cls = new Set(); return { name, classList: { add: c => cls.add(c), remove: c => cls.delete(c), has: c => cls.has(c) }, parentElement: null, ...extra }; };
  const a = el('a'), more = el('+0'), z = el('z', { parentElement: { closest: () => more } }), wire = el('wire');
  const tk = el('d', { dataset: { tk: 'd', waits: 'a z' }, closest: () => ({ querySelectorAll: s => (s.includes('data-to="d"') ? [wire] : []) }) });
  const all = [a, more, z, wire];
  const doc = { querySelectorAll: s => (s === '.blk-lit' ? all.filter(n => n.classList.has('blk-lit')) : s.includes('"a"') ? [a] : s.includes('"z"') ? [z] : []) };
  assert.equal(lightBlockers(tk, doc), 2);
  assert.deepEqual(all.filter(n => n.classList.has('blk-lit')).map(n => n.name), ['a', '+0', 'wire']);
  lightBlockers(null, doc);
  assert.deepEqual(all.filter(n => n.classList.has('blk-lit')), []);
});

test('the wire and the held cell\'s ring use one small dash, not two styles', async () => {
  const css = (await import('node:fs')).readFileSync(new URL('../web/card.css', import.meta.url), 'utf8');
  const wire = css.match(/\.oc-wires \.wr \{[^}]*stroke-dasharray:([\d. ]+)/)[1].trim();
  const ring = css.match(/\.oc-tk\.wait::before[\s\S]*?stroke-dasharray='([\d. ]+)'/)[1].trim();
  assert.equal(wire, '1.5 1.5');
  assert.equal(ring, wire);
  assert.doesNotMatch(css, /\.oc-tk\.wait \{[^}]*dashed/, 'no second, CSS-dashed ring on the held cell');
});
