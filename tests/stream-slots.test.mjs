// Each work stream's graph shows its slots in use of its count and sets the count; Settings shows the same number; a stream the
// factory holds below its count (the factory's total, heat, or other streams in the rest) says so.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeLanes, streamSlots } from '../web/model/lanes.js';
import { graphHtml } from '../web/views/graph-chrome.js';
import { setupHtml } from '../web/views/setup.js';
import { S } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import '../web/ctl/lanes.js';
import { load } from '../web/ctl/load.js';
import { makeEnv, engineRoutes, T } from './fe-env.mjs';

const realSetTimeout = globalThis.setTimeout;
const wait = ms => new Promise(r => realSetTimeout(r, ms));
afterEach(() => wait(20));

const LANES = { key: 'repo', total: 6, cap: 6, pools: [], lanes: [
  { id: 'web', values: ['web'], slots: 4, used: 2, mode: 'live' },
  { id: 'docs', values: ['docs'], slots: 0, used: 0, mode: 'live' },
  { id: 'rest', values: [], slots: 3, used: 1, mode: 'live', catchAll: true },
] };
const cfg = normalizeLanes(LANES).cfg;

test('a stream\'s slots: in use of its count, settable from 0 to the machine total', () => {
  assert.deepEqual([cfg.total, cfg.cap], [6, 6], 'the lanes route\'s totals are kept');
  assert.deepEqual(streamSlots(cfg, 'web', { slots: { used: 3, total: 6 } }), { id: 'web', used: 2, slots: 4, max: 6, can: 4, held: '', note: '' });
  assert.equal(streamSlots(cfg, 'nope'), null);
  assert.equal(streamSlots(null, 'web'), null);
});

test('a stream held below its count says why: the factory\'s total, heat, other streams, or no slots', () => {
  const total = streamSlots(cfg, 'web', { slots: { used: 2, total: 3 } });
  assert.deepEqual([total.can, total.held], [3, 'Can use 3 of 4: the factory has 3 slots']);
  const hot = streamSlots(cfg, 'web', { slots: { used: 2, total: 3 }, heat: { reason: 'hot', total: 3, settings: 6 } });
  assert.deepEqual([hot.can, hot.held], [3, 'Can use 3 of 4: Mac is hot, the factory runs 3']);
  const busy = streamSlots(cfg, 'web', { slots: { used: 5, total: 6 } });
  assert.deepEqual([busy.can, busy.held], [3, 'Can use 3 of 4: other streams use 3 of 6']);
  assert.equal(streamSlots(cfg, 'docs', {}).held, 'No slots: its work waits until it has one');
  assert.equal(streamSlots(cfg, 'rest', { slots: { used: 1, total: 1 } }).held, 'Can use 1 of 3: the factory has 1 slot', 'one slot is one slot');
});

const data = { nodes: [{ id: 'o1', key: 'P', kind: 'outcome', title: 'One', asks: 0, live: [] }], links: [], columns: [], lanes: true, streams: [{ id: 'web' }, { id: 'docs' }] };
const header = h => h.match(/<div class="gfloat gtools gtitle[^"]*">[^]*?<div class="gfloat gcam gbar"/)[0];
const card = (ss, more = {}) => header(graphHtml(data, { ws: 'web', slotsOf: id => (id === 'web' ? ss : null), ...more })).match(/<div class="wset">[^]*/)[0]; // the open stream's controls, under the switcher

test('the stream\'s graph shows its slots after its pause as cells, with − and + at the card\'s right edge; the graph of all does not', () => {
  const ss = streamSlots(cfg, 'web', { slots: { used: 3, total: 6 } });
  const h = card(ss, { wsPause: { id: 'web', off: false, label: 'workstream' } });
  assert.match(h, /^<div class="wset"><button[^>]*class="hstate"[^]*<\/button><span class="wscells"><span class="cells wslots" role="img" aria-label="2 of 4 slots in use"/, 'after the pause');
  assert.equal((h.match(/class="c r/g) ?? []).length, 2, 'one running cell per slot in use');
  assert.equal((h.match(/class="c n/g) ?? []).length, 2, 'one well per free slot');
  assert.doesNotMatch(h, /slnum|slin|slwhy|<input/, 'no "N of M slots" text and no typed count on this card');
  assert.match(h, /<\/span><\/span><button type="button" class="tbtn slstep" data-act="lslot:web:3" aria-label="One fewer slot for Web">−<\/button><button type="button" class="tbtn slstep" data-act="lslot:web:5" aria-label="One more slot for Web">\+<\/button><\/div>/, '− and + close the row, after the cells');
  const held = card(streamSlots(cfg, 'web', { slots: { used: 2, total: 3 }, heat: { reason: 'hot', total: 3, settings: 6 } }));
  assert.match(held, /aria-label="Can use 3 of 4: Mac is hot, the factory runs 3" title="Can use 3 of 4: Mac is hot, the factory runs 3"/, 'the reason is in the cells\' hover');
  assert.equal((held.match(/class="c n held/g) ?? []).length, 1, 'the slot heat holds back is a held well');
  assert.match(card({ ...ss, slots: 6, max: 6 }), /data-act="lslot:web:7" aria-label="One more slot for Web" disabled/, 'never past the machine total');
  const all = graphHtml(data, { slotsOf: () => ss });
  assert.doesNotMatch(all, /lslot:/, 'the graph of all streams: no slot of a stream to change');
  assert.equal((all.match(/class="tbtn slstep"[^>]*disabled/g) ?? []).length, 2, 'the ribbon still holds its minus and plus, held off');
});

test('Settings > Work streams shows each stream\'s count with the same control and its held line', () => {
  const html = setupHtml({ page: 'streams', laneCfg: cfg, stats: { slots: { used: 3, total: 6 } } });
  for (const [id, used, n] of [['web', 2, 4], ['docs', 0, 0], ['rest', 1, 3]]) assert.match(html, new RegExp(`data-act="lslot:${id}:${n + 1}"`), `${id} has its own + at ${n}`);
  assert.match(html, /2 of <input class="slin"[^>]*value="4"[^>]*> slots/);
  assert.match(html, /<span class="slwhy">· no slots, its work waits<\/span>/);
});

// Note: each row sized its own columns, so fields started at a new x on every row and a slot note pushed the field over the name.
test('Settings > Work streams: every row is a subgrid of the card\'s one set of columns, the slot note on its own line', () => {
  const html = setupHtml({ page: 'streams', laneCfg: cfg, stats: { slots: { used: 3, total: 6 } } });
  const rows = html.match(/<div class="st-row st-wrow[^"]*">/g) ?? [];
  assert.equal(rows.length, 3, 'one shared-column row for each stream, the catch-all too');
  assert.equal((html.match(/st-wrow st-wall/g) ?? []).length, 1, 'the catch-all keeps the columns, its words over name and field');
  assert.match(html, /<div class="st-row st-wrow"><div class="st-t"><b>Web<\/b><\/div><input class="inp st-in"[^>]*><span class="slots"/, 'name, field and slots are the row\'s own cells, no wrapper of their own');
  assert.doesNotMatch(html.slice(html.indexOf('st-ws')), /class="st-c"><input|class="st-c"><span class="slots"/);
  const css = readFileSync(new URL('../web/setup.css', import.meta.url), 'utf8');
  const rule = sel => css.match(new RegExp(`(?:^|[}\\n] *)${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`))?.[1] ?? '';
  assert.match(rule('.st-ws'), /grid-template-columns:\[name\][^;]*\[field\][^;]*\[cells\][^;]*\[count\][^;]*\[minus\][^;]*\[plus\]/, 'the card holds the columns');
  assert.match(rule('.st-ws > .st-wrow'), /grid-template-columns:subgrid/, 'each row takes the card\'s columns');
  assert.match(rule('.st-wrow .slots'), /grid-template-columns:subgrid/, 'the slot control takes them too');
  assert.match(rule('.st-wrow .st-in'), /grid-column:field/);
  assert.match(rule('.st-wrow .slwhy'), /grid-row:2[^}]*contain:inline-size/, 'the note is under the count and widens no column');
});

const click = act => dispatcher.dispatch('click', { target: { closest: sel => (sel === '[data-act]' ? { dataset: { act }, tagName: 'BUTTON' } : null) }, preventDefault() {}, stopPropagation() {} });

test('+ on the graph sets the stream\'s slots alone in the engine, at once on the page and in an open Settings draft', async () => {
  await wait(25);
  let lanes = structuredClone(LANES), seen = null, draft = null;
  const env = makeEnv(engineRoutes({ tickets: [T('P', null, 'running')], extra: { 'GET lanes': () => lanes, 'POST lanes/web': body => { seen = S.laneCfg.lanes.find(l => l.id === 'web').slots; draft = S.ldraft?.lanes.find(l => l.id === 'web').slots; lanes.lanes[0].slots = body.slots; return {}; } } }));
  env.loc.hash = '#/graph/web';
  await load();
  S.ldraft = { key: 'repo', lanes: cfg.lanes.map(l => ({ id: l.id, values: l.values.join(', '), slots: String(l.slots) })), pools: [] };
  await click('lslot:web:5'); await wait(30);
  assert.deepEqual(env.sent('POST', /^lanes/).map(c => [c.path, c.body]), [['lanes/web', { slots: 5 }]]);
  assert.equal(seen, 5, 'the new count shows before the engine answers');
  assert.equal(S.laneCfg.lanes.find(l => l.id === 'web').slots, 5, 'the engine\'s count after the read');
  assert.equal(draft, '5', 'an open draft takes the new count, so its Save never sends the old one back');
  assert.equal(S.hmsg, null);
});

test('a refused count goes back and says why', async () => {
  await wait(25);
  const env = makeEnv(engineRoutes({ tickets: [T('P', null, 'running')], extra: { 'GET lanes': structuredClone(LANES), 'POST lanes/web': { status: 400, json: { error: 'slots must be 0 to 6' } } } }));
  env.loc.hash = '#/graph/web';
  await load();
  await click('lslot:web:3'); await wait(30);
  assert.equal(env.sent('POST', /^lanes/).length, 1);
  assert.equal(S.laneCfg.lanes.find(l => l.id === 'web').slots, 4, 'back to the engine\'s count');
  assert.match(S.hmsg, /^Could not set the slots of web: /);
});

// The case: a stream of 4 slots runs 1 job; the Mac is hot, so the factory runs 3, and other streams hold
// the other 2. The header says why next to its count, and the cells it cannot use read as held, not free.
test('the cells say how many of the stream\'s slots can run and why, and the cells it cannot use are held', () => {
  const one = normalizeLanes({ ...LANES, lanes: LANES.lanes.map(l => (l.id === 'web' ? { ...l, used: 1 } : l)) }).cfg;
  const cellsOf = h => ({ run: (h.match(/class="c r/g) ?? []).length, free: (h.match(/class="c n"/g) ?? []).length, held: (h.match(/class="c n held/g) ?? []).length });
  const hot = streamSlots(one, 'web', { slots: { used: 3, total: 3 }, heat: { reason: 'hot', total: 3, settings: 6 } });
  assert.deepEqual([hot.can, hot.note], [1, 'Mac is hot, all 3 in use'], 'heat and the other streams\' jobs together');
  const hh = card(hot);
  assert.match(hh, /aria-label="Can use 1 of 4: Mac is hot, all 3 in use"/);
  assert.deepEqual(cellsOf(hh), { run: 1, free: 0, held: 3 }, 'no cell looks free when none can run');
  const busy = streamSlots(one, 'web', { slots: { used: 5, total: 6 } });
  assert.deepEqual([busy.can, busy.note], [2, 'other streams use 4 of 6']);
  const bh = card(busy);
  assert.match(bh, /aria-label="Can use 2 of 4: other streams use 4 of 6"/);
  assert.deepEqual(cellsOf(bh), { run: 1, free: 1, held: 2 });
  assert.doesNotMatch(hh + bh, /slwhy/, 'no words by the cells: the reason is their hover');
});

