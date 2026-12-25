// Settings > Capacity (Slots, Cells) and a work stream's slots (its graph title, Settings > Work streams): a click saves with no
// control or text moving, a typed number saves on Enter in the stepper's range, and a stream that holds up outcomes in other
// streams shows it as handles on its title card (tests/stream-card.test.mjs).
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { S } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import '../web/ctl/setup.js';
import '../web/ctl/lanes.js';
import { load } from '../web/ctl/load.js';
import { setupAct, typedCount, MAX_SLOTS } from '../web/model/setup.js';
import { normalizeLanes, streamSlots } from '../web/model/lanes.js';
import { setupHtml } from '../web/views/setup.js';
import { graphHtml } from '../web/views/graph-chrome.js';
import { makeDom } from './helpers/dom.mjs';
import { makeEnv, engineRoutes, T } from './fe-env.mjs';

const realSetTimeout = globalThis.setTimeout;
const wait = ms => new Promise(r => realSetTimeout(r, ms));
afterEach(() => wait(20));

const cells = (local, remote) => ({ local: Array.from({ length: local }, () => null), remote: Array.from({ length: remote }, () => null) });
const railway = (limit, max = 4) => ({ ...cells(4, 6), burst: null, burstCells: [], limits: { remote: 6, burst: limit, maxCells: max } });
const capacity = (pending = {}) => setupHtml({ page: 'capacity', stats: { slots: { total: 10, used: 1 } }, config: { paused: false, slots: 10 }, roles: [], cells: railway(2), pending });
const LANES = { key: 'repo', total: 6, cap: 6, pools: [], lanes: [
  { id: 'web', values: ['web'], slots: 4, used: 2, mode: 'live' },
  { id: 'rest', values: [], slots: 3, used: 1, mode: 'live', catchAll: true },
] };
const cfg = normalizeLanes(LANES).cfg, ss = streamSlots(cfg, 'web', { slots: { used: 3, total: 6 } });
const data = { nodes: [{ id: 'o1', key: 'P', kind: 'outcome', title: 'One', asks: 0, live: [] }], links: [], columns: [], lanes: true, streams: [{ id: 'web', blocksOut: 2 }, { id: 'rest' }] };
const title = h => h.match(/<div class="gfloat gtools gtitle[^"]*">[^]*?<div class="gfloat gcam gbar"/)[0];

// What a save may change in the markup: the saving mark shows (it loses .idle) and the count says it is busy. Nothing else.
const still = h => h.replace(/st-busy idle/g, 'st-busy').replace(/ aria-busy="true"/g, '');
const disabled = h => [...makeDom(h).document.querySelectorAll('button')].map(b => [b.getAttribute('aria-label'), b.hasAttribute('disabled')]);

test('a save moves nothing: the saving mark keeps its place, and no button is disabled for it', () => {
  for (const id of ['slots', 'cells']) {
    const idle = capacity(), busy = capacity({ [id]: true });
    assert.notEqual(idle, busy, `${id}: the save shows`);
    assert.equal(still(busy), still(idle), `${id}: only the mark and the busy state change`);
    assert.deepEqual(disabled(busy), disabled(idle), `${id}: every button looks the same while it saves`);
  }
  const g = p => title(graphHtml(data, { ws: 'web', slotsOf: id => (id === 'web' ? ss : null), pending: p }));
  assert.equal(still(g({ 'slot:web': true })), still(g({})), 'the graph title: only the busy state');
  assert.deepEqual(disabled(g({ 'slot:web': true })), disabled(g({})), 'no button of the title card is disabled for a save');
  const w = p => setupHtml({ page: 'streams', laneCfg: cfg, stats: { slots: { used: 3, total: 6 } }, pending: p });
  assert.equal(still(w({ 'slot:web': true })), still(w({})), 'Settings > Work streams: only the mark');
  const css = readFileSync(new URL('../web/setup.css', import.meta.url), 'utf8') + readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8');
  assert.match(css, /\.st-busy\.idle \{ visibility:hidden; animation:none \}/, 'hidden, never removed: it keeps its width');
  assert.match(css, /\.st-step \.st-num \{ box-sizing:border-box; width:44px;/, 'a count has one fixed width');
  assert.match(css, /\.slin \{ box-sizing:border-box; width:3\.2ch;/, 'so has a stream\'s count');
});

test('a typed count goes in the stepper\'s range: Slots 1 to 64, each Cells count its own range', () => {
  const view = { stats: { slots: { total: 6 } }, cells: railway(2) };
  assert.deepEqual([typedCount(' 12 '), typedCount('1.5'), typedCount(''), typedCount('x')], [12, null, null, null]);
  assert.deepEqual(setupAct('set:slots:=12', null, view).body, { slots: 12 });
  assert.deepEqual(setupAct('set:slots:=999', null, view).body, { slots: MAX_SLOTS }, 'never past the + limit');
  assert.deepEqual(setupAct('set:slots:=0', null, view).body, { slots: 1 }, 'never under the − limit');
  assert.equal(setupAct('set:slots:=6', null, view), null, 'the same count sends nothing');
  assert.deepEqual(setupAct('set:cells:local:=8', null, view).body, { total: 14, remote: 6 });
  assert.deepEqual(setupAct('set:cells:remote:=0', null, view).body, { total: 5, remote: 1 }, 'the other machine keeps one cell');
  assert.deepEqual(setupAct('set:cells:burst:=9', null, view).body, { burst: 4 }, 'Railway never past its most');
  const h = makeDom(capacity()).document;
  assert.deepEqual([...h.querySelectorAll('input[role="spinbutton"]')].map(i => [i.getAttribute('aria-label'), i.getAttribute('value'), i.getAttribute('data-act')]),
    [['Slots', '10', 'slotkey:slots'], ['This Mac', '4', 'cellkey:local'], ['On the other machine', '6', 'cellkey:remote'], ['On Railway', '2', 'cellkey:burst']]);
});

const enter = (act, value, key = 'Enter') => {
  const el = { dataset: { act }, tagName: 'INPUT', value, getAttribute: n => (n === 'value' ? 'old' : null) };
  const took = dispatcher.dispatch('keydown', { key, target: { closest: sel => (sel === '[data-act]' ? el : null) }, preventDefault() {} });
  return { took, el };
};

test('Enter in Slots and in a Cells count saves the typed number; text that is no number puts the count back', async () => {
  const env = makeEnv(engineRoutes({ extra: { 'GET cells': cells(4, 6), 'POST config': {}, 'PUT config/slots': {}, 'GET config': { slots: 10 }, 'GET integrations': [], 'GET roles': [] } }));
  S.cells = cells(4, 6); S.stats = { slots: { total: 10, used: 1 } }; S.config = { slots: 10 };
  const a = enter('slotkey:slots', '99'); await wait(40);
  assert.equal(a.el.value, String(MAX_SLOTS), 'the field shows the count it sends');
  const b = enter('cellkey:local', '7'); await wait(40);
  const c = enter('cellkey:remote', 'many'); await wait(40);
  assert.equal(c.el.value, 'old', 'no number: the count it had');
  assert.equal(enter('slotkey:slots', '3', 'a').took, false, 'other keys are typing');
  assert.deepEqual(env.sent('POST', /^config$/).map(x => x.body), [{ slots: MAX_SLOTS }]);
  assert.deepEqual(env.sent('PUT', /^config\/slots$/).map(x => x.body), [{ total: 13, remote: 6 }]);
  assert.equal(b.took, true);
});

test('Enter in a work stream\'s count saves it, up to the most its + reaches', async () => {
  await wait(25);
  const lanes = structuredClone(LANES);
  const env = makeEnv(engineRoutes({ tickets: [T('P', null, 'running')], extra: { 'GET lanes': () => lanes, 'POST lanes/web': body => { lanes.lanes[0].slots = body.slots; return {}; } } }));
  env.loc.hash = '#/graph/web';
  await load();
  const max = streamSlots(S.laneCfg, 'web', S.stats).max;
  const a = enter('lslotin:web', '40'); await wait(40);
  assert.equal(a.el.value, String(max), 'kept at the most');
  enter('lslotin:web', 'x'); await wait(40);
  assert.deepEqual(env.sent('POST', /^lanes/).map(c => [c.path, c.body]), [['lanes/web', { slots: max }]]);
  assert.doesNotMatch(title(graphHtml(data, { ws: 'web', slotsOf: () => ss })), /slin|slnum/, 'the title card has no typed count');
  assert.match(setupHtml({ page: 'streams', laneCfg: cfg, stats: { slots: { used: 3, total: 6 } } }), /<input class="slin"[^>]*data-act="lslotin:web"/, 'Settings keeps it');
});

