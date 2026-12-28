// A running cell draws the mark of who holds the work (now.holder, now.agent) and names it on hover, on the rail, the graph and the card.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { holderOf, cellOf, HOLDER_WORD } from '../web/model/cells.js';
import { stageCell } from '../web/views/shared.js';
import { graphCardHtml } from '../web/graph/render.js';
import { cardModel } from '../web/model/card.js';
import { cardHtml } from '../web/card/view.js';
import { outcomes } from '../web/model/outcomes.js';
import { graphData } from '../web/model/graph-data.js';
import { ticketRow as T } from './helpers/rows.mjs';

const CASES = [
  [{ holder: 'outcome-factory' }, 'of', 'Outcome Factory'],
  [{ holder: 'agent', agent: 'claude-code' }, 'claude', 'Claude'],
  [{ holder: 'agent', agent: 'codex' }, 'codex', 'ChatGPT (Codex)'],
  [{ holder: 'agent', agent: 'gemini-cli' }, 'gemini', 'Gemini'],
  [{ holder: 'github' }, 'github', 'GitHub'],
  [{ holder: 'spillproof' }, 'spillproof', 'Spillproof'],
  [{ holder: 'poolshark' }, 'poolshark', 'Pool Shark'],
];

for (const [now, key, word] of CASES) {
  test(`${word} holds a running ticket: its mark and hover show on the rail, the graph and the card`, () => {
    const ts = [T('P', null, 'running', { body: 'Done when\n- a\n' }), T('a', 'P', 'running', { line: 1, now: { label: 'Build', ...now } })];
    const runs = [{ id: 'a#1', ticket: 'a', job: 'build', lane: 'a', state: 'running', started: 1000, ended: null, owner: 'c:1' }];
    const outs = outcomes(ts, { now: 1e6, runs }), by = Object.fromEntries(outs.map(o => [o.id, o]));
    assert.match(stageCell(ts[1], true), new RegExp(`class="c r h-${key}"[^>]*title="Running: ${word.replace(/[()]/g, '\\$&')}"`), 'rail');
    const g = graphData(outs, { focus: 'P', now: 1e6, ctx: { asking: null, reading: new Map(), paused: false } });
    const node = g.nodes.find(n => n.key === 'a' && n.kind === 'ticket');
    assert.match(graphCardHtml(node), new RegExp(`class="c r h-${key}"[^>]*title="Running: `), 'graph');
    const card = cardHtml(cardModel(by.P, by), 1e6);
    assert.match(card, new RegExp(`class="c r h-${key}[ "]`), 'card cell');
    assert.ok(card.includes(`Running</b>`) === false && card.includes(`: ${word}</b>`), 'card hover names the holder');
  });
}

test('no holder, an owner holder, or an agent with no logo draws no mark', () => {
  for (const now of [undefined, {}, { holder: 'owner' }, { holder: 'agent', agent: 'unknown-tool' }]) {
    assert.equal(holderOf({ now }, 'r'), null);
    assert.doesNotMatch(stageCell(T('a', 'P', 'running', { now }), true), / h-/);
  }
  assert.equal(holderOf({ now: { holder: 'github' } }, 'p'), null, 'only a running cell takes a holder mark');
});

test('a held ticket that waits on another ticket takes the plain waiting look, never the GitHub mark', () => {
  for (const why of ['waits for the schema ticket to finish', 'waits for a stop sign', 'waits for 09:00']) {
    assert.equal(cellOf({ id: 'a', stage: 'held', why }), 'p');
  }
  assert.equal(cellOf({ id: 'a', stage: 'held', why: 'waits for checks on pull request 4' }), 'g');
});

test('every holder has a mark in the stylesheet', () => {
  const css = readFileSync(new URL('../web/cells.css', import.meta.url), 'utf8');
  for (const [, key] of CASES) assert.match(css, new RegExp(`\\.c\\.r\\.h-${key} \\{`));
});

// A running cell with a holder is the holder's real logo on its own tile: no tint, no ring, no travelling light, nothing on top.
const TILES = { claude: '%23D97757', codex: '%23fff', gemini: '%23fff', github: '%238250DF', spillproof: '%23123c35', poolshark: '%230e2a33', of: '%23F2EFE9' };
for (const [key, tile] of Object.entries(TILES)) {
  test(`${key}: a running cell is its logo tile, with no tint or ring, its light turning outside`, async () => {
    const { cellHtml } = await import('../web/ui/cells.js');
    const html = cellHtml('r', { holder: { key, word: HOLDER_WORD[key] } });
    assert.match(html, /class="trace"/, 'the light stays');
    const css = readFileSync(new URL('../web/cells.css', import.meta.url), 'utf8');
    const rule = css.match(new RegExp(`\\.c\\.r\\.h-${key} \\{([^}]*)\\}`))[1];
    assert.match(rule, new RegExp(`--cell-bg:var\\(--hold-${key}\\) center/100% 100%`), 'the tile fills the cell');
    assert.match(rule, /--cell-ring:inset 0 0 0 0 transparent/, 'no ring');
    assert.doesNotMatch(rule, /acc/, 'no accent tint');
    const tileDef = css.match(new RegExp(`--hold-${key}:url\\("data:image/svg\\+xml,([^"]*)"\\)`))[1];
    assert.ok(tileDef.includes(tile), `tile colour ${tile}`);
    assert.doesNotMatch(css, new RegExp(`\\.c\\.r\\.h-${key}[^{]*::after`), 'nothing drawn on top');
  });
}
test('the light of a logo cell turns outside the logo, 2 px wide', () => {
  const css = readFileSync(new URL('../web/cells.css', import.meta.url), 'utf8');
  assert.match(css, /\.c\.r\[class\*=" h-"\] > \.trace rect \{ x:-2px; y:-2px; width:calc\(100% \+ 4px\)/);
  assert.match(css, /stroke-width:2px/);
  for (const f of ['app.css', 'graph.css']) assert.match(readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8'), /overflow:hidden; padding:3px; margin:-3px/);
});
test('Pool Shark stays on a cell for 2 seconds, a cell that stops running changes at once', () => {
  const ps = { id: 'hold1', now: { holder: 'poolshark' } }, cl = { id: 'hold1', now: { holder: 'agent', agent: 'claude' } };
  assert.equal(holderOf(ps, 'r', 1000).key, 'poolshark');
  assert.equal(holderOf(cl, 'r', 1800).key, 'poolshark', 'held at 0.8 s');
  assert.equal(holderOf(cl, 'r', 3100).key, 'claude', 'released after 2 s');
  assert.equal(holderOf(ps, 'r', 4000).key, 'poolshark');
  assert.equal(holderOf(cl, 'p', 4100), null, 'stopped: at once');
  assert.equal(holderOf(cl, 'r', 4200).key, 'claude');
});
test('a running cell with no holder keeps its light', async () => {
  const { cellHtml } = await import('../web/ui/cells.js');
  assert.match(cellHtml('r'), /class="trace"/);
});
