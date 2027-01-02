// A failed front-end page build is remembered in page.failed and skipped until a newer one is out; Install now tries it again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const store = readFileSync(new URL('../mac/pagestore.swift', import.meta.url), 'utf8');
const update = readFileSync(new URL('../mac/update.swift', import.meta.url), 'utf8');

test('each failing step records the build and sends its reason to the updater', () => {
  assert.match(store, /failed = found\.build; refused = notice/);
  for (const why of ['page.json is not readable', 'PageDist.refusal(meta', 'try install(archive']) {
    assert.ok(store.indexOf(why) > 0, why);
  }
  assert.equal((store.match(/return fail\(/g) || []).length, 3);
  // A download with no answer is passing: it is not remembered, so the next look tries it again, and it names the download.
  const miss = store.split('guard let archive')[1].split('return false')[0];
  assert.match(miss, /refused = PageDist\.downloadMissed/);
  assert.doesNotMatch(miss, /failed = found/);
});

test('the skip is lifted only for Install now, and a good install clears it', () => {
  assert.match(store, /guard retryFailed \|\| found\.build != failed/);
  assert.match(update, /retryFailed: true\) \{ DispatchQueue/);
  assert.doesNotMatch(update.split('case .auto:')[1].split('case .install')[0], /retryFailed/);
  assert.match(store, /failed = nil\n\s+Update\.log\("page/);
});
