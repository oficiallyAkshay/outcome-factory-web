import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

test('the README tells a stranger how to download the Mac app with no sign-in', () => {
  assert.match(readme, /## Install the Mac app/);
  assert.match(readme, /https:\/\/github\.com\/oficiallyAkshay\/outcome-factory\/releases\/latest\/download\/OutcomeFactory\.dmg/);
  assert.match(readme, /Applications/);
});

test('the README names the first setup screen the app opens on', () => {
  assert.match(readme, /Connect your tools/);
});
