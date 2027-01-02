// The app's notes go through Shipsheet: its settings, its pinned check in the gate, and the notes that were still recorded as
// git refs on the engine repository before the switch (scripts/notes-to-changes.mjs). The check rules are read from a
// checkout of the pinned Shipsheet commit (SHIPSHEET_DIR, as the gate job sets it); a run with no checkout skips those cases.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { changeFile, unreleased, compact } from '../scripts/notes-to-changes.mjs';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const dir = process.env.SHIPSHEET_DIR;
const skip = !(dir && existsSync(resolve(dir, 'src/run.mjs'))) && 'no Shipsheet checkout: set SHIPSHEET_DIR';
const load = f => import(pathToFileURL(resolve(dir, 'src', f)).href);
const gate = read('.github/workflows/gate.yml');

test('the settings file holds the default styles', () => {
  assert.deepEqual(JSON.parse(read('.shipsheet/settings.json')), { writing: 'default', pictures: 'default' });
});

test('the gate runs the Shipsheet check on a pull request, pinned to the same full commit it checks out for these tests', () => {
  const use = /uses: outcome-factory\/shipsheet@([0-9a-f]{40})/.exec(gate), ref = /repository: outcome-factory\/shipsheet\s+ref: ([0-9a-f]{40})/.exec(gate);
  assert.ok(use && ref, 'both pins are full commits');
  assert.equal(use[1], ref[1]);
  assert.match(gate.slice(use.index - 120, use.index + 200), /github\.event_name == 'pull_request'[\s\S]*mode: check/);
  assert.doesNotMatch(gate, /note-gate|notes\.json/, 'the engine-rule note check is gone');
});

test('the pinned Shipsheet reads the settings and takes the default styles', { skip }, async () => {
  const { loadStyle } = await load('style.mjs');
  const style = loadStyle(p => (p === '.shipsheet/settings.json' ? read(p) : null));
  assert.equal(style.pictures.minTextPx, 10);
  assert.deepEqual(style.pictures.viewports, [1440, 1000, 700]);
});

// One pull request event and its files, for the pinned check (src/run.mjs run).
const check = async (changeText, files = ['web/app.js', '.shipsheet/changes/x.md']) => {
  const { run } = await load('run.mjs');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text font-size="12">a</text></svg>';
  const io = {
    git: a => (a[0] === 'diff' ? files.join('\n') : ''),
    read: p => (p === '.shipsheet/settings.json' ? read(p) : p === '.shipsheet/changes/x.md' ? changeText : p.endsWith('.svg') ? svg : null),
  };
  return run({ event: { pull_request: { base: { sha: 'b' }, head: { sha: 'h' }, body: '', user: { login: 'someone' } } }, env: {}, io });
};
const good = '---\nkind: feature\ntitle: Export a board\nsentence: Export a board as CSV from its menu.\npicture: .github/notes/x.svg\n---\n';

test('a good change file passes the app check', { skip }, async () => {
  const r = await check(good);
  assert.equal(r.ok, true, r.lines.join('\n'));
});

test('a bad change file fails the app check, each with its own rule', { skip }, async () => {
  for (const [text, rule] of [
    [good.replace('kind: feature', 'kind: huge'), /change-fields|kind/],
    [good.replace('Export a board', 'Export'), /wording/],
    [good.replace(/sentence: .*/, 'sentence: Export a board. Then share it.'), /wording/],
    [good.replace(/picture: .*\n/, ''), /change-fields|picture/],
  ]) {
    const r = await check(text);
    assert.equal(r.ok, false, text);
    assert.match(r.lines.join('\n'), rule);
  }
  const none = await check(null, ['web/app.js']);
  assert.equal(none.ok, false, 'a shipped file with no change file fails');
});

// The refs as the old record wrote them (scripts/record-merge.mjs).
const tag = (n, title) => ({ ref: `refs/app-notes/20261231T020520Z-${n}`, message: `Title: ${title}\nNote: You can now ${title.toLowerCase()} from the menu.\nPicture: https://example.test/releases/download/app/note-${n}-pic-${n}.svg\n` });
const since = '2026-12-31T01:00:00Z';

test('only the notes after the newest release count as unreleased, oldest first', () => {
  const notes = [tag(5, 'Export a board'), { ref: 'refs/app-notes/20261230T000000Z-4', message: 'Note: older.' }, tag(3, 'Share a board'), { ref: 'refs/app-kinds/20261231T020520Z-6-fix', message: '' }];
  assert.deepEqual(unreleased(notes, since).map(n => n.number), [3, 5]);
  assert.equal(compact('2026-12-31T01:00:00.000Z'), '20261231T010000Z');
});

test('no app note recorded before the switch is lost: each becomes one change file with its title, sentence, picture and pull', { skip }, async () => {
  const { parseChangeFile } = await load('change.mjs');
  const fresh = unreleased([tag(3, 'Share a board'), tag(5, 'Export a board'), tag(9, 'Print a board')], since);
  assert.equal(fresh.length, 3);
  const made = fresh.map(n => changeFile(n, { has: p => p === '.github/notes/pic-5.svg' }));
  assert.equal(new Set(made.map(c => c.name)).size, 3, 'one file each');
  for (const [i, c] of made.entries()) {
    const rec = parseChangeFile(c.text);
    assert.equal(rec.kind, 'feature');
    assert.equal(rec.pull, String(fresh[i].number));
    assert.equal(rec.title, /^Title: (.*)$/m.exec(fresh[i].message)[1]);
    assert.equal(rec.sentence, /^Note: (.*)$/m.exec(fresh[i].message)[1]);
  }
  assert.equal(parseChangeFile(made[1].text).picture, '.github/notes/pic-5.svg', 'a picture kept in the repository is read from there');
  assert.match(parseChangeFile(made[0].text).picture, /^https:\/\/.*pic-3\.svg$/, 'any other keeps its link');
});

test('a note with no sentence is refused, never dropped silently', () => {
  assert.throws(() => changeFile({ number: 2, message: 'Title: Export a board\n' }), /no Note line/);
});
