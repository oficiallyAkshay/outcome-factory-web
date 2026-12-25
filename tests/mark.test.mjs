// The brand mark, "The opening" (sheet 2 of the picked brand): one shared copy of its paths, the Swift copy equal to it, no old two-loop mark left.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { MARK_BLOCKS, MARK_KEY, markSvg } from '../web/ui/mark.js';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the mark is two blocks and an amber key on a 120 grid, the paths of the engine\'s docs/brand/logos/mark.svg', () => {
  assert.equal(MARK_BLOCKS.length, 2);
  assert.match(MARK_BLOCKS[0], /^M15 10H44L49\.5 37\.5A22\.5 22\.5 0 0 0 37\.5 57\.5V112H15/);
  assert.equal(MARK_KEY, 'M47.5 7.5H72.5L66.75 33H53.25Z');
  assert.match(markSvg('x'), /^<svg class="ofmark x" viewBox="0 0 120 120" aria-hidden="true"><path class="blk" d="[^"]+"\/><path class="blk" d="[^"]+"\/><path class="key" d="[^"]+"\/><\/svg>$/);
});

test('the Mac app\'s Swift copy of the paths equals the shared one', () => {
  const swift = read('mac/mark.swift');
  for (const d of [...MARK_BLOCKS, MARK_KEY]) assert.ok(swift.includes(`"${d}"`), d);
});

test('the app icon is the mark on ground #0d0c0a with the paper blocks and the amber key; no old purple accent', () => {
  const swift = read('mac/mark.swift'), icon = read('mac/icon/main.swift');
  assert.match(swift, /amber = NSColor\(srgbRed: 0xe0 \/ 255, green: 0xa4 \/ 255, blue: 0x58 \/ 255/);
  assert.match(swift, /paper = NSColor\(srgbRed: 0xf2 \/ 255, green: 0xef \/ 255, blue: 0xe9 \/ 255/);
  assert.match(swift, /ground = NSColor\(srgbRed: 0x0d \/ 255, green: 0x0c \/ 255, blue: 0x0a \/ 255/);
  assert.match(icon, /Mark\.ground\.setFill\(\)/);
  assert.match(icon, /Mark\.draw\(in: [^\n]*color: Mark\.paper, key: Mark\.amber\)/);
});

test('no screen of the app or the page still draws the old two-loop mark or the old purple accent', () => {
  const walk = d => readdirSync(new URL(`../${d}`, import.meta.url), { withFileTypes: true }).flatMap(e => e.isDirectory() ? (e.name === 'fixtures' || e.name === 'build' || e.name === 'vendor' || e.name === 'whisper' ? [] : walk(`${d}/${e.name}`)) : [`${d}/${e.name}`]);
  for (const f of [...walk('mac'), ...walk('web')].filter(f => /\.(js|swift|html|css|svg)$/.test(f))) {
    assert.doesNotMatch(read(f), /M16 16c-2\.2-3-4-4\.6|8b \/ 255|8b8bf5/i, f);
  }
});

test('the guide gets its mark from the shared module that build.sh copies in', () => {
  assert.match(read('mac/build.sh'), /cp \.\.\/web\/ui\/mark\.js "\$APP\/Contents\/Resources\/onboarding\/mark\.js"/);
  assert.match(read('mac/onboarding/onboarding.js'), /import \{ markInner \} from '\.\/mark\.js'/);
});

test('every name film.js imports from stage.js is exported there (the guide loads)', () => {
  const film = readFileSync(new URL('../mac/onboarding/film.js', import.meta.url), 'utf8');
  const stage = readFileSync(new URL('../mac/onboarding/stage.js', import.meta.url), 'utf8');
  const names = film.match(/import \{([^}]*)\} from '\.\/stage\.js'/)[1].split(',').map(s => s.trim());
  for (const n of names) assert.match(stage, new RegExp(`export (?:const|(?:async )?function|class) ${n}\\b`), `stage.js exports ${n}`);
});
