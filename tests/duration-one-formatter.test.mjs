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
  [0, 'ago', 'Just now'], [45e3, 'ago', '1 min ago'], [5 * M, 'ago', '5 min ago'], [2 * H, 'ago', '2 h ago'], [48 * H, 'ago', '2 days ago'], [-1, 'ago', '–'],
  [65e3, 'timer', '1:05'], [H + 2 * M + 9e3, 'timer', '1:02:09'], [-5, 'timer', '0:00'],
  [0, 'left', 'Under a minute'], [10 * M, 'left', 'About 10 min'], [5.4 * H, 'left', 'About 5 h'], [30 * H, 'left', 'About 1 day'], [48 * H, 'left', 'About 2 days'],
  [2.5 * H, 'tenths', '2.5 h'], [NaN, 'tenths', '–'],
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

// Any text built outside words.js from a millisecond, minute or hour count: a template or string that puts min, h, s or days after a
// number, on a line that divides by a time unit or calls a function named for one.
test('web/ builds no duration text outside words.js', () => {
  const unit = /(36e5|6e4|60000|3600|1000|\/ ?24\b|\/ ?60\b)/, fn = /\b(ago|elapsed|dur|span|len|hrs|age)\b/i;
  const text = /\$\{[^}]*\} (min|h|s|days?)(?![-\w=])|['"`] (min|h|s|days?)['"`]/;
  const hits = walk('web').filter(p => !/(demo\.js|words\.js|vendor)/.test(p)).flatMap(p => readFileSync(p, 'utf8').split('\n').filter(l => {
    const code = l.replace(/\/\/.*$/, '');
    return !/duration\(/.test(code) && text.test(code) && (unit.test(code) || fn.test(code));
  }).map(l => `${p}: ${l.trim().slice(0, 70)}`));
  assert.deepEqual(hits, []);
});
