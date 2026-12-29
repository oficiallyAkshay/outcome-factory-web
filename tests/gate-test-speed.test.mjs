// The gate's one Tests step runs every test file, side by side as many as the runner has cores, in the one job named `gate`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const gate = readFileSync(new URL('../.github/workflows/gate.yml', import.meta.url), 'utf8');

test('the Tests step runs every test file with one file per core', () => {
  const line = gate.split('\n').find(l => l.includes('node --test'));
  assert.ok(line, 'the Tests step runs node --test');
  assert.match(line, /--test-concurrency="\$\(nproc\)"/, 'as many files side by side as the runner has cores');
  assert.match(line, /tests\/\*\.test\.mjs/, 'every file of tests/');
});

test('the gate stays one job', () => {
  assert.equal([...gate.matchAll(/^ {2}[a-z][\w-]*:\s*$/gm)].filter(m => m[0].trim() !== 'gate:').length, 0, 'only the gate job');
});
