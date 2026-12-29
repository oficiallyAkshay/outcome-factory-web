// What an earlier screen leaves behind never shows on a later one (split from tests/front-end-check.test.mjs so the slow recording runs beside the rest).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { record, findChrome, SIZES } from '../scripts/front-end-check.mjs';

// A shard records a screen with other screens before it than a single recording does, so nothing an earlier screen leaves may show.
test('a screen reads the same whatever was recorded before it', { skip: !findChrome() && 'no Chrome here', timeout: 240000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'fec-root-')) + '/';
  // The page shows one more button for each thing left behind: storage by any earlier load, a cookie by an earlier screen.
  writeFileSync(join(root, 'index.html'), `<!doctype html><body><div id="main"></div><script>
    const left = { local: localStorage.getItem('k'), session: sessionStorage.getItem('k'), cookie: document.cookie && document.cookie !== 'k=' + location.hash.slice(2) };
    localStorage.setItem('k', '1'); sessionStorage.setItem('k', '1'); if (!document.cookie) document.cookie = 'k=' + location.hash.slice(2); // the first screen's cookie stays
    document.getElementById('main').innerHTML = '<button data-act="go">Go</button>' + Object.keys(left).filter(n => left[n]).map(n => '<button>' + n + '</button>').join('');
  </script>`);
  try {
    const opts = { root, sizes: { desktop: SIZES.desktop }, keys: ['?'], clicks: 1 };
    const after = await record({ ...opts, screens: { first: '#/a', second: '#/b' } });
    const alone = await record({ ...opts, screens: { first: '#/a', second: '#/b' }, shard: [2, 2] });
    assert.deepEqual(after.sizes.desktop.second, alone.sizes.desktop.second);
    for (const cell of Object.values(after.sizes.desktop)) assert.deepEqual(cell.controls.map(c => c.k), ['button|go|Go#0']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
