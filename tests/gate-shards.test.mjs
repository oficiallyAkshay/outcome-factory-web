import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const yml = readFileSync(new URL('../.github/workflows/gate.yml', import.meta.url), 'utf8');
const job = (name) => yml.split(/^  (?=[\w-]+:\s*$)/m).find(b => b.startsWith(`${name}:`)) || '';

test('the suite runs in four shards, each file once, and no job runs it whole', () => {
  assert.match(job('tests'), /matrix: \{ shard: \[1, 2, 3, 4\] \}/);
  assert.match(job('tests'), /--test-shard="\$SHARD\/4" /);
  assert.equal(yml.match(/node --test /g).length, 1);
});

test('a shard that runs no case fails', () => {
  assert.match(job('tests'), /\[ "\$\{count:-0\}" -gt 0 \] \|\| \{ [^}]*exit 1; \}/);
});

test('the required gate check is one aggregating job that fails unless every shard passes', () => {
  const g = job('gate');
  assert.match(g, /needs: \[checks, scope, tests\]/);
  assert.match(g, /if: \$\{\{ always\(\) \}\}/);
  assert.match(g, /\[ "\$n" = 4 \]/);
  assert.equal((yml.match(/^  gate:/gm) || []).length, 1);
});

test('a push to main skips the tests only on a tested tree with no newer engine commit, via mac-tested.sh', () => {
  const s = job('scope');
  assert.match(s, /scripts\/mac-tested\.sh/);
  assert.match(s, /\^\{tree\}/);
  assert.match(s, /git -C engine log -1/);
  assert.match(job('tests'), /needs\.scope\.outputs\.skip != 'true'/);
});

test('an edited description does not rerun the tests and has its own concurrency group', () => {
  assert.match(job('tests'), /github\.event\.action == 'edited'\) &&/);
  assert.match(yml, /format\('\{0\}-\{1\}', github\.ref, github\.event\.action == 'edited'\)/);
});
