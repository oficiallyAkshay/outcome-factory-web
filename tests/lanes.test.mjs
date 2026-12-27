import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeLanes, laneModel, planLanes, GEO } from '../web/model/lanes.js';
import { laneDraft, laneEdit, lanesSave, lanesDirty, lanesMsg, laneClash } from '../web/model/setup.js';
import { setupHtml } from '../web/views/setup.js';
import { graphData } from '../web/model/graph-data.js';
import { outcomes } from '../web/model/outcomes.js';
import { ticketRow } from './helpers/rows.mjs';

const cfg = { key: 'repo', lanes: [
  { id: 'A', values: ['api', 'web'], slots: 2, used: 1 },
  { id: 'B', values: ['docs'], slots: 1, used: 0 },
  { id: 'Z', values: [], slots: 1, used: 0, catchAll: true },
], pools: [{ id: 'review', jobs: ['review'], slots: 2, used: 0 }] };
const it = (id, lane, order) => ({ id, key: id, lane, order });
const items = [it('XYZ-1', 'A', 0), it('XYZ-2', 'A', 1), it('XYZ-3', 'A', 2), it('XYZ-4', 'B', 0), it('XYZ-5', 'nope', 0)];
const size = new Map(items.map(x => [x.id, { w: 236, h: 100 }]));

test('the model puts each outcome in its lane row, in order, with no waves', () => {
  const m = laneModel(cfg, items);
  assert.equal(m.waves, undefined);
  assert.deepEqual(m.rows.map(r => r.id), ['A', 'B', 'Z']);
  assert.deepEqual(m.rows[0].ids, ['XYZ-1', 'XYZ-2', 'XYZ-3']);
  assert.deepEqual(m.rows[1].ids, ['XYZ-4']);
  assert.deepEqual(m.rows[2].ids, ['XYZ-5'], 'an outcome in no lane falls to the catch-all row');
  assert.deepEqual(m.where.get('XYZ-3'), { row: 0 });
  assert.equal(m.pools[0].id, 'review');
});

test('the order field decides the order inside a lane', () => {
  const m = laneModel(cfg, [it('XYZ-1', 'A', 5), it('XYZ-2', 'A', 2)]);
  assert.deepEqual(m.rows[0].ids, ['XYZ-2', 'XYZ-1']);
});

test('each lane is laid out as its own graph, and the rows stack as tall as their graphs', () => {
  const m = laneModel(cfg, items), seen = [];
  // A stand-in for the flow layout: XYZ-2 waits on XYZ-1, so it sits one step right; XYZ-3 has no wire and sits below.
  const layout = ids => { seen.push(ids); return new Map(ids.map(id => [id, id === 'XYZ-2' ? { x: 300, y: 40 } : id === 'XYZ-3' ? { x: 40, y: 200 } : { x: 40, y: 40 }])); };
  const p = planLanes(m, size, layout);
  assert.deepEqual(seen, [['XYZ-1', 'XYZ-2', 'XYZ-3'], ['XYZ-4'], ['XYZ-5']], 'one layout call per lane, with only its own outcomes');
  assert.equal(p.cols, undefined, 'no wave columns');
  assert.equal(p.pos.get('XYZ-1').x, GEO.HEADW + GEO.PADX, 'the graph starts right of the lane head');
  assert.equal(p.pos.get('XYZ-2').x, GEO.HEADW + GEO.PADX + 260);
  assert.equal(p.pos.get('XYZ-1').y, GEO.PADY);
  assert.equal(p.rows[0].h, 160 + 100 + 2 * GEO.PADY, 'the row is as tall as its graph');
  assert.equal(p.rows[1].y, p.rows[0].y + p.rows[0].h, 'bands follow each other');
  assert.ok(p.pos.get('XYZ-4').y >= p.rows[1].y && p.pos.get('XYZ-4').y < p.rows[1].y + p.rows[1].h);
  assert.equal(p.rows[1].h, 100 + 2 * GEO.PADY, 'one card: one card high');
  assert.equal(planLanes(laneModel(cfg, [it('XYZ-1', 'A', 0)]), size, layout).rows[1].h, GEO.MIN_ROW, 'an empty lane keeps the least height');
  assert.ok(p.pools && p.pools.y >= p.rows[2].y + p.rows[2].h, 'the pools row is last');
  assert.equal(p.width, GEO.HEADW + GEO.PADX + 260 + 236 + GEO.PADX);
});

test('a blocker on an outcome ticket draws a wire to the outcome that waits', () => {
  const t = (id, more = {}) => ticketRow(id, undefined, 'ready', { rank: 0, blockers: [], job: 'build', ...more });
  const outs = outcomes([
    t('XYZ-1', { job: 'outcome' }), t('XYZ-2', { parent: 'XYZ-1' }),
    t('XYZ-3', { job: 'outcome', blockers: ['XYZ-1'] }), t('XYZ-4', { parent: 'XYZ-3' }),
  ], { now: 2 });
  const g = graphData(outs, { filter: 'all' });
  assert.deepEqual(g.links.map(l => [l.source, l.target, l.kind]), [['o:XYZ-1', 'o:XYZ-3', 'blocks']]);
});

test('an engine without the lane routes keeps today\'s graph', () => {
  assert.deepEqual(normalizeLanes(null), { legacy: [], cfg: null });
  const old = [{ id: 'main', max: 3 }];
  assert.deepEqual(normalizeLanes(old), { legacy: old, cfg: null }, 'the old list of job lanes is not a lane model');
  const t = (id, more = {}) => ticketRow(id, undefined, 'ready', { rank: 0, blockers: [], job: 'build', ...more });
  const outs = outcomes([t('XYZ-1', { job: 'outcome' }), t('XYZ-2', { parent: 'XYZ-1', lane: 'A' })], { now: 2 });
  assert.equal(graphData(outs, { filter: 'all' }).lanes, undefined, 'no lane model: no lane rows');
  const g = graphData(outs, { filter: 'all', lanes: normalizeLanes({ key: 'repo', lanes: cfg.lanes, pools: [] }).cfg });
  assert.equal(g.lanes.rows.length, 3);
  assert.ok(g.lanes.where.has('o:XYZ-1'));
});

test('the lane model reads back with the old lane fields the rail and Setup use', () => {
  const { cfg: c, legacy } = normalizeLanes({ key: 'team', lanes: [{ id: 'A', values: ['x'], slots: 2, used: 1 }], pools: [{ id: 'p', jobs: ['review'], slots: 1, used: 0 }] });
  assert.equal(c.key, 'team');
  assert.deepEqual(legacy.map(l => [l.id, l.max, l.running]), [['A', 2, 1]]);
});

// ---- Setup ----
test('saving lanes sends the draft back whole, without used', () => {
  const d = laneDraft(cfg);
  laneEdit(d, 'lane:0:values', 'api, web, tools'); laneEdit(d, 'lane:1:slots', '3'); laneEdit(d, 'pool:0:jobs', 'review, sort'); laneEdit(d, 'key:team');
  const r = lanesSave(d);
  assert.deepEqual([r.method, r.path], ['PUT', '/api/lanes']);
  assert.equal(r.body.key, 'team');
  assert.deepEqual(r.body.lanes[0], { id: 'A', values: ['api', 'web', 'tools'], slots: 2 });
  assert.deepEqual(r.body.lanes[2], { id: 'Z', values: [], slots: 1, catchAll: true });
  assert.deepEqual(r.body.pools[0], { id: 'review', jobs: ['review', 'sort'], slots: 2 });
  assert.ok(!JSON.stringify(r.body).includes('used'));
  assert.equal(lanesDirty(d, cfg), true);
  assert.equal(lanesDirty(laneDraft(cfg), cfg), false);
});

test('adding a lane goes before the catch-all and removing one drops it', () => {
  const d = laneDraft(cfg);
  laneEdit(d, 'add'); assert.deepEqual(d.lanes.map(l => l.id), ['A', 'B', 'L4', 'Z']);
  laneEdit(d, 'remove:2'); assert.deepEqual(d.lanes.map(l => l.id), ['A', 'B', 'Z']);
});

test('a lane save keeps the engine\'s reason for a duplicate value as it is', () => {
  const err = Object.assign(new Error('web is in lane A and lane B.'), { status: 400 });
  assert.deepEqual(lanesMsg(err), { err: true, text: 'Could not save: web is in lane A and lane B.' });
  assert.deepEqual(lanesMsg(null), { err: false, text: 'Saved.' });
});

// The live setup: streams that list outcomes by name, with no repositories yet, a mode each, and a catch-all.
const real = normalizeLanes({ key: 'repo', lanes: [
  { id: 'alpha', values: [], slots: 6, used: 0, mode: 'off' },
  { id: 'open-source', values: ['beta-repo'], slots: 3, used: 1, mode: 'live' },
  { id: 'unplaced', values: [], slots: 6, used: 0, mode: 'off', catchAll: true },
], pools: [] }).cfg;

test('Settings > Work streams shows each stream\'s repositories, and Save sends every stream with its slots and the catch-all', () => {
  const html = setupHtml({ page: 'streams', laneCfg: real });
  assert.ok(html.includes('data-lane="lane:0:values"') && html.includes('data-lane="lane:1:values"'));
  assert.ok(html.includes('value="beta-repo"') && html.includes('Open Source'));
  assert.ok(!html.includes('data-lane="lane:2:values"') && html.includes('Every repository no other work stream takes.'));
  assert.ok(!html.includes('data-act="lanes:save"'), 'no Save before an edit');
  const d = laneDraft(real); laneEdit(d, 'lane:0:values', 'alpha-repo, alpha-site');
  const edited = setupHtml({ page: 'streams', laneCfg: real, ldraft: d });
  assert.match(edited, /data-act="lanes:save" >/);
  assert.deepEqual(lanesSave(d).body.lanes, [
    { id: 'alpha', values: ['alpha-repo', 'alpha-site'], slots: 6 },
    { id: 'open-source', values: ['beta-repo'], slots: 3 },
    { id: 'unplaced', values: [], slots: 6, catchAll: true },
  ]);
});

test('a repository in two streams is said in plain words, and Save waits', () => {
  const d = laneDraft(real); laneEdit(d, 'lane:0:values', 'beta-repo');
  assert.equal(laneClash(d, x => x), 'beta-repo is in alpha and open-source. A repository can be in one work stream only.');
  const html = setupHtml({ page: 'streams', laneCfg: real, ldraft: d });
  assert.ok(html.includes('beta-repo is in Alpha and Open Source. A repository can be in one work stream only.') && html.includes('role="alert"'));
  assert.match(html, /data-act="lanes:save" disabled/);
  laneEdit(d, 'lane:0:values', 'a, a');
  assert.equal(laneClash(d), 'a is listed twice in alpha.');
  laneEdit(d, 'lane:0:values', 'a');
  assert.equal(laneClash(d), null);
  assert.ok(setupHtml({ page: 'streams', laneCfg: null, lanesRead: true }).includes('does not report its work streams'));
});

test('lane cards sit in shared columns, so the columns line up from lane to lane', async () => {
  const { laneFlow } = await import('../web/graph/layout.js');
  const node = id => ({ id, kind: 'outcome', stage: 'todo' });
  const ids = ['A', 'B', 'C', 'D', 'E', 'F', 'G'], byId = new Map(ids.map(id => [id, node(id)]));
  const size = new Map(ids.map((id, i) => [id, { w: 236, h: 60 + 7 * i }]));
  const links = [{ source: 'A', target: 'B' }, { source: 'A', target: 'C' }, { source: 'D', target: 'E' }];
  const one = laneFlow(ids, links, byId, size), two = laneFlow(['D', 'E', 'F'], links, byId, size);
  const xs = [...one.values(), ...two.values()].map(p => p.x);
  const pitch = Math.min(...xs.filter(x => x > 0));
  assert.ok(pitch >= 236, 'columns do not overlap');
  for (const x of xs) assert.equal(x % pitch, 0, `x ${x} is on the column grid`);
});
