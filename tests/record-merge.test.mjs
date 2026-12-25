// Each merged pull request is recorded on the engine repository, so the engine's release counts it: its kind as a ref
// refs/app-kinds/<merged at>-<number>-<kind>, and for a feature its note as an annotated tag refs/app-notes/<merged at>-<number>
// whose message holds the Title, Note, Picture and Steps lines, the picture as a link the release can show.
// The formats are the engine's: scripts/next-version.mjs (appKinds) and scripts/release-notes.mjs (appNotes, noteEntry).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { records } from '../scripts/record-merge.mjs';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
// The engine's parsers, copied: a change on either side shows here.
const ENGINE_KIND = /^refs\/app-kinds\/(\d{8}T\d{6}Z)-\d+-(feature|fix)$/;
const ENGINE_NOTE = /^refs\/app-notes\/(\d{8}T\d{6}Z)-(\d+)$/;
const ENGINE_LINE = label => new RegExp(`^[ \\t]*${label}:[ \\t]*(.*?)[ \\t]*\\r?$`, 'im');
const download = 'https://github.com/o/engine/releases/download/app';
const at = '2026-12-12T02:13:25Z';

test('every merged pull request gets a kind ref the engine parses; one with no kind counts as a fix', () => {
  const fix = records({ number: 90, merged_at: at, body: 'Closes T-1\n\nKind: fix' }, { download });
  assert.equal(fix.kind, 'refs/app-kinds/20261212T021325Z-90-fix');
  assert.match(fix.kind, ENGINE_KIND);
  assert.equal(fix.note, null, 'a fix has no note');
  assert.equal(records({ number: 7, merged_at: at, body: null }, { download }).kind, 'refs/app-kinds/20261212T021325Z-7-fix');
});

test('a feature gets a note tag whose message holds the note and its motion as a link the release can fetch', () => {
  const body = 'Closes T-1\n\nNote: After an update, each install shows what is new.\nMotion: .github/notes/whats-new.gif\n\nKind: feature';
  const r = records({ number: 91, merged_at: at, body }, { download });
  assert.equal(r.kind, 'refs/app-kinds/20261212T021325Z-91-feature');
  assert.match(r.kind, ENGINE_KIND);
  assert.equal(r.note.ref, 'refs/app-notes/20261212T021325Z-91');
  assert.match(r.note.ref, ENGINE_NOTE);
  assert.equal(ENGINE_LINE('Note').exec(r.note.message)[1], 'After an update, each install shows what is new.');
  assert.equal(ENGINE_LINE('Motion').exec(r.note.message)[1], `${download}/note-91-whats-new.gif`);
  assert.deepEqual(r.note.upload, { path: '.github/notes/whats-new.gif', name: 'note-91-whats-new.gif' });
});

test('a feature with a title, a drawn picture and steps gets them in its note tag, the picture uploaded and linked', () => {
  const steps = '[{"target": "#frames", "text": "Pick two cards.", "until": "click"}]';
  const body = `Title: Group cards in a frame\nNote: You can put a frame round cards.\nPicture: .github/notes/frames.svg\nSteps: ${steps}\n\nKind: feature`;
  const r = records({ number: 148, merged_at: at, body }, { download });
  const line = label => ENGINE_LINE(label).exec(r.note.message)?.[1];
  assert.equal(line('Title'), 'Group cards in a frame');
  assert.equal(line('Note'), 'You can put a frame round cards.');
  assert.equal(line('Picture'), `${download}/note-148-frames.svg`);
  assert.deepEqual(JSON.parse(line('Steps')), [{ target: '#frames', text: 'Pick two cards.', until: 'click' }]);
  assert.deepEqual(r.note.upload, { path: '.github/notes/frames.svg', name: 'note-148-frames.svg' });
  const both = records({ number: 9, merged_at: at, body: `${body}\nMotion: .github/notes/f.gif` }, { download });
  assert.equal(ENGINE_LINE('Motion').exec(both.note.message), null, 'a drawn picture is the picture; a motion beside it is left out');
  assert.equal(both.note.upload.name, 'note-9-frames.svg');
});

test('a motion that is already a link, a still with its reason, and an audience line are carried as they are', () => {
  const linked = records({ number: 5, merged_at: at, body: 'Note: A.\nMotion: https://x.test/a.mp4\nKind: feature' }, { download });
  assert.equal(ENGINE_LINE('Motion').exec(linked.note.message)[1], 'https://x.test/a.mp4');
  assert.equal(linked.note.upload, null);
  const still = records({ number: 6, merged_at: at, body: 'Note: B.\nStill: .github/notes/b.png\nMotion failed: no screen\nAudience: developer\nKind: feature' }, { download });
  assert.equal(ENGINE_LINE('Still').exec(still.note.message)[1], `${download}/note-6-b.png`);
  assert.equal(ENGINE_LINE('Motion failed').exec(still.note.message)[1], 'no screen');
  assert.equal(ENGINE_LINE('Audience').exec(still.note.message)[1], 'developer');
});

test('a time given (recording a missed pull request again) names the refs, so a release after the newest tag reads them', () => {
  const r = records({ number: 91, merged_at: at, body: 'Note: A.\nMotion: a.gif\nKind: feature' }, { download, at: '2026-12-12T03:00:00.123Z' });
  assert.equal(r.kind, 'refs/app-kinds/20261212T030000Z-91-feature');
  assert.equal(r.note.ref, 'refs/app-notes/20261212T030000Z-91');
});

test('the record workflow runs on every merge to main, with no path filter, and writes with the engine token', () => {
  const w = read('.github/workflows/record.yml');
  assert.match(w, /^ {2}push:\n {4}branches: \[main\]\n(?! {4}paths)/m, 'every merge to main, whatever it changes');
  assert.doesNotMatch(w, /paths:/);
  assert.match(w, /GH_TOKEN: \$\{\{ secrets\.PAGE_RELEASE_TOKEN \}\}/);
  assert.match(w, /node scripts\/record-merge\.mjs --repo "\$REPO" --pr /);
  assert.match(w, /workflow_dispatch:\n {4}inputs:\n {6}pr:/, 'a missed pull request can be recorded again by hand');
});
