// A graph card shows three pictures at most: the text of the tickets after the third picture is never read, however many tickets there are.
import test from 'node:test';
import assert from 'node:assert/strict';
import { firstPics } from '../web/model/graph-data.js';

const pic = n => `![shot ${n}](https://pics.test/${n}.png)`;

test('firstPics lists the first three pictures and reads no ticket text after them', () => {
  let reads = 0;
  const kid = body => ({ get body() { reads++; return body; } });
  const kids = [kid('no pictures here'), kid(`${pic(1)} words ${pic(2)}`), kid(`${pic(3)} ${pic(4)}`), ...Array.from({ length: 500 }, (_, i) => kid(`${pic(10 + i)}`))];
  assert.deepEqual(firstPics(kids), ['https://pics.test/1.png', 'https://pics.test/2.png', 'https://pics.test/3.png']);
  assert.equal(reads, 3, `read the text of ${reads} tickets`);
});

test('firstPics keeps the older rules: angle-bracket addresses, no text, fewer than three', () => {
  assert.deepEqual(firstPics([{ body: '![a](<https://x.test/a.png>)' }, { body: null }, {}, { body: 'plain' }]), ['https://x.test/a.png']);
  assert.deepEqual(firstPics([]), []);
});
