import test from 'node:test';
import assert from 'node:assert/strict';
import { LOGOS } from '../mac/onboarding/logos.js';

test('every tool has an inline svg with a viewBox and nothing active', () => {
  for (const k of ['engine', 'linear', 'github', 'claude', 'node']) {
    const s = LOGOS[k];
    assert.equal(typeof s, 'string', k);
    assert.match(s, /^<svg [^>]*viewBox="[^"]+"/, k);
    assert.doesNotMatch(s, /<script|\son\w+\s*=|javascript:/i, k);
    assert.doesNotMatch(s, /<svg[^>]*\s(width|height)=/, k);
  }
});
