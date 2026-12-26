// A failed app or page release on main, and a page the app refuses, reach the owner; a page signed by a key no released app holds is not published.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, chmodSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { generateKeyPairSync } from 'node:crypto';
import { pack, newKeyPair } from '../scripts/page-pack.mjs';
import { accepts, keysOf } from '../scripts/page-key-check.mjs';
import { disagreements } from '../scripts/allowlist-agree.mjs';

const alert = resolve('scripts/publish-alert.sh');
const checker = resolve('scripts/page-key-check.mjs');
const swift = readFileSync('mac/tests/main.swift', 'utf8');

// A fake gh: logs each call, keeps an uploaded file's text, and gives the failed job's log.
function runAlert(result, which, { problem = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'notice-'));
  try {
    writeFileSync(join(dir, 'gh'), `#!/bin/sh
echo "$*" >> "${dir}/calls"
[ "$2" = "repos/o/r/actions/runs/1/jobs" ] && echo 5
[ "$2" = "repos/o/r/actions/jobs/5/logs" ] && printf '2026-12-23T08:19:12.2Z the allowlist disagrees: events.x\\n'
if [ "$1 $2" = "release upload" ]; then cp "$4" "${dir}/uploaded.json"; fi
exit 0
`);
    chmodSync(join(dir, 'gh'), 0o755);
    execFileSync('sh', [alert, result, which], {
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, REPO: 'o/r', RUN_URL: 'https://x/runs/1', RUN_ID: '1',
             ...(problem ? { PROBLEM_REPO: 'o/engine', PROBLEM_TOKEN: 'made-up-token' } : {}) }, encoding: 'utf8' });
    return { calls: existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n') : [],
             uploaded: existsSync(join(dir, 'uploaded.json')) ? JSON.parse(readFileSync(join(dir, 'uploaded.json'), 'utf8')) : null,
             files: readdirSync(dir) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('a failed app release publishes a notice the app shows, with the reason in plain words', () => {
  const { calls, uploaded } = runAlert('failure', 'app');
  assert.ok(calls.some(c => /^release upload app \S*release-problem-app\.json -R o\/engine --clobber$/.test(c)), calls.join('\n'));
  assert.equal(uploaded.what, 'app');
  assert.match(uploaded.text, /The app release is failing on main, so installs keep the app they have/);
  assert.match(uploaded.text, /Reason: the allowlist disagrees: events\.x/);
  assert.ok(uploaded.text.length <= 300);
});

test('a failed page release publishes its own notice, and a green one takes it away', () => {
  assert.equal(runAlert('failure', 'page').uploaded.what, 'page');
  assert.ok(runAlert('success', 'page').calls.some(c => c === 'release delete-asset app release-problem-page.json -R o/engine -y'));
  assert.ok(!runAlert('success', 'app').calls.some(c => c.includes('release-problem-page')), 'a green app run leaves the page notice alone');
});

test('with no engine repository or token set, no notice is published (the issue is the only report)', () => {
  const { calls } = runAlert('failure', 'app', { problem: false });
  assert.ok(!calls.some(c => c.startsWith('release ')));
  assert.ok(calls.some(c => c.startsWith('issue create')));
});

test('both release workflows hand the alert the engine repository and the token', () => {
  for (const f of ['app', 'page']) {
    const y = readFileSync(`.github/workflows/${f}.yml`, 'utf8');
    assert.match(y, /PROBLEM_REPO:[\s\S]*PROBLEM_TOKEN: \$\{\{ secrets\.PAGE_RELEASE_TOKEN \}\}[\s\S]*publish-alert\.sh/, f);
  }
});

test('the app reads the notice, the refused page and the key list in its own tests', () => {
  assert.match(swift, /releaseProblem\(Data\(/);
  assert.match(swift, /refusalNotice\(/);
  assert.match(swift, /a release signed by a key the app does not hold is refused/);
  assert.match(readFileSync('mac/update.swift', 'utf8'), /if let problem \{ self\.autoFailed\(problem\) \}/);
  assert.match(readFileSync('mac/pagestore.swift', 'utf8'), /refused = PageDist\.refusalNotice\(why\)/);
});

// --- the page release checks its signature against the keys of the newest released app ---
function page(privateKey) {
  const out = mkdtempSync(join(tmpdir(), 'pk-'));
  pack(out, 1_800_000_000, privateKey);
  const meta = JSON.parse(readFileSync(join(out, 'page.json'), 'utf8'));
  return { out, meta, file: join(out, 'page.json') };
}

test('a page signed by the current key or by the next key the app holds is accepted', () => {
  const cur = newKeyPair(), next = newKeyPair();
  const a = page(cur.privateKey), b = page(next.privateKey);
  try {
    assert.ok(accepts(a.meta, [cur.publicKey, next.publicKey]));
    assert.ok(accepts(b.meta, [cur.publicKey, next.publicKey]));
  } finally { rmSync(a.out, { recursive: true, force: true }); rmSync(b.out, { recursive: true, force: true }); }
});

test('a page signed by a key the newest released app does not hold fails the release check, with the reason', () => {
  const held = newKeyPair(), replaced = newKeyPair();
  const p = page(replaced.privateKey);
  const keys = join(p.out, 'page-keys.txt');
  try {
    writeFileSync(keys, held.publicKey + '\n');
    const r = spawnSync('node', [checker, p.file, keys], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /no key of the newest released app accepts this page/);
    writeFileSync(keys, held.publicKey + '\n' + replaced.publicKey + '\n');
    assert.equal(spawnSync('node', [checker, p.file, keys], { encoding: 'utf8' }).status, 0, 'once the app holds the new key, the page passes');
    writeFileSync(keys, '\n');
    assert.equal(spawnSync('node', [checker, p.file, keys], { encoding: 'utf8' }).status, 1, 'an app that lists no key accepts nothing');
  } finally { rmSync(p.out, { recursive: true, force: true }); }
});

test('an unsigned page and one signed by an unknown key are still refused', () => {
  const held = newKeyPair();
  const unsigned = page(''), unknown = page(newKeyPair().privateKey);
  try {
    assert.equal(unsigned.meta.signature, undefined);
    assert.ok(!accepts(unsigned.meta, [held.publicKey]));
    assert.ok(!accepts(unknown.meta, [held.publicKey]));
    assert.ok(!accepts({ ...unknown.meta, build: '20200101000000' }, [held.publicKey]));
    assert.ok(!accepts(unknown.meta, ['not a key', Buffer.alloc(31).toString('base64')]));
    assert.deepEqual(keysOf(' a,b\nc '), ['a', 'b', 'c']);
  } finally { rmSync(unsigned.out, { recursive: true, force: true }); rmSync(unknown.out, { recursive: true, force: true }); }
});

test('the page release runs the check before it publishes, against the keys the app release publishes', () => {
  const y = readFileSync('.github/workflows/page.yml', 'utf8');
  assert.ok(y.indexOf('node scripts/page-key-check.mjs') > y.indexOf('page-pack.mjs dist') && y.indexOf('node scripts/page-key-check.mjs') < y.indexOf('- name: Publish'));
  assert.match(y, /gh release download app[^\n]*page-keys\.txt/);
  assert.match(readFileSync('.github/workflows/app.yml', 'utf8'), /gh release upload app mac\/build\/page-keys\.txt/);
  assert.match(readFileSync('mac/build.sh', 'utf8'), /build\/page-keys\.txt/);
});

// --- the two telemetry lists are compared on the pull request ---
test('the pull request check fails when the app lists a field the engine dropped, and passes when they agree', () => {
  assert.match(readFileSync('.github/workflows/gate.yml', 'utf8'), /allowlist-agree\.mjs engine\/src\/telemetry-allowlist\.json mac\/telemetry-allowlist\.json/);
  const dir = mkdtempSync(join(tmpdir(), 'agree-'));
  try {
    const app = JSON.parse(readFileSync('mac/telemetry-allowlist.json', 'utf8'));
    const engine = JSON.parse(JSON.stringify(app));
    const [name, ev] = Object.entries(engine.events).find(([, e]) => e.sender !== 'app' && Object.keys(e.fields ?? {}).length);
    writeFileSync(join(dir, 'app.json'), JSON.stringify(app));
    writeFileSync(join(dir, 'same.json'), JSON.stringify(engine));
    assert.equal(spawnSync('node', ['scripts/allowlist-agree.mjs', join(dir, 'same.json'), join(dir, 'app.json')]).status, 0);
    delete engine.events[name].fields[Object.keys(ev.fields)[0]];
    writeFileSync(join(dir, 'less.json'), JSON.stringify(engine));
    const r = spawnSync('node', ['scripts/allowlist-agree.mjs', join(dir, 'less.json'), join(dir, 'app.json')], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, new RegExp(`events\\.${name}\\.`));
    assert.equal(disagreements(engine, app).length, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
