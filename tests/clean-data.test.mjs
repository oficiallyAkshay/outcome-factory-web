import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('--clean-data gives the app a clean folder and reports the first setup screen', () => {
  const clean = read('mac/cleandata.swift');
  assert.match(clean, /"--clean-data"/);
  assert.match(clean, /setenv\("OF_HOME"/);
  assert.match(clean, /first-screen\.json/);
  assert.match(clean, /setupShown/);
  const main = read('mac/main.swift');
  assert.match(main, /CleanData\.enter\(\)/);
  assert.match(main, /CleanData\.report\(shown: onboarding\.window\?\.isVisible/);
  assert.match(read('mac/settings.swift'), /CleanData\.defaults \?\? UserDefaults\.standard/);
  assert.match(read('mac/build.sh'), /cleandata\.swift/);
  assert.doesNotMatch(read('mac/runtime.swift') + read('mac/whisper.swift'), /UserDefaults\.standard/);
});

test('the option is documented', () => {
  assert.match(read('docs/reference.md'), /--clean-data <folder>/);
  assert.match(read('docs/reference.md'), /--quit-after-report/);
});

test('--clean-data names its store with a fixed name, never a per-launch hash', () => {
  const clean = read('mac/cleandata.swift');
  assert.doesNotMatch(clean, /hashValue/);
  assert.match(clean, /let name = "outcome-factory\.clean-data"/);
});
