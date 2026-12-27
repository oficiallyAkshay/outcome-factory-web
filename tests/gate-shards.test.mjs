import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const yml = readFileSync(new URL('../.github/workflows/gate.yml', import.meta.url), 'utf8');
const job = (name) => yml.split(/^  (?=[\w-]+:\s*$)/m).find(b => b.startsWith(`${name}:`)) || '';

test('the suite runs in two shards, each file once, and no job runs it whole', () => {
  assert.match(job('tests-a'), /--test-shard=1\/2 /);
  assert.match(job('tests-b'), /--test-shard=2\/2 /);
  assert.equal(yml.match(/node --test /g).length, 2);
});

test('the required gate check is one aggregating job that sums both shards and fails unless both pass', () => {
  const g = job('gate');
  assert.match(g, /needs: \[checks, scope, tests-a, tests-b\]/);
  assert.match(g, /if: \$\{\{ always\(\) \}\}/);
  assert.match(g, /\$\(\(CA \+ CB\)\)/);
  assert.equal((yml.match(/^  gate:/gm) || []).length, 1);
});

test('a push to main skips the tests only on a tested tree with no newer engine commit, via mac-tested.sh', () => {
  const s = job('scope');
  assert.match(s, /scripts\/mac-tested\.sh/);
  assert.match(s, /\^\{tree\}/);
  assert.match(s, /git -C engine log -1/);
  assert.match(job('tests-a'), /needs\.scope\.outputs\.skip != 'true'/);
});

test('an edited description does not rerun the tests and has its own concurrency group', () => {
  for (const n of ['tests-a', 'tests-b']) assert.match(job(n), /github\.event\.action == 'edited'\) &&/);
  assert.match(yml, /format\('\{0\}-\{1\}', github\.ref, github\.event\.action == 'edited'\)/);
});
