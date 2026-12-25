import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snap8, canLink, curveD, flow } from '../web/graph/layout.js';
import { readLayout, writeLayout } from '../web/core/persist.js';

const mem = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }; };

test('a dragged card snaps to 8 pixels, also above the top row and left of the first column', () => {
  assert.equal(snap8(13), 16); assert.equal(snap8(11), 8); assert.equal(snap8(-30), -32); assert.equal(snap8(0), 0); assert.ok(Object.is(snap8(-3), 0), 'no -0');
});

test('a layout is saved per graph, read back, and removed when empty', () => {
  const s = mem();
  writeLayout(s, 'all', { a: [8, 16] }); writeLayout(s, 'plan:X', { b: [0, 0] });
  assert.deepEqual(readLayout(s, 'all'), { a: [8, 16] });
  assert.deepEqual(readLayout(s, 'plan:X'), { b: [0, 0] });
  writeLayout(s, 'all', {});
  assert.deepEqual(readLayout(s, 'all'), {});
  s.setItem('of.layout:bad', '{not json'); assert.deepEqual(readLayout(s, 'bad'), {});
});

test('only two different ticket or outcome cards take a link', () => {
  const t = (id, kind = 'ticket') => ({ id, key: id, kind });
  assert.equal(canLink(t('A'), t('B')), true);
  assert.equal(canLink(t('A'), t('A')), false);
  assert.equal(canLink(t('A'), t('__start', 'start')), false);
  assert.equal(canLink(t('A'), t('X', 'external')), false);
  assert.equal(canLink(null, t('B')), false);
});

test('the wire curve leaves the out port rightwards and enters the in port', () => {
  assert.equal(curveD([0, 0], [200, 40]), 'M0 0C100 0 100 40 200 40');
});

test('a work stream column stays one stack to 30 cards, then staggers left and right in slot order', () => {
  const draw = count => {
    const nodes = [{ id: '__start', kind: 'start' }, ...Array.from({ length: count }, (_, i) => ({ id: `o${i}`, kind: 'outcome', order: i }))];
    const links = nodes.slice(1).map(n => ({ source: '__start', target: n.id, kind: 'start' }));
    const { pos, quiet } = flow({ nodes, links, ws: 'S' }, new Map(nodes.map(n => [n.id, { w: 420, h: 80 }])), 420);
    return nodes.slice(1).map(n => ({ ...pos.get(n.id), quiet: quiet.has(n.id) }));
  };
  assert.equal(new Set(draw(30).map(p => p.x)).size, 1);
  const two = draw(31);
  assert.equal(new Set(two.map(p => p.x)).size, 2);
  two.slice(1).forEach((p, i) => { assert.ok(p.y > two[i].y, 'each card sits below the one before'); assert.notEqual(p.x, two[i].x); });
  assert.ok(two.every(p => p.quiet === p.x > two[0].x), 'only the right column drops its start wire');
});
