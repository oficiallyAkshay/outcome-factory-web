import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const web = join(dirname(fileURLToPath(import.meta.url)), '..', 'web');
const css = readdirSync(web).filter((f) => f.endsWith('.css')).map((f) => [f, readFileSync(join(web, f), 'utf8')]);

// Rulings: no growing ring or pulse animation anywhere. A keyframe set that grows (scale, ring spread)
// must never run on an infinite loop.
test('no keyframes that grow run on an infinite loop', () => {
  const growing = new Set();
  for (const [, src] of css) {
    for (const m of src.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)) {
      if (/(^|[\s;{])scale\s*:|scale\(|box-shadow\s*:\s*0\s+0\s+0\s+\d+px/.test(m[2])) growing.add(m[1]);
    }
  }
  const bad = [];
  for (const [f, src] of css) {
    for (const m of src.matchAll(/animation(?:-name)?\s*:\s*([^;}]*)/g)) {
      if (!/infinite/.test(m[1]) && !/animation-iteration-count\s*:\s*infinite/.test(src.slice(m.index - 200, m.index + 300))) continue;
      for (const n of growing) if (new RegExp('(^|[\\s,:])' + n + '([\\s,]|$)').test(m[1])) bad.push(f + ' ' + n);
    }
  }
  assert.deepEqual(bad, []);
});
