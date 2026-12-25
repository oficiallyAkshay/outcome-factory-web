// A fix adds no control (scripts/new-controls.mjs): the reader of controls on made-up files, the verdict, the gate step, and the
// replay of the archived app repository's newest 60 pull requests (scripts/new-controls-replay.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, symlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { controlsOfSource, controlsOfDir, newControls, judge, noNewControlReason } from '../scripts/new-controls.mjs';
import { loadFixtures, replay, isRight } from '../scripts/new-controls-replay.mjs';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const one = (before, after, file = 'web/views/a.js') => newControls({ [file]: controlsOfSource(before, file) }, { [file]: controlsOfSource(after, file) });

test('the reader finds a data-act value, with a dynamic part as *, and a local button helper call', () => {
  const src = "const a = `<button type=\"button\" class=\"btn\" data-act=\"save\">Save</button><button data-act=\"upd:${x}\">U</button>`; const btn = (act, l) => `<button data-act=\"${act}\">${l}</button>`; const b = btn('previewstart', 'Go');";
  assert.deepEqual(controlsOfSource(src, 'web/views/a.js'), ['act:previewstart', 'act:save', 'act:upd:*']);
});

test('a data-* marker with no data-act is a control (data-open-page), and a state marker beside it is not', () => {
  assert.deepEqual(controlsOfSource('`<a class="btn" data-open-page href="${u}" target="_blank">Open</a>`', 'web/views/a.js'), ['data:data-open-page']);
  assert.deepEqual(controlsOfSource('`<a href="#/x" data-oc-go data-tk="${id}">${id}</a>`', 'web/views/a.js'), ['data:data-oc-go']);
});

test('a button or link with no data-* marker is a control told apart by tag, id, classes and address', () => {
  const list = controlsOfSource('`<button type="button" class="btn sm" id="go">Go</button><a class="lnk" href="#/new">New</a><span role="menuitem" class="mi">Item</span><div class="card">no</div><a name="x">no</a>`', 'web/views/a.js');
  assert.deepEqual(list, ['plain:a.lnk href=#/new', 'plain:button#go.btn.sm', 'role:span.mi[menuitem]']);
  assert.deepEqual(one('`<p>text</p>`', '`<p>text</p><button type="button" class="btn">Try</button>`').map(n => n.control), ['plain:button.btn']);
});

test('a menu item of the Mac app is its #selector; the same file with a text change adds none', () => {
  const sw = 'let t = action("Try again", #selector(tryAgain(_:)), rep: k)\nmenu.addItem(item("Quit", #selector(NSApplication.terminate(_:)), "q"))';
  assert.deepEqual(controlsOfSource(sw, 'mac/statusitem.swift'), ['menu:NSApplication.terminate', 'menu:tryAgain']);
  assert.deepEqual(one('x(#selector(go(_:)))', 'x(#selector(go(_:)))\n// Try again', 'mac/m.swift'), []);
  assert.deepEqual(one('x(#selector(go(_:)))', 'x(#selector(go(_:)))\nx(#selector(more(_:)))', 'mac/m.swift').map(n => n.control), ['menu:more']);
});

test('a new action is new; a known action in a view that did not have it is new and says so', () => {
  const before = { 'web/views/a.js': ['act:save'], 'web/views/b.js': ['act:other'] };
  const after = { 'web/views/a.js': ['act:save', 'act:fresh'], 'web/views/b.js': ['act:other', 'act:save'] };
  assert.deepEqual(newControls(before, after), [
    { file: 'web/views/a.js', control: 'act:fresh', known: false },
    { file: 'web/views/b.js', control: 'act:save', known: true },
  ]);
});

test('a control that only moved inside its view, or changed its label, is not new', () => {
  const a = '`<div><button data-act="one">One</button></div><footer><a class="lnk" href="#/x">X</a></footer>`';
  const moved = '`<footer><a class="lnk" href="#/x">X</a></footer><section><div><button data-act="one" class="b">Uno</button></div></section>`';
  assert.deepEqual(one(a, moved), []);
});

test('a fix that adds a control is refused with each control named, and its two ways out', () => {
  const before = { 'web/views/a.js': ['act:save'] }, after = { 'web/views/a.js': ['act:save', 'act:fresh'] };
  const v = judge({ kind: 'fix', body: 'Kind: fix', before, after });
  assert.equal(v.refused, true);
  assert.match(v.message, /act:fresh in web\/views\/a\.js/);
  assert.match(v.message, /Kind: feature/);
  assert.match(v.message, /No new control: <why>/);
  assert.equal(judge({ kind: 'fix', before, after: before }).refused, false);
});

test('"No new control: <why>" lets a fix through; an empty reason, a placeholder or one inside an HTML comment does not', () => {
  const before = {}, after = { 'web/views/a.js': ['act:fresh'] };
  const run = body => judge({ kind: 'fix', body, before, after });
  assert.equal(run('Kind: fix\nNo new control: it only restores a button the last change dropped').refused, false);
  assert.match(run('Kind: fix\nNo new control: it only restores a button').message, /kept as a fix \(No new control: it only restores a button\)/);
  assert.equal(run('Kind: fix\nNo new control:').refused, true, 'empty');
  assert.equal(run('Kind: fix\nNo new control:    \n').refused, true, 'blank');
  assert.equal(run('Kind: fix\nNo new control: <why>').refused, true, 'the template placeholder');
  assert.equal(run('Kind: fix\n<!-- No new control: because -->').refused, true, 'inside a comment');
  assert.equal(run('Kind: fix\n<!--\nNo new control: because\n-->').refused, true, 'inside a comment over lines');
  assert.equal(noNewControlReason('<!-- x -->\nNo new control: real reason'), 'real reason');
  assert.equal(noNewControlReason('See No new control: inside a sentence'), null);
});

test('a feature that adds a control passes; with "No note:" the log names the control and the reason', () => {
  const before = {}, after = { 'web/views/a.js': ['act:fresh'] };
  const v = judge({ kind: 'feature', body: 'Kind: feature\nNo note: only a developer feels it', before, after });
  assert.equal(v.refused, false);
  assert.match(v.message, /act:fresh in web\/views\/a\.js/);
  assert.match(v.message, /No note: only a developer feels it/);
});

test('the script reads whole files of the base and of the pull request, and exits 1 on a refused fix', () => {
  const root = mkdtempSync(join(tmpdir(), 'nc-'));
  for (const [d, body] of [['base', '`<button data-act="save">S</button>`'], ['head', '`<button data-act="save">S</button><button data-act="fresh">F</button>`']]) {
    mkdirSync(join(root, d, 'web/views'), { recursive: true });
    writeFileSync(join(root, d, 'web/views/a.js'), body);
  }
  const run = pr => { try { return { code: 0, out: execFileSync('node', ['scripts/new-controls.mjs'], { cwd: new URL('..', import.meta.url), env: { ...process.env, BASE_DIR: join(root, 'base'), HEAD_DIR: join(root, 'head'), PR_BODY: pr }, encoding: 'utf8', stdio: 'pipe' }) }; } catch (e) { return { code: e.status, out: String(e.stderr) }; } };
  const bad = run('Kind: fix');
  assert.equal(bad.code, 1);
  assert.match(bad.out, /act:fresh in web\/views\/a\.js/);
  assert.equal(run('Kind: fix\nNo new control: restores it').code, 0);
  assert.equal(run('Kind: feature').code, 0);
  assert.deepEqual(controlsOfDir(join(root, 'base')), { 'web/views/a.js': ['act:save'] });
});

test('gate.yml runs the base\'s copy of the check, so a pull request cannot weaken the rule it is judged by', () => {
  const gate = read('.github/workflows/gate.yml');
  assert.match(gate, /ref: '\$\{\{ github\.event\.pull_request\.base\.sha \}\}', path: base/);
  assert.match(gate, /if \[ -f base\/scripts\/new-controls\.mjs \]; then BASE_DIR=base HEAD_DIR=\. node base\/scripts\/new-controls\.mjs;[^\n]*\n\s+env:\n\s+PR_BODY: \$\{\{ github\.event\.pull_request\.body \}\}/);
  assert.doesNotMatch(gate, /node \.?\/?scripts\/new-controls\.mjs/, 'never the pull request\'s own copy');
  assert.ok(gate.indexOf('new-controls.mjs') > gate.indexOf('base/scripts/pr-kind.mjs'), 'beside the kind check');
});

test('the template and CONTRIBUTING give the two ways out, and the template still names no kind and no reason', () => {
  const t = read('.github/pull_request_template.md');
  assert.match(t, /No new control: <why>/);
  assert.equal(noNewControlReason(t), null, 'the line sits in a comment');
  assert.match(read('CONTRIBUTING.md'), /No new control: <why>/);
});

const fixtures = loadFixtures();
const get = n => fixtures.find(f => f.number === n);

test('the replay holds the newest 60 merged pull requests, with controls only as types, actions and file names', () => {
  assert.equal(fixtures.length, 60);
  assert.equal(fixtures[0].number, Math.max(...fixtures.map(f => f.number)));
  for (const f of fixtures) {
    assert.deepEqual(Object.keys(f).sort(), ['after', 'before', 'kind', 'number', 'verdict']);
    for (const side of [f.before, f.after]) for (const [file, list] of Object.entries(side)) {
      assert.match(file, /^(web|mac)\/[\w./-]+$/);
      for (const c of list) assert.match(c, /^(act|data|plain|role|menu):[^\s]*( href=\S*)?$|^plain:\S+ href=\S*$/);
    }
  }
});

test('in the replay, 377 and 381 are refused as fixes with their new buttons named, and 375 is found as a new control', () => {
  for (const [n, want] of [[377, ['data:data-open-page']], [381, ['act:previewstart', 'act:previewstop', 'data:data-open-preview']]]) {
    const f = get(n), v = judge({ kind: f.kind, before: f.before, after: f.after });
    assert.equal(f.kind, 'fix');
    assert.equal(v.refused, true, `${n} refused`);
    assert.deepEqual(v.newControls.map(c => c.control).sort(), want);
  }
  const f = get(375), v = judge({ kind: f.kind, before: f.before, after: f.after });
  assert.deepEqual(v.newControls.map(c => `${c.control} ${c.file}`), ['menu:tryAgain mac/statusitem.swift']);
});

test('in the replay, 386 and 398 show more facts, add no control, and pass as fixes', () => {
  for (const n of [386, 398]) {
    const f = get(n), v = judge({ kind: f.kind, before: f.before, after: f.after });
    assert.equal(f.kind, 'fix');
    assert.deepEqual([v.refused, v.newControls], [false, []], `${n}`);
  }
});

test('the replay prints 50 or more, and one planted wrong verdict makes the number drop', () => {
  assert.ok(fixtures.every(isRight));
  assert.equal(replay(fixtures), 60);
  const out = execFileSync('node', ['scripts/new-controls-replay.mjs'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.ok(Number(out) >= 50, out);
  const planted = structuredClone(fixtures);
  planted[10].verdict.refused = !planted[10].verdict.refused;
  assert.equal(replay(planted), 10, 'right in a row only up to the wrong one');
  const planted2 = structuredClone(fixtures);
  planted2[3].verdict.newControls.push({ file: 'web/views/x.js', control: 'act:never' });
  assert.equal(replay(planted2), 3);
});

test('the replay needs no network and reads nothing outside scripts/ and tests/fixtures/', () => {
  const src = read('scripts/new-controls-replay.mjs') + read('scripts/new-controls.mjs');
  assert.doesNotMatch(src, /fetch\(|https?:\/\/(?!github)|node:https?|node:net|child_process/);
  assert.match(read('scripts/new-controls-replay.mjs'), /\.\.\/tests\/fixtures\/new-controls\//);
  assert.equal(readdirSync(new URL('../tests/fixtures/new-controls/', import.meta.url)).length, 60);
});

test('the replay prints its one number when it is started through a symlinked folder', () => {
  const root = mkdtempSync(join(tmpdir(), 'nc-link-'));
  symlinkSync(fileURLToPath(new URL('..', import.meta.url)), join(root, 'checkout'));
  const out = execFileSync('node', [join(root, 'checkout', 'scripts', 'new-controls-replay.mjs')], { encoding: 'utf8' });
  assert.match(out, /^\d+\n$/);
});

test('spoken words in an action value are a label and are dropped, so a fixture holds no labels', () => {
  assert.deepEqual(controlsOfSource('`<button data-act="say:Ask more questions">x</button>`', 'web/views/a.js'), ['act:say:*']);
});
