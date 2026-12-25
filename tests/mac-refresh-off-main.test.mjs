// The Mac app's status refresh (every 5 seconds) runs off the main thread: on it, the notes, the milestones (they read the
// consent file) and the menu's board froze the window for 5 seconds and more. The main thread only takes the result.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const body = (src, start) => { // the braces of the block that opens on the line holding `start`
  let i = src.indexOf('{', src.indexOf(start)), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return src.slice(i, j + 1);
  }
  throw new Error(`no block at ${start}`);
};
const SLOW = ['Notes.diff', 'Usage.milestones', 'Board(', 'Usage.target', 'Consent.'];

test('a read works out its notes, milestones and board off the main thread', () => {
  const r = body(read('mac/monitor.swift'), 'func read()');
  assert.match(r, /Task\.detached/);
  const main = body(r, 'MainActor.run');
  for (const call of SLOW) {
    if (call !== 'Consent.') assert.ok(r.includes(call), `${call} in the read`);
    assert.ok(!main.includes(call), `${call} runs on the main thread`);
  }
});

test('the main thread takes the read as it is: no board, consent or milestone work in its handler', () => {
  const h = body(read('mac/main.swift'), 'monitor.onRead =');
  for (const call of SLOW) assert.ok(!h.includes(call), `${call} in the main thread's handler`);
  const item = read('mac/statusitem.swift'), show = body(item, 'func show(');
  assert.match(item, /func show\(_ b: Board\)/, 'the menu takes a ready board');
  assert.ok(!show.includes('Board('), 'the menu builds no board');
  assert.match(show, /guard b != board/, 'an unchanged board rebuilds nothing');
});

test('the daily summary checks it is due before it reads the consent file', () => {
  const f = body(read('mac/updater.swift'), 'static func sendIfDue');
  assert.ok(f.indexOf('Metrics.due') < f.indexOf('target != nil'), 'due first');
});
