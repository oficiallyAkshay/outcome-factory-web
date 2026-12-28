// `same --pair` compares one fixed pair of recordings (the screens before this outcome's change and at its last merge), never the
// newest result of main: a planted moved screen in the after recording is counted, a pair it cannot read or plant into reads 999.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { samePair, FAIL } from '../scripts/front-end-check.mjs';

const model = () => ({ sizes: {
  desktop: { home: { controls: [{ k: 'button|go|Go#0', x: 10, y: 10, w: 80, h: 30 }, { k: 'a||Docs#0', x: 100, y: 10, w: 50, h: 30 }], actions: { 'key ?': { changed: true }, 'click button|go|Go#0': { changed: true } } } },
  phone: { home: { controls: [{ k: 'button|go|Go#0', x: 10, y: 60, w: 300, h: 40 }], actions: { 'key ?': { changed: false } } } },
} });
const text = m => JSON.stringify(m);

test('the same pair of recordings counts 0', () => assert.equal(samePair(text(model()), text(model())), 0));

test('a planted moved screen in the after recording is counted, never 0', () => {
  const after = model(); after.sizes.phone.home.controls[0].y += 60;
  assert.equal(samePair(text(model()), text(after)), 1);
});

test('a pair it cannot read or plant into reads 999', () => {
  for (const [a, b] of [['', text(model())], [text(model()), 'not json'], [text(model()), '{}'], [text({ sizes: {} }), text(model())], [text(model()), text({ sizes: { desktop: { home: { controls: [], actions: {} } } } })]])
    assert.equal(samePair(a, b), FAIL);
});

test('same --pair reads two named files and prints one number', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pair-test-'));
  try {
    const after = model(); after.sizes.desktop.home.controls[1].x += 30;
    writeFileSync(join(dir, 'a.json'), text(model())); writeFileSync(join(dir, 'b.json'), text(after)); writeFileSync(join(dir, 'c.json'), text(model()));
    const run = (...f) => execFileSync(process.execPath, ['scripts/front-end-check.mjs', 'same', '--pair', ...f.map(x => join(dir, x))], { encoding: 'utf8' });
    assert.equal(run('a.json', 'b.json'), '1\n');
    assert.equal(run('a.json', 'c.json'), '0\n');
    assert.equal(run('a.json', 'missing.json'), `${FAIL}\n`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
