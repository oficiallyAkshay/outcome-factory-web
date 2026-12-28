// The site's numbers block is shown in three looks, each built on clearly marked sample numbers, until one is picked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { SAMPLE, LABELS } from '../site/sample.js';

const looks = ['ledger', 'bars', 'sentences'];
const page = n => readFileSync(new URL(`../site/looks/${n}.html`, import.meta.url), 'utf8');

test('the sample covers every number the block shows', () => {
  for (const k of ['installs', 'users', 'outcomesDone', 'outcomesOpen', 'ticketsDone', 'ticketsOpen', 'failureRate', 'pullRequests']) {
    assert.equal(typeof SAMPLE[k], 'number', k);
    assert.ok(LABELS[k], `label of ${k}`);
  }
});

for (const n of looks) {
  test(`look ${n} is a live page with marked sample numbers and the sharing line`, () => {
    const html = page(n);
    assert.match(html, /Sample numbers/);
    assert.match(html, /people who chose to share/);
    assert.match(html, /<script type="module" src="\.\.\/sample\.js"><\/script>|import .*sample\.js/);
    assert.doesNotMatch(html, /<img|https?:\/\//);
  });
}

test('the index links each look and a preview command serves the site folder', () => {
  const index = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
  for (const n of looks) assert.match(index, new RegExp(`looks/${n}\\.html`));
  assert.ok(existsSync(new URL('../scripts/preview-site.sh', import.meta.url)));
  assert.match(readFileSync(new URL('../scripts/preview-site.sh', import.meta.url), 'utf8'), /site/);
});
