// The work stream dropdown shows the open count of the workstream tally, and the same paused or running mark as Home, for each work stream:
// both read the workstream tally (model/home.js homeData), and both draw the mark with one glyph (ui/pause.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outcomes } from '../web/model/outcomes.js';
import { homeData } from '../web/model/home.js';
import { homeHtml } from '../web/views/home.js';
import { demoData } from '../web/model/home-data.js';
import { graphData } from '../web/model/graph-data.js';
import { graphHtml } from '../web/views/graph-chrome.js';
import { normalizeLanes } from '../web/model/lanes.js';
import { ticketRow } from './helpers/rows.mjs';

// The shape GET /api/lanes answers (field names as the engine sends them; made-up stream names).
const lanes = normalizeLanes({ key: 'repo', total: 6, cap: 6, lanes: [
  { id: 'alpha', values: ['alpha-repo'], slots: 2, used: 1, mode: 'live' },
  { id: 'beta', values: ['beta-repo'], slots: 2, used: 0, mode: 'off' },
  { id: 'gamma', values: ['gamma-repo'], slots: 0, used: 0, mode: 'off' },
] }).cfg;
const T = (id, o = {}) => ticketRow(id, undefined, 'ready', o);
const DW = 'Done when\n- a\n';
const tickets = [
  // alpha: a compound outcome (P holds the child outcome C), and an outcome whose tickets are all done but whose line is not met.
  T('P', { lane: 'alpha', body: DW }), T('C', { parent: 'P', lane: 'alpha', body: DW }), T('c1', { parent: 'C', lane: 'alpha', stage: 'running' }),
  T('D', { lane: 'alpha', body: DW }), T('d1', { parent: 'D', lane: 'alpha', stage: 'done' }),
  T('E', { lane: 'alpha', body: DW }), T('e1', { parent: 'E', lane: 'alpha', stage: 'done' }),
  // beta: a scheduled audit with three weekly runs folded into it, and one plain outcome.
  T('A', { lane: 'beta', body: DW }), ...[1, 2, 3].flatMap(i => [T(`W${i}`, { parent: 'A', lane: 'beta', body: DW }), T(`w${i}`, { parent: `W${i}`, lane: 'beta' })]),
  T('B', { lane: 'beta', body: DW }), T('b1', { parent: 'B', lane: 'beta' }),
  // gamma: one reached outcome and one open one.
  T('G', { lane: 'gamma', body: DW, stage: 'done' }), T('H', { lane: 'gamma', body: DW }), T('h1', { parent: 'H', lane: 'gamma' }),
];
const runs = [{ ticket: 'c1', state: 'running', started: 1 }];
const outs = outcomes(tickets, { now: 10, runs });

// The list holds a row for each stream but the open one; the open one's own pause is the card's, so each stream is read from another's graph.
const menu = (paused = false, filter = 'open', ws = 'alpha') => {
  const data = graphData(outs, { lanes, ws, filter, now: 10 });
  return graphHtml(data, { ws, wsPause: paused ? { factory: true } : { id: ws, off: false, label: ws } });
};
const rows = (h, ids) => Object.fromEntries(ids.map(id => [id, h.match(new RegExp(`<div class="wsr[^"]*">(?:(?!<div class="wsr)[^])*?href="#/graph/@${id}"[^]*?</span>(?:<span class="kq|</div>)`))[0]]));
const menuRow = (h, id) => (rows(h, [id])[id]);
const homeRow = (h, id) => h.match(new RegExp(`<button[^>]*ws:(?:pause|resume):${id}"[^]*?</button>`))[0]; // the row's state mark
// Home's page data for the same tally: each stream is paused by its own mode.
const pageOf = tally => ({ ...demoData(0), demo: false, streams: tally.streams.map(s => ({ ...demoData(0).streams[0], id: s.id, name: s.name, paused: s.own, asks: 0 })) });
const svg = s => (s.match(/<svg[^]*?<\/svg>/)?.[0] ?? 'no svg mark').replace(/ width="\d+" height="\d+"/, '');

test('the dropdown and Home count the same open outcomes for each work stream, whatever the graph filter', () => {
  const home = homeData(outs, { laneCfg: lanes });
  const counts = Object.fromEntries(home.streams.map(s => [s.id, s.open]));
  assert.deepEqual(counts, { alpha: 3, beta: 2, gamma: 1 }, 'one per card on the stream graph: a folded child outcome is its parent card');
  for (const filter of ['open', 'asks', 'all']) {
    const dd = Object.fromEntries(graphData(outs, { lanes, ws: 'alpha', filter, now: 10 }).streams.map(s => [s.id, s.open]));
    assert.deepEqual(dd, counts, `dropdown under filter ${filter}`);
  }
});

test('the dropdown draws the same paused or running mark as Home for each work stream', () => {
  const hh = homeHtml(pageOf(homeData(outs, { laneCfg: lanes })), { now: 10 }), h = menu(), h2 = menu(false, 'open', 'beta');
  for (const id of ['beta', 'gamma']) assert.equal(svg(menuRow(h, id)), svg(homeRow(hh, id)), `${id}: one mark in both`);
  assert.equal(svg(menuRow(h2, 'alpha')), svg(homeRow(hh, 'alpha')), 'alpha: one mark in both');
  assert.match(menuRow(h, 'beta'), /aria-label="Resume Beta"[^]*<path /, 'a paused stream: the Play shape, as on Home');
  assert.match(menuRow(h2, 'alpha'), /aria-label="Pause Alpha"[^]*<rect /, 'a live stream: the Pause shape, as on Home');
  // Under the factory pause Home keeps each stream's own mark (the header says the factory pause once): so does the dropdown.
  const hp = homeHtml({ ...pageOf(homeData(outs, { laneCfg: lanes, paused: true })), paused: true }, { now: 10 }), mp = menu(true, 'open', 'beta');
  assert.equal(svg(menuRow(mp, 'alpha')), svg(homeRow(hp, 'alpha')));
});
