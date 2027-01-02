import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { cellOf, segOf, CELLS, CELL_WORD, cellWord } from '../web/model/cells.js';
import { stageWord } from '../web/model/words.js';
import { outcomes } from '../web/model/outcomes.js';
import { cardHtml } from '../web/card/view.js';
import { cellHtml } from '../web/ui/cells.js';
import { nodeCell, segOfStages } from '../web/graph/render.js';
import { stageCell, outcomeSeg as viewSeg } from '../web/views/shared.js';
import { ticketCell as planCell } from '../web/views/plan.js';
import { cardModel, ctx as pageCtx, resetCtx } from './helpers/ctx.mjs';
import { ticketRow } from './helpers/rows.mjs';

const STAGES = ['done', 'running', 'waiting', 'held', 'stopped', 'ready', 'new'];
const letterOf = html => html.match(/class="c ([a-z])"/)[1];
const T = (id, stage, extra = {}) => ticketRow(id, undefined, stage, extra);

test('the alphabet and its words cover each other', () => {
  assert.equal(CELLS, 'drapqgxn');
  assert.deepEqual(Object.keys(CELL_WORD).sort(), [...CELLS].sort());
});

test('cellOf: every stage, every context', () => {
  const t = id => T(id, 'x');
  assert.equal(cellOf(T('a', 'done')), 'd');
  assert.equal(cellOf(T('a', 'done'), { live: new Set(), asking: new Set() }), 'd');
  assert.equal(cellOf(T('a', 'running')), 'r', 'no live set: a running ticket counts as run');
  assert.equal(cellOf(T('a', 'running'), { live: new Set(['a']) }), 'r');
  assert.equal(cellOf(T('a', 'running'), { live: new Set(['b']) }), 'p');
  assert.equal(cellOf(T('a', 'waiting')), 'q');
  assert.equal(cellOf(T('a', 'waiting'), { asking: new Set(['a']) }), 'q');
  assert.equal(cellOf(T('a', 'waiting', { explain: 'waits for checks on pull request 12' }), { asking: new Set(['b']) }), 'g');
  assert.equal(cellOf(T('a', 'waiting'), { asking: new Set(['a']), reading: new Map([['a', {}]]) }), 'a', 'your answer is being read');
  assert.equal(cellOf(T('a', 'waiting', { explain: 'waits for checks on pull request 12' }), { asking: new Set(['b']), reading: new Map([['b', {}]]) }), 'g', 'only the answered ticket reads');
  assert.equal(cellOf(T('a', 'waiting'), { asking: new Set(['a']), reading: new Map() }), 'q', 'the read ended: back to the tracker cell');
  for (const s of ['done', 'running', 'held', 'stopped', 'ready']) assert.notEqual(cellOf(T('a', s), { reading: new Map([['a', {}]]) }), 'a', `only a waiting ticket reads: ${s}`);
  assert.equal(cellOf(T('a', 'waiting', { explain: 'waits for checks on pull request 12' }), { asking: new Set(['b']), paused: true }), 'g');
  assert.equal(cellOf(T('a', 'held', { why: 'waits for checks on pull request 12' })), 'g');
  assert.equal(cellOf(T('a', 'held')), 'p', 'a reason not read names no GitHub work');
  assert.equal(cellOf(T('a', 'stopped')), 'x');
  assert.equal(cellOf(T('a', 'stopped', { intent: 'cancelled' })), 'n');
  for (const s of ['ready', 'new', 'open', undefined]) assert.equal(cellOf(T('a', s)), 'n');
  assert.equal(cellOf(null), 'n'); assert.ok(t);
  assert.equal(segOf(STAGES.map((s, i) => T(`k${i}`, s, { why: 'waits for checks on pull request 12' }))), 'drqgxnn');
});

const CTXS = [
  {}, { live: new Set() }, { live: new Set(['a']) }, { live: new Set(['b']) },
];

test('graph, view, plan and logic draw the same letter for every stage and engine-run case', () => {
  for (const stage of STAGES) for (const ctx of CTXS) {
    const t = T('a', stage), want = cellOf(t, ctx), live = ctx.live?.has('a') && stage === 'running';
    // graph: 'live' is a ticket with an engine run; a graph without a live set sees only tracker stages
    if (ctx.live) { assert.equal(nodeCell(live ? 'live' : stage), want, `graph ${stage}`); assert.equal(segOfStages([live ? 'live' : stage]), want, `graph seg ${stage}`); }
    // view: the ticket cell and the rail's marks
    if (ctx.live) assert.equal(letterOf(stageCell(t, !!live)), want, `view ${stage}`);
    assert.equal(viewSeg({ kids: [t], live: live ? [{ t }] : [] }), cellOf(t, { live: live ? new Set(['a']) : new Set() }), `view seg ${stage}`);
    // plan
    if (ctx.live) assert.equal(letterOf(planCell(t, ctx.live)), want, `plan ${stage}`);
  }
});

test('the card draws the same letter, with the page asking and reading sets as its context', () => {
  const cases = [{}, { asking: new Set() }, { asking: new Set(['a']) }, { asking: new Set(['b']) }, { asking: new Set(['a']), reading: new Map([['a', { at: 1 }]]) }];
  try {
    for (const stage of STAGES) for (const ctx of cases) {
      pageCtx.asking = ctx.asking ?? null; pageCtx.reading = ctx.reading ?? new Map();
      const ts = [T('P', 'ready', { body: 'Done when\n- one\n' }), T('a', stage, { parent: 'P', line: 1 })];
      const runs = ts.filter(t => t.stage === 'running').map(t => ({ ticket: t.id, state: 'running' }));
      const by = Object.fromEntries(outcomes(ts, { now: 5, runs }).map(o => [o.id, o]));
      const got = cardModel(by.P, by).lines[0].cells.find(c => c.id === 'a')?.c;
      assert.equal(got, cellOf(ts[1], ctx), `card ${stage} ${JSON.stringify([...(ctx.asking ?? [])])}`);
    }
  } finally { resetCtx(); }
});

test('the outcome seg uses the same letters', () => {
  const ts = [T('P', 'ready', { body: 'Done when\n- one\n' }), ...STAGES.map((s, i) => T(`k${i}`, s, { parent: 'P' }))];
  assert.equal(outcomes(ts)[0].seg, segOf(ts.slice(1)));
});

test('cellHtml: the letter is the class; a running and a GitHub cell hold the light; a label names it; a number shows', () => {
  for (const c of CELLS) assert.equal(cellHtml(c).includes('class="trace"'), 'rag'.includes(c), c);
  assert.equal(cellHtml('d'), '<i class="c d" aria-hidden="true"></i>');
  assert.equal(cellHtml('q', { label: 'Needs you' }), '<i class="c q" role="img" aria-label="Needs you"></i>');
  assert.match(cellHtml('n', { num: 3 }), />3<\/i>$/);
  assert.match(cellHtml('r'), /<svg class="trace"/);
  assert.equal(cellHtml('r'), cellHtml('r'), 'the same string on every draw');
});

test('css: each letter has one rule block that sets its look, in cells.css; no other file defines a cell look or a second light', () => {
  const css = f => readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8');
  const rules = s => [...s.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].trim(), body: m[2] }));
  const cells = css('cells.css');
  for (const c of CELLS) {
    const own = rules(cells).filter(r => r.sel.split(',').some(x => x.trim() === `.c.${c}`) && /--cell-bg:/.test(r.body));
    assert.equal(own.length, 1, `.c.${c} sets --cell-bg once`);
  }
  for (const f of readdirSync(new URL('../web/', import.meta.url)).filter(f => f.endsWith('.css') && f !== 'cells.css')) {
    const s = css(f);
    assert.doesNotMatch(s, /--cell-(bg|ring|mark|glyph|after|light):[^;}]*[;}]/, `${f} must not define a cell look`);
    assert.doesNotMatch(s, /\.oc-tk\.c-[a-z]\b|--cell-r\b|oc-sweep/, `${f}: one family (.c.<letter>), one light (.trace), one radius token (--r-cell)`);
  }
  // rulings: running is the accent everywhere, done the one grey look, no green override
  assert.match(cells, /\.c\.r \{[^}]*--cell-light:var\(--acc\)/);
  assert.match(cells, /\.c\.p \{[^}]*--cell-bg:transparent;[^}]*var\(--wait-mark\)/); // waits for a slot or to restart: never the running accent
  assert.match(cells, /\.c\.d \{[^}]*--cell-bg:var\(--done\)/);
  assert.doesNotMatch(css('graph.css'), /\.c\.d \{[^}]*var\(--ok\)/);
  assert.doesNotMatch(cells, /var\(--ok\)/);
});

test('every class the cell CSS names is one cellHtml produces, and every class cellHtml makes is styled', () => {
  const cells = readFileSync(new URL('../web/cells.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/url\("[^"]*"\)/g, '');
  const inCss = new Set([...cells.matchAll(/\.([a-zA-Z_][\w-]*)/g)].map(m => m[1]));
  const made = new Set();
  for (const l of CELLS) for (const html of [cellHtml(l), cellHtml(l, { label: 'x', num: 1, asked: true })]) for (const m of html.matchAll(/class="([^"]*)"/g)) m[1].split(/\s+/).forEach(c => made.add(c));
  for (const k of ['of', 'claude', 'codex', 'gemini', 'github', 'spillproof', 'poolshark']) for (const m of cellHtml('r', { holder: { key: k, word: k } }).matchAll(/class="([^"]*)"/g)) m[1].split(/\s+/).forEach(c => made.add(c));
  for (const k of ['proof', 'review']) made.add(`k-${k}`); // the footer's strip passes them in (slot-cells.js)
  for (const c of inCss) assert.ok(made.has(c), `cells.css names .${c} but cellHtml never makes it`);
  for (const c of made) assert.ok(inCss.has(c), `cellHtml makes .${c} but cells.css never styles it`);
});

test('one word table: CELL_WORD names every letter, stageWord and the card tip read it, and no other table of cell words exists', () => {
  assert.equal(stageWord('stopped'), cellWord('x'));
  assert.equal(stageWord('waiting'), cellWord('q'));
  assert.equal(stageWord('cancelled'), 'Cancelled');
  for (const c of CELLS) assert.equal(cellWord(c).toLowerCase(), CELL_WORD[c]);
  pageCtx.reading = new Map([[`k${CELLS.indexOf('a')}`, { at: 1 }]]);
  const html = cardHtml(cardModel(...(() => { const ts = [T('P', 'ready', { body: 'Done when\n- one\n' }), ...[...CELLS].map((c, i) => T(`k${i}`, { d: 'done', r: 'running', a: 'waiting', p: 'running', q: 'waiting', g: 'held', x: 'stopped', n: 'ready' }[c], { parent: 'P', line: 1, why: 'waits for checks on pull request 12' }))]; const by = Object.fromEntries(outcomes(ts, { runs: ts.filter((t, j) => t.stage === 'running' && t.id !== `k${CELLS.indexOf('p')}`).map(t => ({ ticket: t.id, state: 'running' })) }).map(o => [o.id, o])); return [by.P, by]; })()));
  resetCtx();
  for (const w of ['Done', 'Running', 'Reading your answer', 'Needs you', 'Waits on a merge or a check', 'Failed', 'Not started']) assert.ok(html.includes(`>${w}</b>`), `the card tip says "${w}"`);
  assert.doesNotMatch(html, /undefined/);
  for (const f of ['card/view.js', 'model/words.js', 'model/cells.js', 'views/shared.js', 'graph/render.js']) assert.doesNotMatch(readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8'), /(const|let) (WORD|STAGE_WORDS)\b/, f);
});
