import test from 'node:test';
import assert from 'node:assert/strict';
import { S, makeState, invalidate, afterDraw, onDraw, flush, drawWaiting, version } from '../web/core/store.js';
import { makeEnv } from './fe-env.mjs';

test('however often a draw is asked for, one draw runs on the next frame', () => {
  const env = makeEnv(), drew = [];
  onDraw(what => drew.push(what));
  for (let i = 0; i < 50; i++) invalidate();
  assert.deepEqual(drew, [], 'nothing draws before the frame');
  assert.equal(drawWaiting(), 'all');
  env.frame();
  assert.deepEqual(drew, ['all']);
  env.frame();
  assert.deepEqual(drew, ['all'], 'and none after it');
});

test('a bar draw is upgraded by a page draw in the same frame, never downgraded', () => {
  const env = makeEnv(), drew = [];
  onDraw(what => drew.push(what));
  invalidate('bar'); invalidate('bar'); env.frame();
  invalidate('bar'); invalidate('all'); invalidate('bar'); env.frame();
  assert.deepEqual(drew, ['bar', 'all']);
});

test('afterDraw runs once after the next draw, in the order given; flush draws now and the frame then does nothing more', () => {
  const env = makeEnv(), log = [];
  onDraw(() => log.push('draw'));
  invalidate(); afterDraw(() => log.push('focus1')); afterDraw(() => log.push('focus2'));
  flush();
  assert.deepEqual(log, ['draw', 'focus1', 'focus2']);
  env.frame();
  assert.deepEqual(log, ['draw', 'focus1', 'focus2'], 'the frame that was asked for finds nothing waiting');
  afterDraw(() => log.push('alone')); env.frame();
  assert.deepEqual(log.slice(3), ['draw', 'alone'], 'an afterDraw with no draw waiting still gets a (bar) draw');
});

test('a draw that asks for another draw gets it on the following frame, not in a loop', () => {
  const env = makeEnv(); let n = 0;
  onDraw(() => { if (n++ < 2) invalidate(); });
  invalidate(); env.frame();
  assert.equal(n, 3);
});

test('every field of S is declared in makeState, and a fresh state is independent of the last', () => {
  const a = makeState(), b = makeState();
  assert.notEqual(a.pick, b.pick); assert.notEqual(a.form, b.form);
  for (const k of ['tickets', 'asking', 'outs', 'chatLive', 'live', 'help', 'whyKey', 'metricsAt', 'gtab', 'gq', 'askOnly', 'linkErr', 'hmsg', 'railQ', 'origin', 'lastOut', 'tabRoutes', 'split', 'app', 'roles', 'qrows', 'ci', 'tmodal', 'redo', 'mm']) assert.ok(k in a, `S.${k} is declared`);
  assert.equal(a.live, 'loading');
  assert.equal(S.chatLive, null);
});

test('the store version moves on every invalidate (the view model is memoized on it)', () => {
  const v = version();
  invalidate();
  assert.ok(version() > v);
});
