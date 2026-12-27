import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the repo-checks job runs the Spillproof step pinned to a full commit', () => {
  const text = readFileSync(new URL('../.github/workflows/repo-checks.yml', import.meta.url), 'utf8');
  assert.match(text, /uses:\s*\S+\/spillproof@[0-9a-f]{40}\s+# v\d+\.\d+\.\d+/);
});
