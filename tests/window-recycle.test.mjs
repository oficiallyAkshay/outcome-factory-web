// The window lets go of its page memory (ctl/recycle.js): the app reloads a page nobody is using, so what the page held is freed.
// Before the reload the page keeps its typed drafts and open note boxes; after it, they are back, and the route is restored by the router.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { S } from '../web/core/store.js';
import { keepPlace, restorePlace } from '../web/ctl/recycle.js';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), key: () => null, length: 0 }; };

test('drafts and open note boxes come back after the page is reloaded', () => {
  const st = memory();
  S.draft = { 'T-1': 'a typed answer', 'T-2': '' }; S.noteOpen = { 'T-1': true, 'T-3': false };
  keepPlace(st);
  S.draft = {}; S.noteOpen = {}; // the reload: a fresh page
  restorePlace(st);
  assert.deepEqual(S.draft, { 'T-1': 'a typed answer' });
  assert.deepEqual(S.noteOpen, { 'T-1': true });
  S.draft = {}; restorePlace(st); // read once: a second reload with nothing typed starts clean
  assert.deepEqual(S.draft, {});
});

test('a blocked store keeps nothing and breaks nothing', () => {
  const bad = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); }, removeItem() { throw new Error('x'); } };
  S.draft = { a: 'b' };
  assert.doesNotThrow(() => { keepPlace(bad); restorePlace(bad); });
});

test('the app recycles an unused page on a timer, after keeping its place', () => {
  const src = read('mac/main.swift');
  assert.match(src, /func recycleIfIdle\(/);
  assert.match(src, /window\.of\?\.keep\(\)/);
  assert.match(read('web/ctl/native.js'), /keep: /);
  assert.match(src, /ok as\? Bool == true/);
});

test('a page that grows past its ceiling is reloaded once the person leaves it, by the same keep call', () => {
  assert.match(read('mac/core.swift'), /enum PageMemory/);
  assert.match(read('mac/core.swift'), /ceiling: UInt64 = 150 << 20/);
  const src = read('mac/main.swift');
  assert.match(src, /PageMemory\.due\(/);
  assert.match(src, /_webProcessIdentifier/);
  assert.match(src, /proc_pid_rusage/);
});

test('a page whose web process passes a hard ceiling is reloaded even while it is in use', () => {
  const core = read('mac/core.swift');
  assert.match(core, /hardCeiling: UInt64 = 600 << 20/);
  assert.match(core, /f >= hardCeiling/);
  assert.match(read('mac/tests/main.swift'), /keyWindow: true, idle: 5\), "a page past the hard ceiling is reloaded/);
});
