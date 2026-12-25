import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const flow = readFileSync(new URL('../.github/workflows/counter.yml', import.meta.url), 'utf8');

test('the README shows the clone count the counter writes to badges/clones.json', () => {
  assert.match(readme, /badges\/clones\.json/);
});

test('the counter workflow runs on a schedule', () => {
  assert.match(flow, /schedule:/);
});
