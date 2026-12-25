import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plainLine, setupImportHtml } from '../mac/onboarding/setup-import.js';

test('closed, the engine card offers one button to bring a setup in', () => {
  assert.match(setupImportHtml({}), /Use an existing setup/);
});

test('open, it takes a git link or a folder and says what still needs you, in plain words', () => {
  const h = setupImportHtml({ open: true, source: 'https://example.com/me/setup.git', result: { ok: true, lines: [
    { ok: true, kind: 'link', name: '~/.zshrc', detail: 'linked' },
    { ok: false, kind: 'tool', name: 'gh', fix: 'install it: brew install gh' }] } });
  assert.match(h, /Bring it in/);
  assert.match(h, /One thing still needs you/);
  assert.match(h, /Not installed\./);
  assert.doesNotMatch(h, /\.zshrc/); // only what still needs you is listed
});

test('a link line shows the file name only, and text is escaped', () => {
  assert.equal(plainLine({ ok: true, kind: 'link', name: '/a/b/.gitconfig' }).name, '.gitconfig');
  assert.doesNotMatch(setupImportHtml({ open: true, source: '"><script>' }), /<script>/);
});
