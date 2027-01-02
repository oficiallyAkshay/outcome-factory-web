import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEYS, kept, set, remove, getJson, setJson, saveRoute, loadRoute, loadTabRoutes, saveTabRoutes, seenAt, markSeen, pruneSeen, readLayout, writeLayout } from '../web/core/persist.js';

// A storage with the same surface as the browser's, kept in a Map.
const fake = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), key: i => [...m.keys()][i] ?? null, get length() { return m.size; }, m }; };
const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('full'); }, removeItem() { throw new Error('blocked'); }, key() { throw new Error('x'); }, length: 1 };

test('the stored key strings are the ones users already have', () => {
  assert.deepEqual({ ...KEYS, seen: KEYS.seen('A-1'), layout: KEYS.layout('all') }, {
    snapshot: 'of:snapshot', route: 'of.route', tabRoutes: 'of.tabroutes', accent: 'of.accent', name: 'of.name', cellNums: 'of.cellnums', cardShort: 'of.cardshort',
    hideDone: 'of.hidedone', meters: 'of.meters', meterRemote: 'of.meterremote', paneW: 'of.paneW', lastVersion: 'of.lastversion', light: 'of.light', seen: 'of.seen.A-1', layout: 'of.layout:all', textSizes: 'of.textsizes', lastWs: 'of.lastws', tourFrom: 'of.tour.from', pauseAll: 'of.pauseall', windowTimes: 'of.window-times', saveQueue: 'of.savequeue', roundTab: 'of.roundtab', kept: 'of.kept',
  });
  assert.ok(Object.isFrozen(KEYS));
});

test('kept, set and remove never throw', () => {
  const s = fake();
  assert.equal(kept('k', s), null);
  assert.equal(set('k', 5, s), true);
  assert.equal(kept('k', s), '5');
  remove('k', s);
  assert.equal(kept('k', s), null);
  assert.equal(kept('k', broken), null);
  assert.equal(set('k', 1, broken), false);
  assert.doesNotThrow(() => remove('k', broken));
  s.setItem('j', '{not json');
  assert.deepEqual(getJson('j', { a: 1 }, s), { a: 1 });
  setJson('j', { b: 2 }, s);
  assert.deepEqual(getJson('j', null, s), { b: 2 });
});

test('the route is kept in both stores and the session copy wins', () => {
  const ss = fake(), ls = fake();
  saveRoute('#/graph/@x', [ss, ls]);
  assert.equal(ls.getItem('of.route'), '#/graph/@x');
  ls.setItem('of.route', '#/old');
  assert.equal(loadRoute([ss, ls]), '#/graph/@x');
  saveRoute(null, [ss, ls]);
  assert.equal(loadRoute([ss, ls]), null);
});

test('tab routes merge across both stores', () => {
  const ss = fake(), ls = fake();
  saveTabRoutes({ graph: '#/graph', learning: '#/learning' }, [ls]);
  saveTabRoutes({ graph: '#/graph/@y' }, [ss]);
  assert.deepEqual(loadTabRoutes([ss, ls]), { graph: '#/graph/@y', learning: '#/learning' });
});

test('layouts round-trip and an emptied layout removes its key', () => {
  const s = fake();
  writeLayout(s, 'all', { a: [8, 16] });
  assert.deepEqual(readLayout(s, 'all'), { a: [8, 16] });
  assert.ok(s.m.has('of.layout:all'));
  writeLayout(s, 'all', {});
  assert.ok(!s.m.has('of.layout:all'));
});

test('seen keeps the newest 200 outcomes and leaves every other key alone', () => {
  const s = fake();
  s.setItem('of.accent', '#112233');
  for (let i = 0; i < 230; i++) markSeen(`O-${i}`, 1000 + i, s);
  assert.equal(seenAt('O-229', s), 1229);
  assert.equal(seenAt('nope', s), 0);
  assert.equal(pruneSeen(s), 30);
  assert.equal(seenAt('O-29', s), 0, 'the 30 oldest are gone');
  assert.equal(seenAt('O-30', s), 1030);
  assert.equal(s.getItem('of.accent'), '#112233');
  assert.equal(pruneSeen(s), 0);
  assert.equal(pruneSeen(broken), 0);
});

test('no file under web/ but core/persist.js names an of. storage key or reads a browser store', () => {
  const root = new URL('../web/', import.meta.url), hits = [];
  for (const f of readdirSync(root, { recursive: true })) {
    if (!/\.(m?js|html)$/.test(f) || f === 'core/persist.js') continue;
    const src = readFileSync(new URL(f, root), 'utf8');
    if (/['"`]of\.[a-z]|\b(localStorage|sessionStorage)\b/.test(src)) hits.push(f);
  }
  assert.deepEqual(hits, []);
});

test('"Waits on a check" is written in one file under web/, the one table of stage words', () => {
  const root = new URL('../web/', import.meta.url), hits = [];
  for (const f of readdirSync(root, { recursive: true })) {
    if (/\.(m?js|html)$/.test(f) && readFileSync(new URL(f, root), 'utf8').includes('Waits on a check')) hits.push(f);
  }
  assert.deepEqual(hits, ['model/cells.js']);
});

test('a stored value of another kind than the fallback reads as the fallback', () => {
  const s = fake();
  for (const raw of ['"text"', '7', '[1,2]', 'true']) { s.setItem('o', raw); assert.deepEqual(getJson('o', { a: 1 }, s), { a: 1 }, raw); }
  for (const raw of ['{"a":1}', '"text"', '7']) { s.setItem('l', raw); assert.deepEqual(getJson('l', [], s), [], raw); }
  s.setItem('o', '{"b":2}'); assert.deepEqual(getJson('o', {}, s), { b: 2 });
  s.setItem('l', '[3]'); assert.deepEqual(getJson('l', [], s), [3]);
});
