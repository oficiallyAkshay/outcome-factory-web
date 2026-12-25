// Where a graph line runs and where another work stream's stub sits: a line is read as a wait of every card it touches.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { curveD, stubSpots, CARD } from '../web/graph/layout.js';
import { pathPoints } from './helpers/path.mjs';

const inside = ([x, y], c) => x > c.x && x < c.x + c.w && y > c.y && y < c.y + c.h;

test('a line from the first of three cards in a row to the third bends through the gap beside the middle card', () => {
  const A = { x: 0, y: 0, w: 212, h: 80 }, B = { x: 300, y: 0, w: 212, h: 80 }, C = { x: 600, y: 0, w: 212, h: 80 };
  const pts = pathPoints(curveD([A.x + A.w, 40], [C.x, 40], [A, B, C]));
  assert.ok(!pts.some(p => inside(p, B)), 'the line passes behind no part of the middle card');
  assert.deepEqual(pts[0], [212, 40], 'it leaves the first card at its out port');
  assert.deepEqual(pts.at(-1), [600, 40], 'it enters the third card at its in port');
});

test('a line that passes no card keeps its plain curve', () => {
  const A = { x: 0, y: 0, w: 212, h: 80 }, B = { x: 300, y: 400, w: 212, h: 80 }, C = { x: 600, y: 0, w: 212, h: 80 };
  assert.equal(curveD([212, 40], [600, 40], [A, B, C]), curveD([212, 40], [600, 40]));
});

const stubData = { nodes: [{ id: '__start', kind: 'start' }, { id: 'ws:x', kind: 'portal' }, { id: 'o:A', kind: 'outcome' }, { id: 'o:C', kind: 'outcome' }, { id: 'o:D', kind: 'outcome' }],
  links: [{ source: '__start', target: 'o:A', kind: 'start' }, { source: 'ws:x', target: 'o:D', kind: 'cross' }, { source: 'ws:x', target: 'o:C', kind: 'cross' }] };
const size = new Map([['__start', { w: 132, h: 40 }], ['ws:x', { w: 132, h: 40 }], ['o:A', { w: 420, h: 90 }], ['o:C', { w: 420, h: 90 }], ['o:D', { w: 420, h: 90 }]]);
const posOf = () => new Map([['__start', { x: 0, y: 0 }], ['ws:x', { x: 0, y: 130 }], ['o:A', { x: 600, y: 0 }], ['o:C', { x: 1800, y: 640 }], ['o:D', { x: 2400, y: 200 }]]);

test('a stub with no saved spot sits in the column left of the first card it feeds, at that card\'s height', () => {
  const at = stubSpots(stubData, posOf(), size).get('ws:x');
  assert.ok(at, 'the stub is placed');
  assert.equal(at.y, 640, 'at the height of the card it feeds');
  assert.ok(at.x + 132 < 1800 && at.x > 1800 - CARD.outcome - 200, 'in the gap left of that card, not in the root\'s column');
});

test('a stub with a saved spot keeps it', () => {
  assert.equal(stubSpots(stubData, posOf(), size, { 'ws:x': [80, 900] }).has('ws:x'), false);
});
