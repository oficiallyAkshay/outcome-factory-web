// `same --pair` compares one fixed pair of recordings (the screens before this outcome's change and at its last merge), never the
// newest result of main: a planted moved screen in the after recording is counted, a pair it cannot read or plant into reads 999.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { samePair, sumPairs, FAIL } from '../scripts/front-end-check.mjs';

const model = (commit = 'aaa111') => ({ commit, sizes: {
  desktop: { home: { controls: [{ k: 'button|go|Go#0', x: 10, y: 10, w: 80, h: 30 }, { k: 'a||Docs#0', x: 100, y: 10, w: 50, h: 30 }], actions: { 'key ?': { changed: true }, 'click button|go|Go#0': { changed: true } } } },
  phone: { home: { controls: [{ k: 'button|go|Go#0', x: 10, y: 60, w: 300, h: 40 }], actions: { 'key ?': { changed: false } } } },
} });
const text = m => JSON.stringify(m);

test('two recordings of two commits with the same screens count 0', () => assert.equal(samePair(text(model('aaa111')), text(model('bbb222'))), 0));

test('one recording twice, or commits that are the same or missing, read 999', () => {
  assert.equal(samePair(text(model()), text(model())), FAIL); // identical bytes
  const after = model('aaa111'); after.sizes.phone.home.controls[0].y += 60;
  assert.equal(samePair(text(model('aaa111')), text(after)), FAIL); // different screens, same commit
  const bare = model(); delete bare.commit;
  assert.equal(samePair(text(bare), text(model('bbb222'))), FAIL);
  assert.equal(samePair(text(model('aaa111')), text(bare)), FAIL);
});

test('a planted moved screen in the after recording is counted, never 0', () => {
  const after = model('bbb222'); after.sizes.phone.home.controls[0].y += 60;
  assert.equal(samePair(text(model()), text(after)), 1);
});

test('a pair it cannot read or plant into reads 999', () => {
  for (const [a, b] of [['', text(model())], [text(model()), 'not json'], [text(model()), '{}'], [text({ commit: 'a', sizes: {} }), text(model())], [text(model()), text({ commit: 'b', sizes: { desktop: { home: { controls: [], actions: {} } } } })]])
    assert.equal(samePair(a, b), FAIL);
});

test('same --pair reads two named files and prints one number', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pair-test-'));
  try {
    const after = model('bbb222'); after.sizes.desktop.home.controls[1].x += 30;
    writeFileSync(join(dir, 'a.json'), text(model())); writeFileSync(join(dir, 'b.json'), text(after)); writeFileSync(join(dir, 'c.json'), text(model('ccc333'))); writeFileSync(join(dir, 'd.json'), text(model()));
    const run = (...f) => execFileSync(process.execPath, ['scripts/front-end-check.mjs', 'same', '--pair', ...f.map(x => join(dir, x))], { encoding: 'utf8' });
    assert.equal(run('a.json', 'b.json'), '1\n');
    assert.equal(run('a.json', 'c.json'), '0\n');
    assert.equal(run('a.json', 'd.json'), `${FAIL}\n`);
    assert.equal(run('a.json', 'missing.json'), `${FAIL}\n`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('sumPairs adds the differences of every pair and needs each before to be the first parent of its after', () => {
  const moved = model('bbb222'); moved.sizes.phone.home.controls[0].y += 60;
  const parents = { bbb222: 'aaa111', ddd444: 'ccc333', zzz999: 'qqq000' };
  const parentOf = sha => parents[sha];
  const ok = [{ before: text(model('aaa111')), after: text(moved) }, { before: text(model('ccc333')), after: text(model('ddd444')) }];
  assert.equal(sumPairs(ok, { parentOf }), 1);
  // a before commit that is not the parent of its after commit reads 999, even when the screens are the same
  assert.equal(sumPairs([...ok, { before: text(model('aaa111')), after: text(model('zzz999')) }], { parentOf }), FAIL);
  assert.equal(sumPairs([{ before: text(model('aaa111')), after: text(model('ddd444')) }], { parentOf }), FAIL);
  assert.equal(sumPairs([], { parentOf }), FAIL); // no pair at all
  assert.equal(sumPairs(ok, { parentOf: () => { throw new Error('gh down'); } }), FAIL); // a missing commit
});

test('a screen settled with a reason for the merge is left out of the count; another screen still counts, and a reason that is too short does not count', () => {
  const moved = model('bbb222'); moved.sizes.phone.home.controls[0].y += 60; moved.sizes.desktop.home.controls[0].x += 60;
  const reason = 'The phone home moves its button down because the shared parts add a row above it.';
  assert.equal(samePair(text(model('aaa111')), text(moved), { settled: { bbb222: { 'phone/home': reason } } }), 1);
  assert.equal(samePair(text(model('aaa111')), text(moved), { settled: { bbb222: { 'phone/home': reason, 'desktop/home': reason } } }), 0);
  assert.equal(samePair(text(model('aaa111')), text(moved), { settled: { bbb222: { 'phone/home': 'short' } } }), 2);
  assert.equal(samePair(text(model('aaa111')), text(moved), { settled: { ccc333: { 'phone/home': reason } } }), 2);
});

test('the settled file gives each screen a reason, for both merges of the pair', () => {
  const settled = JSON.parse(readFileSync(new URL('../scripts/front-end-settled.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(settled).sort(), ['77ae7ee60b6e', 'f9a8ac2eb332']);
  for (const cells of Object.values(settled)) for (const [k, why] of Object.entries(cells)) { assert.match(k, /^(desktop|phone|mac)\/\w+$/); assert.ok(why.length > 20); }
});

test('PAIR names the release alone: the recordings are one pair for each merge', async () => {
  const { PAIR } = await import('../scripts/front-end-check.mjs');
  assert.deepEqual(PAIR, { release: 'front-end-pair' });
});
