import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const yml = readFileSync(new URL('../.github/workflows/gate.yml', import.meta.url), 'utf8');
const idx = (needle) => yml.indexOf(needle);

test('the note checks run before the node --test step', () => {
  const tests = idx('node --test --test-timeout');
  assert.ok(tests > 0, 'the test step is there');
  const named = idx('name: Note checks before tests');
  assert.ok(named > 0, 'the step "Note checks before tests" is there');
  for (const piece of [
    'allowlist-agree.mjs',
    'base/scripts/pr-kind.mjs',
    'notes.json" ||',
    'base/scripts/note-gate.mjs',
    'base/scripts/new-controls.mjs',
  ]) {
    const at = idx(piece);
    assert.ok(at > 0, `${piece} is still present`);
    assert.ok(at < tests, `${piece} comes before the test step`);
  }
  assert.ok(named < tests);
});
