import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the full question page draws no loose picture when a choice has its own', () => {
  const src = readFileSync(new URL('../web/views/question.js', import.meta.url), 'utf8');
  assert.match(src, /attachmentsHtml\(loose\(q, api\)\)/);
  assert.match(src, /filter\(f => !\(own && f\.image\)\)/);
});
