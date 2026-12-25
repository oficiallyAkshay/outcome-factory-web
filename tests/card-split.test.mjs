// The card split (front-end audit M4, W3, W4, ST4): a pure model and view, one scheduler, a scribble that runs only while a canvas exists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { same } from './helpers/same.mjs';
import { execFileSync } from 'node:child_process';
import { outcomes } from '../web/model/outcomes.js';
import { cardModel as pureModel, READING_STEPS } from '../web/model/card.js';
import { cardHtml as pureHtml } from '../web/card/view.js';
import { createScribble } from '../web/card/scribble.js';
import { createTicker } from '../web/card/tick.js';

const T = (id, parent, stage, extra = {}) => ({ id, parent, stage, title: id, body: '', updated: 1, ...extra });
const by = Object.fromEntries(outcomes([T('P', null, 'running', { body: 'Done when\n- one\n' }), T('a', 'P', 'waiting', { line: 1 }), T('b', 'P', 'running', { line: 1, now: { label: 'Build' } })], { now: 5 }).map(o => [o.id, o]));

test('the model is pure: same input and ctx, same output; the page state comes only through ctx', () => {
  const asking = new Set(['a']), ctx = { asking, reading: new Map(), paused: false };
  const m1 = pureModel(by.P, by, { ctx }), m2 = pureModel(by.P, by, { ctx });
  assert.deepEqual(m1, m2);
  assert.equal(m1.asks, 1);
  assert.equal(pureModel(by.P, by, { ctx: { asking: new Set(), reading: new Map(), paused: false } }).asks, 0);
  assert.equal(pureModel(by.P, by).asks, 1, 'default ctx is empty (no filter)');
  // No module variable carries a ctx from one call to the next: a call with a ctx leaves the next call without one untouched.
  pureModel(by.P, by, { ctx: { asking: new Set(), reading: new Map([['a', { at: 1 }]]), paused: true } });
  assert.deepEqual(pureModel(by.P, by), m1, 'the default call is unchanged after a call with another ctx');
});

test('the model reads the paused factory and the answers being read from ctx only', () => {
  assert.equal(pureModel(by.P, by, { ctx: { asking: null, reading: new Map(), paused: true } }).signed, false, 'a paused factory does not sign the card');
  const reading = new Map([['a', { at: 1 }]]);
  assert.ok(pureModel(by.P, by, { ctx: { asking: null, reading, paused: false } }).reviews.some(r => r.id === 'a' && r.steps === READING_STEPS));
  assert.ok(!pureModel(by.P, by).reviews.some(r => r.id === 'a'), 'no ctx, no answer being read');
});

test('the view is deterministic: same model and clock, same HTML, with no document', () => {
  const m = pureModel(by.P, by, { ctx: { asking: null, reading: new Map(), paused: false } });
  same(pureHtml(m, 1000), pureHtml(m, 1000));
  // It reads no global: with the page, the clock and the style reader all throwing, it still draws the same HTML.
  const trap = () => { throw new Error('the view read a global'); };
  const saved = { document: globalThis.document, window: globalThis.window, getComputedStyle: globalThis.getComputedStyle, now: Date.now };
  Object.defineProperty(globalThis, 'document', { get: trap, configurable: true });
  Object.defineProperty(globalThis, 'window', { get: trap, configurable: true });
  Object.defineProperty(globalThis, 'getComputedStyle', { get: trap, configurable: true });
  Date.now = trap;
  try { same(pureHtml(m, 1000), pureHtml(m, 1000)); } finally {
    for (const k of ['document', 'window', 'getComputedStyle']) { delete globalThis[k]; if (saved[k] !== undefined) globalThis[k] = saved[k]; }
    Date.now = saved.now;
  }
});

// A fake document with a list of canvases, and a fake animation frame queue.
function fake() {
  const cv = () => ({ clientWidth: 20, width: 0, height: 0, getContext: () => new Proxy({}, { get: (_, k) => (k === 'clearRect' || k === 'beginPath' || k === 'moveTo' || k === 'lineTo' || k === 'stroke' ? () => {} : undefined), set: () => true }) });
  const d = { canvases: [], listeners: {}, queries: 0, documentElement: {},
    querySelectorAll() { return this.canvases; }, querySelector() { return this.canvases[0] ?? null; },
    addEventListener(t, f) { (this.listeners[t] ??= []).push(f); } };
  const q = []; let nid = 0, acc = 0;
  const raf = f => { q.push(f); return ++nid; };
  const step = t => { const f = q.shift(); f?.(t); return !!f; };
  return { d, cv, q, raf, step, accentReads: () => acc, readAccent: () => { acc++; return '#abc'; } };
}

test('the scribble loop runs only while a canvas.oc-anim exists, stops by itself, and restarts on wake', () => {
  const f = fake(), s = createScribble({ doc: f.d, raf: f.raf, caf: () => {}, reduce: () => false, readAccent: f.readAccent, rand: () => .5 });
  assert.equal(s.wake(), false); assert.equal(f.q.length, 0, 'no canvas: nothing is scheduled');
  f.d.canvases = [f.cv()];
  assert.equal(s.wake(), true); assert.equal(s.running, true); assert.equal(s.wake(), false, 'a second wake does not stack a frame');
  f.step(16); f.step(32); f.step(48);
  assert.equal(s.running, true); assert.equal(f.q.length, 1);
  assert.equal(f.accentReads(), 1, 'the accent was read once per start, not per frame');
  f.d.canvases = [];
  f.step(64);
  assert.equal(s.running, false); assert.equal(f.q.length, 0, 'the loop ended when the last canvas went');
  f.d.canvases = [f.cv()];
  assert.equal(s.wake(), true); assert.equal(f.accentReads(), 2);
  f.d.listeners['of:accent'][0](); assert.equal(f.accentReads(), 3, 'an of:accent event re-reads the accent');
});

test('the ticker is one interval that runs each task on its own multiple', () => {
  let made = 0, fn = null, cleared = 0;
  const t = createTicker({ setInt: f => { made++; fn = f; return 7; }, clearInt: () => { cleared++; } });
  const hits = { a: 0, b: 0, c: 0 };
  t.add(() => hits.a++, 1000); t.add(() => hits.b++, 4000); t.add(() => hits.c++, 400);
  t.start(); t.start(); assert.equal(made, 1);
  for (let i = 0; i < 8; i++) fn();
  assert.deepEqual(hits, { a: 8, b: 2, c: 8 });
  t.stop(); assert.equal(cleared, 1); assert.equal(t.running, false);
});

test('importing the card starts no timer, no animation frame and no observer', () => {
  // A fresh process, so the modules really load for the first time with counters in place of the timers and the observer.
  const code = `
    const n = { setInterval: 0, setTimeout: 0, requestAnimationFrame: 0, MutationObserver: 0 };
    globalThis.setInterval = () => { n.setInterval++; return 0; };
    globalThis.setTimeout = () => { n.setTimeout++; return 0; };
    globalThis.requestAnimationFrame = () => { n.requestAnimationFrame++; return 0; };
    globalThis.MutationObserver = class { constructor() { n.MutationObserver++; } observe() {} };
    for (const f of ['model/card.js', 'card/view.js', 'card/hover.js', 'card/steps.js', 'card/tick.js', 'card/scribble.js']) await import(process.argv[1] + f);
    console.log(JSON.stringify(n));`;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code, new URL('../web/', import.meta.url).href], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(out), { setInterval: 0, setTimeout: 0, requestAnimationFrame: 0, MutationObserver: 0 });
});
