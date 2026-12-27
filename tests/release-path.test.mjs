// The release path's guards: the leak scan's secret shapes, the app workflow's variable, token and test order, the chat
// build's pins, the telemetry allowlist agreement and the note media that is not kept after its release.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { disagreements } from '../scripts/allowlist-agree.mjs';
import { mediaIn } from '../scripts/notes-prune.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = f => readFileSync(join(root, f), 'utf8');

// Samples are put together here, never written whole, so this file passes the scan it tests.
const tail = 'A1b2C3d4E5f6G7h8I9j0';
const samples = {
  'an Anthropic key': ['sk', 'ant', 'api03', tail].join('-'),
  'an OpenAI project key': ['sk', 'proj', tail].join('-'),
  'a fine-grained GitHub token': 'github' + '_pat_' + tail,
  'a GitHub app token': 'gh' + 's_' + tail,
  'a PEM private key header': '-----BEGIN ' + 'RSA PRIVATE KEY-----',
  'an AWS access key id': 'AK' + 'IA' + 'ABCDEFGHIJKLMNOP',
};

// Runs the scan in a scratch repository that tracks one file.
function scan(content) {
  const dir = mkdtempSync(join(tmpdir(), 'leak-'));
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'ignore' });
  git('init', '-q');
  writeFileSync(join(dir, 'file.txt'), content);
  git('add', 'file.txt');
  return spawnSync('node', [join(root, 'scripts/leak-scan.mjs')], { cwd: dir, encoding: 'utf8', env: { ...process.env, HOME: dir, OF_LEAK_WORDS: '' } });
}

for (const [name, sample] of Object.entries(samples)) {
  test(`the leak scan exits 1 on ${name}`, () => {
    const r = scan(`const x = "${sample}";\n`);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /file\.txt:1/);
  });
}

test('the leak scan passes plain text and a package pin', () => {
  const r = scan('npm i ai@7.1.5 react@19.3.1\nan sk-ant note with no key\n');
  assert.equal(r.status, 0, r.stderr);
});

test('the app workflow fails before publishing when OF_POSTHOG_KEY is unset, and names it', () => {
  const yml = read('.github/workflows/app.yml');
  const check = yml.slice(yml.indexOf('- name: Check the secrets'), yml.indexOf('- uses: actions/checkout@v4'));
  assert.match(check, /OF_POSTHOG_KEY: \$\{\{ vars\.OF_POSTHOG_KEY \}\}/);
  assert.match(check, /\[ -z "\$OF_POSTHOG_KEY" \][\s\S]*::error::[^\n]*OF_POSTHOG_KEY[^\n]*\n\s*exit 1/);
  assert.ok(yml.indexOf('- name: Check the secrets') < yml.indexOf('- name: Publish'));
});

test('no job-level env of the app workflow holds the release token; only the publish step does', () => {
  const yml = read('.github/workflows/app.yml');
  const jobEnv = yml.slice(yml.indexOf('    env:'), yml.indexOf('    steps:'));
  assert.doesNotMatch(jobEnv, /PAGE_RELEASE_TOKEN/);
  const publish = yml.slice(yml.indexOf('- name: Publish'));
  assert.match(publish, /GH_TOKEN: \$\{\{ secrets\.PAGE_RELEASE_TOKEN \}\}/);
  const before = yml.slice(0, yml.indexOf('- name: Publish'));
  assert.doesNotMatch(before.replace(/^#.*$/gm, '').replace(/PAGE_RELEASE_TOKEN: \$\{\{ secrets\.PAGE_RELEASE_TOKEN \}\}/, ''), /secrets\.PAGE_RELEASE_TOKEN/);
});

test('the app workflow runs mac/test.sh against the engine after downloading it', () => {
  const yml = read('.github/workflows/app.yml');
  const test_ = yml.indexOf('- name: Test'), engine = yml.indexOf('- name: Get the newest engine');
  assert.ok(engine > 0 && engine < test_, 'the engine comes first');
  assert.match(yml.slice(test_, yml.indexOf('- name: Pick the build number')), /OF_ENGINE_DIR: \$\{\{ runner\.temp \}\}\/engine\/package[\s\S]*sh mac\/test\.sh/);
  const sh = read('mac/test.sh');
  assert.match(sh, /allowlist-agree\.mjs "\$ALLOW" telemetry-allowlist\.json/);
});

test('the chat build installs every package at an exact version', () => {
  const src = read('scripts/vendor-chat.mjs');
  const line = src.match(/^\/\/ {3}npm i ((?:.|\n\/\/ {8})+)/m)[1].replace(/\\\n\/\/ +/g, ' ');
  const pkgs = line.split(/\s+/).filter(Boolean);
  assert.ok(pkgs.length >= 15);
  for (const p of pkgs) assert.match(p, /^@?[a-z][\w./-]*@\d+\.\d+\.\d+$/, p);
  const licensed = [...read('web/vendor/chat/LICENSES.txt').matchAll(/^- ([@\w/-]+) (\d+\.\d+\.\d+):/gm)];
  for (const [, name, v] of licensed) assert.ok(pkgs.includes(`${name}@${v}`), `${name}@${v} is the version the bundle records`);
});

test('the allowlist check passes what only the engine lists and fails what the engine would refuse', () => {
  const f = { type: 'word', values: ['a', 'b'], summary: 'one' };
  const engine = { version: 1, types: { t: 'one' }, common: { a: { type: 'number', summary: 'x' } }, shown: { about: 'p', kinds: [{ id: 'k', summary: 's' }] },
    events: { x: { kind: 'k', summary: 'e', fields: { f, g: { type: 'number', summary: 'g' }, c: { type: 'counts', keys: ['p', 'q'], summary: 'c' } } }, y: { fields: {} } } };
  const app = (fields, rest = {}) => ({ ...engine, ...rest, events: { x: { kind: 'k', fields } } });
  // Key order, an event, a field, a word and a counts key only the engine holds, and any summary all pass.
  assert.deepEqual(disagreements(engine, app({ g: { type: 'number' } })), []);
  assert.deepEqual(disagreements(engine, app({ f: { type: 'word', values: ['b'], summary: 'other' } })), []);
  assert.deepEqual(disagreements(engine, app({ c: { keys: ['q'], type: 'counts' } })), []);
  assert.deepEqual(disagreements({ ...engine, common: { a: engine.common.a, b: { type: 'number' } } }, engine), []);
  assert.deepEqual(disagreements(engine, { ...engine, types: { t: 'a different sentence' }, common: { a: { type: 'number', summary: 'y' } }, shown: { about: 'q', kinds: [{ id: 'k', summary: 't' }] } }), []);
  // A field, a word, a counts key, an event, a common field or a type only the app holds fails, and so does another type.
  assert.deepEqual(disagreements(engine, app({ h: { type: 'number' } })), ['events.x.h']);
  assert.deepEqual(disagreements(engine, app({ f: { type: 'word', values: ['a', 'z'] } })), ['events.x.f']);
  assert.deepEqual(disagreements(engine, app({ f: { type: 'word' } })), ['events.x.f']);
  assert.deepEqual(disagreements(engine, app({ f: { type: 'source', values: ['a'] } })), ['events.x.f']);
  assert.deepEqual(disagreements(engine, app({ c: { type: 'counts', keys: ['p', 'z'] } })), ['events.x.c']);
  assert.deepEqual(disagreements(engine, { ...engine, events: { z: { fields: {} } } }), ['events.z']);
  assert.deepEqual(disagreements(engine, { ...engine, common: { a: { type: 'word' }, c: { type: 'number' } } }), ['common.a', 'common.c']);
  assert.deepEqual(disagreements(engine, { ...engine, types: { u: 'x' } }), ['types.u']);
  assert.deepEqual(disagreements(engine, { ...engine, version: 2 }), ['version']);
  assert.deepEqual(disagreements(engine, { ...engine, shown: { about: 'p', kinds: [{ id: 'other', summary: 's' }] } }), ['shown']);
});

test('the app takes the engine\'s file type for its own fault reports', () => {
  const engine = { events: { app_fault: { fields: { file: { type: 'app_source' } } } }, types: { app_source: 'x' } };
  assert.deepEqual(disagreements(engine, { ...engine, events: { app_fault: { sender: 'app', fields: { file: { type: 'source' } } } } }), ['events.app_fault.file']);
  assert.deepEqual(disagreements(engine, engine), []);
});

test('the app\'s own allowlist passes as the engine copy, an engine with more passes and one with less fails (the check runs on the real file)', () => {
  const file = join(root, 'mac/telemetry-allowlist.json');
  const check = engine => {
    const f = join(mkdtempSync(join(tmpdir(), 'allow-')), 'engine.json');
    writeFileSync(f, JSON.stringify(engine));
    return spawnSync('node', [join(root, 'scripts/allowlist-agree.mjs'), f, file], { encoding: 'utf8' });
  };
  const list = JSON.parse(read('mac/telemetry-allowlist.json'));
  assert.equal(check(list).status, 0);
  list.events.engine_fault.fields.brand_new = { type: 'number', summary: 'x' };
  list.events.engine_new_event = { fields: {} };
  assert.equal(check(list).status, 0, 'an event or field only the engine adds never stops the release');
  delete list.events.engine_fault.fields.brand_new;
  delete list.events.engine_fault.fields.kind;
  const drift = check(list);
  assert.equal(drift.status, 1);
  assert.match(drift.stderr, /events\.engine_fault\.kind/);
});

test('the notes folder keeps no raster or motion media, and the record still uploads a motion to the release', async () => {
  const tracked = execFileSync('git', ['ls-files', '.github/notes'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  assert.deepEqual(mediaIn(tracked), []);
  assert.deepEqual(mediaIn(['.github/notes/a.GIF', '.github/notes/b.webm', '.github/notes/c.svg', 'docs/d.png']), ['.github/notes/a.GIF', '.github/notes/b.webm']);
  const { records } = await import('../scripts/record-merge.mjs');
  const r = records({ number: 5, merged_at: '2026-12-12T02:13:25Z', body: 'Note: A.\nMotion: .github/notes/a.webm\nKind: feature' }, { download: 'https://x.test/d' });
  assert.deepEqual(r.note.upload, { path: '.github/notes/a.webm', name: 'note-5-a.webm' });
  assert.match(read('.github/workflows/record.yml'), /node scripts\/notes-prune\.mjs/);
});
