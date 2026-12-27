// A failed install of one build is remembered: the same build is not downloaded again, a newer one is, and Install now still tries.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const swift = readFileSync(new URL('../mac/update.swift', import.meta.url), 'utf8');
const core = readFileSync(new URL('../mac/core.swift', import.meta.url), 'utf8');

test('the failed build id is stored and checked before the download', () => {
  assert.match(core, /static func skipsFailedBuild\(_ build: String, failed: String\?\) -> Bool \{ failed == build \}/);
  const check = swift.indexOf('UpdateText.skipsFailedBuild(feed.build');
  assert.ok(check > 0, 'the skip is asked');
  assert.ok(check < swift.indexOf('fetchAndSwap(feed'), 'before the download starts');
  assert.match(swift, /case \.failed = outcome \{ Settings\.d\.set\(feed\.build, forKey: "update\.failedBuild"\)/);
  assert.match(swift, /removeObject\(forKey: "update\.failedBuild"\)/);
});

test('Install now tries the failed build again, and the failure still shows one notice', () => {
  assert.match(swift, /checkAndInstall\(progress: progress, retryFailed: true\)/);
  assert.match(swift, /UpdateText\.shouldReportFailure\(why, last: lastFailure\)/);
});
