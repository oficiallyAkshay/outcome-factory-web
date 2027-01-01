// A running cell draws the mark of who holds the work (now.holder, now.agent) and names it on hover, on the rail, the graph and the card.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { holderOf, cellOf, HOLDER_WORD, stickHolders } from '../web/model/cells.js';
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

// A running cell with a holder is the holder's real logo on its own tile: no tint, no ring, nothing on top; its light turns outside the logo.
const TILES = { claude: '%23D97757', codex: '%23fff', gemini: '%23fff', github: '%238250DF', spillproof: '%23123c35', poolshark: '%230e2a33', of: '%23F2EFE9' };
for (const [key, tile] of Object.entries(TILES)) {
  test(`${key}: a running cell is its logo tile, with no tint or ring`, async () => {
    const { cellHtml } = await import('../web/ui/cells.js');
    const html = cellHtml('r', { holder: { key, word: HOLDER_WORD[key] } });
    assert.match(html, /class="trace"/, 'the light turns around the logo');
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
test('a running cell with no holder keeps its light', async () => {
  const { cellHtml } = await import('../web/ui/cells.js');
  assert.match(cellHtml('r'), /class="trace"/);
});

test('the Outcome Factory mark fills the middle of its tile, as the other logos do', () => {
  const css = readFileSync(new URL('../web/cells.css', import.meta.url), 'utf8');
  const [, k, x, y] = css.match(/--hold-of:[^;]*?translate\(12 12\) scale\(([\d.]+)\) translate\(-([\d.]+) -([\d.]+)\)/).map(Number);
  const box = [10, 110, 7.5, 112].map((v, i) => 12 + (v - (i < 2 ? x : y)) * k); // the mark's own left, right, top and bottom, on the 24 unit tile
  assert.ok(Math.abs(box[0] + box[1] - 24) < .1 && Math.abs(box[2] + box[3] - 24) < .1, 'centred');
  assert.ok(box[3] - box[2] > 15 && box[3] - box[2] < 17.5, 'the size of the other marks (0.66 of the tile)');
});

test('the light of a logo cell turns round the logo: a 2 px line that touches it, with no gap', () => {
  const css = readFileSync(new URL('../web/cells.css', import.meta.url), 'utf8');
  const rule = css.match(/\.c\.r\[class\*="h-"\] > \.trace rect \{([^}]*)\}/)?.[1];
  assert.ok(rule, 'a rule for the light of a logo cell');
  assert.match(rule, /x:-\.5px/); assert.match(rule, /y:-\.5px/);
  assert.match(rule, /width:calc\(100% \+ 1px\)/); assert.match(rule, /height:calc\(100% \+ 1px\)/);
  assert.match(rule, /rx:calc\(var\(--r-cell\) \+ \.5px\)/);
  assert.doesNotMatch(css, /stroke-width:(?!2px)\d/, 'the line stays 2 px');
  assert.match(css, /--trace-room:3px/);
});

test('rows that hide overflow leave 3 px of room and the narrow Home row keeps 4 px between cells', () => {
  const app = readFileSync(new URL('../web/app.css', import.meta.url), 'utf8');
  const graph = readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8');
  const home = readFileSync(new URL('../web/home.css', import.meta.url), 'utf8');
  assert.match(app, /\.cells \{[^}]*padding:var\(--trace-room\)[^}]*margin:calc\(-1 \* var\(--trace-room\)\)/);
  assert.match(graph, /\.wscells \{[^}]*padding:var\(--trace-room\)/);
  assert.doesNotMatch(home, /\.hx-name \.hx-cells, \.hx-name \.lcells \{ gap:var\(--s0\) \}/);
  assert.match(home, /\.hx-name \.hx-cells, \.hx-name \.lcells \{ gap:var\(--s1\) \}/);
});

test('the failed cell stays a black "!" on solid red', () => {
  const css = readFileSync(new URL('../web/cells.css', import.meta.url), 'utf8');
  assert.match(css, /\.c\.x \{ --cell-bg:var\(--bad\);[^}]*--cell-mark:var\(--acc-ink\); --cell-glyph:var\(--bang\)/);
});

test('Pool Shark: the hover and the logo tile', async () => {
  const { cellHtml } = await import('../web/ui/cells.js');
  assert.equal(holderOf({ now: { holder: 'poolshark' } }, 'r').word, 'Pool Shark');
  assert.match(cellHtml('r', { holder: holderOf({ now: { holder: 'poolshark' } }, 'r') }), /h-poolshark" title="Running: Pool Shark"/);
});

test('a logo stays at least 2 seconds, one turn of the light, before the next holder; a cell that stops changes at once', () => {
  const run = (holder, id = 'a') => ({ id, stage: 'running', now: { holder } });
  const mem = new Map();
  assert.equal(stickHolders([run('poolshark')], mem, 1000)[0].now.holder, 'poolshark');
  assert.equal(stickHolders([run('github')], mem, 1900)[0].now.holder, 'poolshark', 'held 0.9 s: still Pool Shark');
  assert.equal(stickHolders([run('github')], mem, 2999)[0].now.holder, 'poolshark', 'under 2 s since it appeared');
  assert.equal(stickHolders([run('github')], mem, 3000)[0].now.holder, 'github', 'after 2 s the next logo shows');
  assert.equal(stickHolders([run('spillproof')], mem, 3500)[0].now.holder, 'github', 'the new logo holds its own 2 s');
  assert.equal(stickHolders([{ id: 'a', stage: 'done' }], mem, 3600)[0].stage, 'done', 'a stopped cell changes at once');
  assert.equal(stickHolders([run('claude')], mem, 3601)[0].now.holder, 'claude', 'and starts fresh');
  const same = [run('claude', 'b')]; assert.equal(stickHolders(same, new Map(), 5), same, 'nothing to change: the same list');
});

test('a running ticket is the same cell on its card line, in the step panel (waiting row, Work, Timeline) and in the machine bar', async () => {
  const { outcomes } = await import('../web/model/outcomes.js'), { cardModel, ticketCell, ticketNow } = await import('../web/model/card.js');
  const { noCtx } = await import('../web/model/cells.js'), { tkHtml } = await import('../web/card/view.js'), { stepPanelHtml } = await import('../web/card/step-panel.js');
  const { cellRows } = await import('../web/slot-cells.js'), { setWaiting } = await import('../web/model/waiting.js'), { ticketRow } = await import('./helpers/rows.mjs');
  const live = JSON.parse(readFileSync(new URL('./fixtures/typed-proof-live.json', import.meta.url), 'utf8')).waiting;
  const now = { step: 'build/make', holder: 'agent', agent: 'claude-code' };
  const line = { line: 1, text: 'one', state: 'open', proof: live.proof, locked: false, waitsFor: 1, typedProof: live };
  const ts = [ticketRow('P', null, 'ready', { body: 'Done when\n- one\n', lines: [line] }), ticketRow('P-1', 'P', 'running', { line: 1, now })];
  const by = Object.fromEntries(outcomes(ts, { runs: [{ ticket: 'P-1', state: 'running' }] }).map(o => [o.id, o]));
  setWaiting({});
  try {
    const l = cardModel(by.P, by, { ctx: noCtx() }).lines[0], same = (h, where) => assert.match(h, /class="c r h-claude/, where);
    same(tkHtml(l.cells[0]), 'card line');
    const proof = stepPanelHtml(l, { tab: 'proof' });
    assert.match(proof, /data-tk-link="P-1"><i class="c r h-claude/, 'waiting row');
    for (const tab of ['work', 'timeline']) { const h = stepPanelHtml(l, { tab }); for (const m of h.matchAll(/class="c r([^"]*)"/g)) assert.match(m[1], /h-claude/, tab); }
    const cell = cellRows({ local: [{ ticket: 'P-1', title: 'x', step: 'build/land', since: 0 }], remote: [null] }, 1, null, id => ticketCell(id, by), id => ticketNow(id, by)).groups[0].cells[0];
    assert.equal(cell.holder?.key, 'claude', 'machine bar');
  } finally { setWaiting(null); }
});
