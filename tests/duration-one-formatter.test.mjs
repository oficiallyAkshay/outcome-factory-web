import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { duration } from '../web/model/words.js';

const H = 36e5, M = 6e4;
const TABLE = [
  // [ms, form, words]
  [0, 'clock', '0 s'], [59e3, 'clock', '59 s'], [M, 'clock', '1 min'], [H, 'clock', '1 h 0 min'], [73 * H, 'clock', '73 h 0 min'],
  [-1, 'clock', '–'], [NaN, 'clock', '–'],
  [12 * M, 'days', '12 min'], [5 * H + 10 * M, 'days', '5 h 10 min'], [73 * H, 'days', '3 days 1 h'], [48 * H, 'days', '2 days'],
  [-1, 'days', ''], [NaN, 'days', ''],
  [41e3, 'short', '41s'], [32 * M, 'short', '32m'], [3 * H, 'short', '3h'], [3 * 24 * H, 'short', '3d'],
  [15 * M, 'hours', '15 min'], [2 * H, 'hours', '2 h'], [73 * H, 'hours', '73 h'], [NaN, 'hours', '–'],
];
for (const [ms, form, words] of TABLE) test(`duration ${form} ${ms}`, () => assert.equal(duration(ms, form), words));
test('the default form is clock', () => assert.equal(duration(H), '1 h 0 min'));

const walk = d => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : []; });
test('web/ holds one duration formatter', () => {
  const own = /(?:function|const)\s+(dur|span|short|len|hrs)\b\s*(?:\(|=\s*(?:\(?\w+\)?|ms)\s*=>)/;
  const hits = walk('web').filter(p => !p.endsWith('demo.js')).flatMap(p => readFileSync(p, 'utf8').split('\n').filter(l => own.test(l) && !/duration\(/.test(l) && /(36e5|6e4|60000|3600|1000)/.test(l)).map(l => `${p}: ${l.trim().slice(0, 60)}`));
  assert.deepEqual(hits.filter(h => !/words\.js/.test(h)), []);
});
