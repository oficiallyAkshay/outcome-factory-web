import test from 'node:test'; import assert from 'node:assert/strict';
import { manyQ } from '../web/model/questions.js';
test('a question the questions route sends with multi at the top level is a pick-several question', () => {
  assert.equal(manyQ({ ticket: 'OSS-7', multi: true, choices: [] }), true);
  assert.equal(manyQ({ ticket: 'X', multi: false }), false);
});
