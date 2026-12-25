// An app feature pull request is held to the engine's note rules (scripts/note-gate.mjs), so its note reaches the engine's
// release with a title, a drawn picture and steps. The rules are the engine's own, read from its checkout (OF_ENGINE_DIR,
// default engine/, as the gate check has it); a run outside CI with no checkout skips the rule tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { engineDir, noteGap } from '../scripts/note-gate.mjs';

const engine = engineDir();
const skip = !process.env.CI && !existsSync(resolve(engine, 'scripts/pr-kind.mjs')) && 'no engine checkout: set OF_ENGINE_DIR';
const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const whole = 'Title: Group cards in a frame\nNote: You can put a named frame round cards on a work stream graph.\n'
  + 'Picture: .github/notes/frames.svg\nSteps: [{"target": "#frames", "text": "Pick two cards."}]\n\nKind: feature';

test('a whole feature note passes, and a fix or a feature with "No note" needs nothing', { skip }, async () => {
  assert.equal(await noteGap(whole, { engine }), null);
  assert.equal(await noteGap('Kind: fix', { engine }), null);
  assert.equal(await noteGap('No note: a field only a developer reads\nKind: feature', { engine }), null);
});

test('a feature with no title fails', { skip }, async () => {
  assert.match(await noteGap(whole.replace(/^Title:.*\n/m, ''), { engine }), /no title/);
  assert.match(await noteGap(whole.replace('Group cards in a frame', 'Frames'), { engine }), /1 word; it needs 2 to 6/);
});

test('a feature with a raster still fails, in place of the drawn picture or beside it', { skip }, async () => {
  const still = whole.replace('Picture: .github/notes/frames.svg', 'Still: .github/notes/frames.png\nMotion failed: no screen');
  assert.match(await noteGap(still, { engine }), /no drawn picture/);
  assert.match(await noteGap(whole.replace('frames.svg', 'frames.png'), { engine }), /no drawn picture/);
  assert.match(await noteGap(`${whole}\nStill: .github/notes/frames.png`, { engine }), /raster still or a motion/);
  assert.match(await noteGap(`${whole}\nMotion: .github/notes/frames.gif`, { engine }), /raster still or a motion/);
});

test('the gate checks out the engine before the tests and runs the base\'s note gate on a pull request', () => {
  const w = read('.github/workflows/gate.yml');
  const at = s => w.indexOf(s);
  assert.ok(at('path: engine') > 0 && at('path: engine') < at('node --test'), 'the engine is there for the tests');
  assert.match(w, /node base\/scripts\/note-gate\.mjs/);
  assert.match(w, /HEAD_DIR: \.\n/);
  assert.match(w, /OF_ENGINE_DIR: engine/);
});
