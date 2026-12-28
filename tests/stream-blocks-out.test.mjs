// Outcomes of other streams that this stream holds up are listed on its page: the same outcome link the blocked side shows, read from
// the other end. Each waiting stream is a node wired from the holding card, like the node of a stream it waits on;
// the stream's header counts the outcomes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { graphData } from '../web/model/graph-data.js';
import { outcomes } from '../web/model/outcomes.js';
import { normalizeLanes } from '../web/model/lanes.js';
import { graphHtml } from '../web/views/graph-chrome.js';
import { graphCardHtml } from '../web/graph/render.js';
import { outStubSpots } from '../web/graph/layout.js';
import { ticketRow } from './helpers/rows.mjs';

const lanes = normalizeLanes({ key: 'repo', lanes: [
  { id: 'alpha', values: ['sys'], slots: 2, used: 0 },
  { id: 'beta', values: ['beta'], slots: 1, used: 0 },
  { id: 'gamma', values: ['gamma'], slots: 1, used: 0 },
], pools: [] }).cfg;
const t = (id, more = {}) => ticketRow(id, undefined, 'ready', { rank: 0, blockers: [], job: 'build', ...more });
// P1 (first outcome) sits in alpha; P2 and P3 wait on it by an outcome link from two other streams. P4 waits on P1 in the same stream.
const outs = outcomes([
  t('P1', { job: 'outcome', title: 'First outcome', lane: 'alpha', repo: 'sys' }), t('P1-1', { parent: 'P1', repo: 'sys' }),
  t('P2', { job: 'outcome', title: 'Second outcome', lane: 'beta', repo: 'beta', blockers: ['P1'] }), t('P2-1', { parent: 'P2', repo: 'beta' }),
  t('P3', { job: 'outcome', title: 'Third outcome', lane: 'gamma', repo: 'gamma', blockers: ['P1'] }), t('P3-1', { parent: 'P3', repo: 'gamma' }),
  t('P4', { job: 'outcome', title: 'Same stream', lane: 'alpha', repo: 'sys', blockers: ['P1'] }), t('P4-1', { parent: 'P4', repo: 'sys' }),
], { now: 2 });
const header = h => h.match(/<div class="gfloat gtools gtitle[^"]*">[^]*?(?=<div class="gfloat gbeacon"|<\/div>\s*<div class="gfloat gcam gbar")/)[0];

test('the blocking stream draws a node for each stream that waits on it, wired from the card that holds it up, and the title card has a handle for each', () => {
  const g = graphData(outs, { filter: 'all', lanes, ws: 'alpha' });
  const stubs = g.nodes.filter(n => n.kind === 'portal');
  assert.deepEqual(stubs.map(n => [n.id, n.ws, n.out, n.items.map(x => [x.key, x.for])]), [['to:beta', 'beta', true, [['P2', 'P1']]], ['to:gamma', 'gamma', true, [['P3', 'P1']]]], 'only the streams that wait');
  assert.deepEqual(g.links.filter(l => l.kind === 'cross'), [{ source: 'o:P1', target: 'to:beta', kind: 'cross' }, { source: 'o:P1', target: 'to:gamma', kind: 'cross' }]);
  const html = graphCardHtml(stubs[0]);
  assert.match(html, /class="gn start portal[^]*port in[^]*<span>Beta<\/span><b class="pn">1<\/b>/, 'the same node a stream it waits on gets, with its notch on the left');
  assert.match(html, /Waiting on outcomes here[^]*P2[^]*Second outcome[^]*Waits on P1/, 'its list names each waiting outcome');
  assert.match(html, /<a class="pt-row" href="[^"]*@beta[^"]*P2" data-oc-go data-kid-id="P2" data-ws="beta">/, 'a row opens its outcome: the card on hover, its stream on a click');
  assert.doesNotMatch(graphCardHtml(g.nodes.find(n => n.key === 'P1')), /Blocks/, 'the card does not say it again');
  assert.equal(g.streams.find(s => s.id === 'alpha').blocksOut, 2);
  const h = header(graphHtml(g, { ws: 'alpha' }));
  assert.equal((h.match(/class="gh out"/g) ?? []).length, 2, 'a handle on the right for each outcome that waits on this stream');
  assert.match(h, /aria-label="Blocks Second outcome, in Beta"/);
  assert.match(h, /aria-label="Blocks Third outcome, in Gamma"/);
  assert.doesNotMatch(h, /gcap|class="gh in"/, 'no solid end caps, and it waits on nothing');
});

test('the nodes sit right of the card that holds them up, clear of the cards there and of each other, and a moved one keeps its spot', () => {
  const g = graphData(outs, { filter: 'all', lanes, ws: 'alpha' });
  const size = new Map([['__start', { w: 132, h: 40 }], ['o:P1', { w: 420, h: 90 }], ['o:P4', { w: 420, h: 90 }], ['to:beta', { w: 132, h: 34 }], ['to:gamma', { w: 132, h: 34 }]]);
  const pos = new Map([['__start', { x: 0, y: 0 }], ['o:P1', { x: 600, y: 0 }], ['o:P4', { x: 1196, y: 0 }]]);
  const at = outStubSpots(g, pos, size), all = [...pos, ...at].map(([id, p]) => ({ ...p, ...size.get(id) }));
  assert.equal(at.size, 2);
  for (const p of at.values()) assert.ok(p.x > 1020, 'right of the card');
  for (const a of all) for (const b of all) if (a !== b) assert.ok(a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h, 'nothing overlaps');
  assert.equal(outStubSpots(g, new Map([...pos, ['to:beta', { x: 80, y: 900 }]]), size, { 'to:beta': [80, 900] }).has('to:beta'), false);
});

test('a blocked stream, or a wait on a finished outcome, shows no blocking line and no node', () => {
  const g = graphData(outs, { filter: 'all', lanes, ws: 'beta' });
  const h = header(graphHtml(g, { ws: 'beta' }));
  assert.doesNotMatch(h, /Blocks|class="gh out"/);
  assert.equal((h.match(/class="gh in"/g) ?? []).length, 1, 'it waits on one: one handle on the left');
  assert.match(h, /aria-label="Waits on First outcome, in Alpha"/);
  const done = outcomes([
    t('P1', { job: 'outcome', lane: 'alpha', stage: 'done' }), t('P1-1', { parent: 'P1', stage: 'done' }),
    t('P2', { job: 'outcome', lane: 'beta', blockers: ['P1'] }), t('P2-1', { parent: 'P2' }),
  ], { now: 2 });
  const d = graphData(done, { filter: 'all', lanes, ws: 'alpha' });
  assert.ok(!d.nodes.some(n => n.out));
  assert.equal(d.streams.find(s => s.id === 'alpha').blocksOut, 0, 'a finished outcome holds up nothing');
});
