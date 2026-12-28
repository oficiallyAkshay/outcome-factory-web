import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepName, plainAct } from '../web/model/card.js';
import { readFileSync } from 'node:fs';

test('a running tooltip names the step, never a command, and says Running once', () => {
  assert.equal(stepName('build/make'), 'Making the change');
  assert.equal(stepName('x/deploy'), 'Deploy');
  for (const raw of ['Running d="${HOME}/.claude" ls', "Running python3 - <<'EOF'", 'Running cd /tmp/x', 'Running a command', 'Running git status --short', 'Bash: cat a.md | head -5']) assert.equal(plainAct(raw), null, raw);
  assert.equal(plainAct('Running the tests'), 'Running the tests');
  assert.equal(plainAct('Read the learning section head'), 'Read the learning section head');
  assert.doesNotMatch(readFileSync(new URL('../web/card/view.js', import.meta.url), 'utf8'), /Running now/);
});
