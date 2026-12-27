import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../.github/workflows/${f}`, import.meta.url), 'utf8');

test('codeql cancels only a superseded pull request run', () => {
  const t = read('codeql.yml');
  assert.match(t, /^concurrency:\s*$/m);
  assert.match(t, /group: codeql-\$\{\{ github\.ref \}\}/);
  assert.match(t, /cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/);
});

test('a failed record run on main opens an alert issue', () => {
  const t = read('record.yml');
  assert.match(t, /^ {2}alert:\s*$/m);
  assert.match(t, /needs: record/);
  assert.match(t, /if: always\(\) && github\.ref == 'refs\/heads\/main'/);
  assert.match(t, /issues: write/);
  assert.match(t, /sh scripts\/publish-alert\.sh "\$RESULT" record/);
});

test('the notarize step stops after 10 minutes', () => {
  const t = read('app.yml');
  assert.match(t, /- name: Sign and notarize\n {8}timeout-minutes: 10( #.*)?\n/);
});
