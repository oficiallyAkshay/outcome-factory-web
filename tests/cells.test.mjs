// The running cell's light has one copy and no clock in its markup; the connection state and the planner's streaming
// message are two fields.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ticketRow as T } from './helpers/rows.mjs';
import { readFileSync } from 'node:fs';
import { trace, cellHtml, syncTraces, syncTracesSoon } from '../web/ui/cells.js';
import { graphCardHtml } from '../web/graph/render.js';
import { planTabHtml } from '../web/views/plan.js';
import { cardModel } from '../web/model/card.js';
import { cardHtml } from '../web/card/view.js';
import { outcomes } from '../web/model/outcomes.js';
import { graphData } from '../web/model/graph-data.js';


test('trace() is the same string on every call, with no time in it', async () => {
  const a = trace(); await new Promise(r => setTimeout(r, 15)); const b = trace();
  assert.equal(a, b);
  assert.doesNotMatch(a, /style=|--ph|Date/);
});

// Every page that draws a running cell: the markup holds the light and never an animation phase.
test('a running cell is the one trace() in every page, and no page writes a phase into it', () => {
  assert.ok(cellHtml('r').includes(trace()), 'the running cell holds the light');
  assert.ok(!cellHtml('d').includes('class="trace"'), 'only a running cell does');
  const ts = [T('P', null, 'running', { body: 'Done when\n- a\n' }), T('a', 'P', 'running', { line: 1, now: { label: 'Build' } }), T('b', 'P', 'done', { line: 1 })];
  const runs = [{ id: 'a#1', ticket: 'a', job: 'build', lane: 'a', state: 'running', started: 1000, ended: null, owner: 'controller:1:x' }];
  const draw = now => {
    const outs = outcomes(ts, { now, runs }), by = Object.fromEntries(outs.map(o => [o.id, o]));
    const g = graphData(outs, { now, ctx: { asking: null, reading: new Map(), paused: false } });
    return [cardHtml(cardModel(by.P, by), now), g.nodes.map(n => graphCardHtml(n)).join(''), planTabHtml(by.P, { runs, now, slots: 2 })].join('\n');
  };
  const a = draw(1e6), b = draw(1e6);
  assert.equal(a, b, 'the same input draws the same markup');
  assert.match(a, /class="c r[ "]/, 'the pages drew a running cell');
  assert.doesNotMatch(a, /--ph|animation-delay/);
});

test('the phase comes from the CSS animation start, not an animation-delay written per element', () => {
  assert.doesNotMatch(readFileSync(new URL('../web/app.css', import.meta.url), 'utf8'), /animation-delay:var\(--ph/);
});

test('syncTraces puts only the trace and lap animations on the timeline zero, once', () => {
  const mk = (animationName, startTime) => ({ animationName, startTime });
  const as = [mk('trace', 120), mk('lap', 33), mk('trace', 0), mk('fade', 50)];
  assert.equal(syncTraces({ getAnimations: () => as }), 2);
  assert.deepEqual(as.map(a => a.startTime), [0, 0, 0, 50]);
  assert.equal(syncTraces({ getAnimations: () => as }), 0);
});

test('a running card draws the same HTML however long the page has been open: the step text is the model\'s first step', () => {
  const ts = [T('P', null, 'running', { body: 'Done when\n- one\n', now: { label: 'Judging the done-when lines' } }), T('a', 'P', 'running', { line: 1, now: { label: 'Build', act: 'Editing web/logic.js' } })];
  const by = Object.fromEntries(outcomes(ts, { runs: ts.filter(t => t.stage === 'running').map(t => ({ ticket: t.id, state: 'running' })) }).map(o => [o.id, o]));
  const h1 = cardHtml(cardModel(by.P, by), 1000);
  const h2 = cardHtml(cardModel(by.P, by), 1000);
  assert.equal(h1, h2);
  assert.match(h1, /<span data-all="\[&quot;Judging the done-when lines&quot;\]">Judging the done-when lines<\/span>/, 'the step text is the first step');
});

test('the connection state and the planner message are two fields, both declared', async () => {
  const { makeState } = await import('../web/core/store.js');
  const s = makeState();
  assert.equal(s.live, 'loading'); assert.equal(s.chatLive, null);
});

test('the graph signature holds the markup as it is (a time is an empty span), and the cell times count in place', () => {
  const g = readFileSync(new URL('../web/graph/render.js', import.meta.url), 'utf8'), c = readFileSync(new URL('../web/card/hover.js', import.meta.url), 'utf8');
  assert.match(g, /JSON\.stringify\(\[scope, inner,/);
  assert.match(c, /fillTimes\(\)/);
});
test('new lights get their phase before the page paints: the sync runs after the write, not on the next frame', async () => {
  const a = { animationName: 'lap', startTime: 5000 }, doc = { getAnimations: () => [a] }, raf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 0; // no frame comes
  try { syncTracesSoon(doc); syncTracesSoon(doc); assert.equal(a.startTime, 5000, 'not in the middle of the write'); await null; assert.equal(a.startTime, 0); }
  finally { globalThis.requestAnimationFrame = raf; }
});
