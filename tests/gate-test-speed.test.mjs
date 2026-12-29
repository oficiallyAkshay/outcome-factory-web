// The gate's one Tests step runs every test file, side by side as many as the runner has cores, in the one job named `gate`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const gate = readFileSync(new URL('../.github/workflows/gate.yml', import.meta.url), 'utf8');

test('the Tests step runs every test file with several files side by side', () => {
  const line = gate.split('\n').find(l => l.includes('node --test'));
  assert.ok(line, 'the Tests step runs node --test');
  assert.match(line, /--test-concurrency=\d+/, 'several files side by side, more than the runner has cores, as a browser test waits more than it computes');
  assert.match(line, /tests\/\*\.test\.mjs/, 'every file of tests/');
});

// node starts the files in the order of the glob, so the slowest browser files carry a 0- prefix and start first: a slow file that starts last ends the run late.
test('the slowest files sort first in the glob', async () => {
  const { readdirSync } = await import('node:fs');
  const names = readdirSync(new URL('./', import.meta.url)).filter(f => f.endsWith('.test.mjs')).sort();
  const slow = names.filter(f => f.startsWith('0-'));
  assert.ok(slow.length >= 8, 'the slow files are marked');
  assert.deepEqual(names.slice(0, slow.length), slow, 'they come before every other file');
});
