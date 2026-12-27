// An outcome of another work stream that waits on one card here and holds up another card here is one chip between them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { graphData } from '../web/model/graph-data.js';
import { outcomes } from '../web/model/outcomes.js';
import { normalizeLanes } from '../web/model/lanes.js';
import { layout, curveD, CARD } from '../web/graph/layout.js';
import { graphCardHtml } from '../web/graph/render.js';
import { pathPoints } from './helpers/path.mjs';
import { ticketRow } from './helpers/rows.mjs';

const lanes = normalizeLanes({ key: 'repo', lanes: [
  { id: 'jan', values: ['jan'], slots: 1, used: 0 }, { id: 'aud', values: ['aud'], slots: 1, used: 0 },
], pools: [] }).cfg;
const t = (id, more = {}) => ticketRow(id, undefined, 'ready', { rank: 0, blockers: [], job: 'build', ...more });
const oc = (id, lane, blockers = []) => [t(id, { job: 'outcome', title: id, lane, repo: lane, blockers }), t(`${id}-1`, { parent: id, repo: lane })];
// A (jan) <- X (aud) <- B (jan): X waits on A and holds up B. Y (aud) only waits on A; Z (aud) only holds up B.
const build = () => outcomes([...oc('A', 'jan'), ...oc('X', 'aud', ['A']), ...oc('Y', 'aud', ['A']), ...oc('Z', 'aud'), ...oc('B', 'jan', ['X', 'Z'])], { now: 2 });
const chips = g => g.nodes.filter(n => n.kind === 'portal');

test('the outcome on both sides is one chip with a line in on its left and a line out on its right, listed once', () => {
  const g = graphData(build(), { filter: 'all', lanes, ws: 'jan' });
  const both = chips(g).filter(n => n.both);
  assert.deepEqual(both.map(n => [n.id, n.items.map(x => x.key)]), [['both:X', ['X']]]);
  assert.ok(g.links.some(l => l.source === 'o:A' && l.target === 'both:X'), 'in from the card it waits on');
  assert.ok(g.links.some(l => l.source === 'both:X' && l.target === 'o:B'), 'out to the card it holds up');
  const html = graphCardHtml(both[0]);
  assert.match(html, /port in[^]*port out/);
  assert.equal(html.match(/pt-row/g).length, 1);
});

test('other outcomes of that stream keep the chip of their own direction, and its count leaves the shared one out', () => {
  const g = graphData(build(), { filter: 'all', lanes, ws: 'jan' });
  const side = chips(g).filter(n => !n.both);
  assert.deepEqual(side.map(n => [n.id, !!n.out, n.items.map(x => x.key)]).sort(), [['to:aud', true, ['Y']], ['ws:aud', false, ['Z']]]);
  assert.equal(side.find(n => n.out).items.length, 1);
});

test('the one chip sits between its cards, covers none, and its lines pass behind no other card', () => {
  const g = graphData(build(), { filter: 'all', lanes, ws: 'jan' });
  const nodes = g.nodes.filter(n => !n.out);
  const size = new Map(nodes.map(n => [n.id, { w: CARD[n.kind] ?? CARD.outcome, h: n.kind === 'portal' || n.kind === 'start' ? 34 : 90 }]));
  const { pos } = layout({ ...g, nodes }, size, 3000);
  const box = id => ({ ...pos.get(id), ...size.get(id) });
  const c = box('both:X');
  assert.ok(c.x >= box('o:A').x + box('o:A').w && c.x + c.w <= box('o:B').x, 'between the two cards');
  for (const [id] of pos) if (id !== 'both:X') { const b = box(id); assert.ok(c.x >= b.x + b.w || b.x >= c.x + c.w || c.y >= b.y + b.h || b.y >= c.y + c.h, `covers no ${id}`); }
  const cards = [...pos.keys()].map(box);
  for (const l of g.links.filter(l => l.source === 'both:X' || l.target === 'both:X')) {
    const a = box(l.source), b = box(l.target), others = cards.filter(q => ![a, b].some(e => e.x === q.x && e.y === q.y));
    const pts = pathPoints(curveD([a.x + a.w, a.y + a.h / 2], [b.x, b.y + b.h / 2], others));
    for (const q of others) assert.ok(!pts.some(([x, y]) => x > q.x && x < q.x + q.w && y > q.y && y < q.y + q.h), 'passes behind no other card');
  }
});
