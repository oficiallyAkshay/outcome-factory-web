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

test('the counter workflow names its action by owner and a full commit, with no variable gate', () => {
  assert.match(flow, /repository: \$\{\{ github\.repository_owner \}\}\/clonometer/);
  assert.match(flow, /ref: [0-9a-f]{40}\b/);
  assert.doesNotMatch(flow, /vars\.CLONOMETER_(ACTION|REF)/);
  assert.doesNotMatch(flow, /^\s*- if:/m);
  assert.match(flow, /uses: \.\/\.counter-action/);
  assert.match(flow, /branch: badges/);
  assert.match(flow, /token: \$\{\{ secrets\.TRAFFIC_TOKEN \}\}/);
  assert.match(flow, /runs-per-day:/);
});

test('the README names clones.json under the branch the counter stores to', () => {
  const branch = flow.match(/branch: (\S+)/)[1];
  assert.match(readme, new RegExp(`${branch}/clones\\.json`));
  assert.match(readme, new RegExp(`${branch} branch`));
});
