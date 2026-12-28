import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const dir = new URL('../.github/workflows/', import.meta.url);
const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));

// Split a workflow into its trigger text and its jobs (keys at two spaces under `jobs:`).
function parse(text) {
  const [head, body = ''] = text.split(/^jobs:\s*$/m);
  const on = (head.match(/^on:[\s\S]*?(?=^\S)/m) || [head.match(/^on:.*$/m) || ['']])[0] + '';
  const jobs = {};
  let name = null;
  for (const line of body.split('\n')) {
    const m = line.match(/^ {2}([\w-]+):\s*$/);
    if (m) { name = m[1]; jobs[name] = ''; } else if (name) jobs[name] += line + '\n';
  }
  return { on: on.replace(/^\s*#.*$/gm, ''), jobs };
}
// Secrets a job reads, apart from the token every run gets for itself.
const readers = (job) => (job.replace(/^\s*#.*$/gm, '').match(/secrets\.(?!GITHUB_TOKEN\b)\w+/g) || []);
const pullTriggers = /pull_request|pull_request_target|workflow_run/;

test('every job that reads a secret has an environment', () => {
  for (const f of files) {
    const { jobs } = parse(readFileSync(new URL(f, dir), 'utf8'));
    for (const [n, job] of Object.entries(jobs)) {
      if (readers(job).length) assert.match(job, /^ {4}environment: release\s*$/m, `${f} job ${n} reads a secret without environment: release`);
    }
  }
});

test('no workflow that a pull request can start reads a secret', () => {
  for (const f of files) {
    const { on, jobs } = parse(readFileSync(new URL(f, dir), 'utf8'));
    if (!pullTriggers.test(on)) continue;
    for (const [n, job] of Object.entries(jobs)) assert.deepEqual(readers(job), [], `${f} job ${n} reads a secret but a pull request starts it`);
  }
});

test('the traffic job and both alert jobs are in workflows no pull request starts', () => {
  const need = { 'counter.yml': ['count'], 'app.yml': ['release', 'alert'], 'page.yml': ['release', 'alert'], 'record.yml': ['record', 'alert'] };
  for (const [f, names] of Object.entries(need)) {
    const { on, jobs } = parse(readFileSync(new URL(f, dir), 'utf8'));
    assert.doesNotMatch(on, pullTriggers, `${f} can be started by a pull request`);
    for (const n of names) assert.ok(jobs[n], `${f} has no job ${n}`);
  }
});
