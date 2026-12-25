// The cell-state list (docs/design/cell-states.json), which later tickets read: each row sits in exactly one group, its letter is one
// the app's cellOf gives for its stage, each group that reads wrong offers 2 or 3 fixes drawn in the grammar's terms, and each ruled-out
// combination names its code line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cellOf, CELLS } from '../web/model/cells.js';
import { todayCell } from '../docs/design/cell-states-model.js';

const j = JSON.parse(readFileSync(new URL('../docs/design/cell-states.json', import.meta.url), 'utf8'));

// Every letter cellOf can give a ticket at this stage, over every context a page passes.
const lettersOf = stage => {
  const out = new Set();
  for (const intent of ['open', 'cancelled']) for (const live of [null, new Set()]) for (const asking of [null, new Set()]) for (const reading of [null, new Map([['t', {}]])])
    out.add(cellOf({ id: 't', stage, intent }, { live, asking, reading }));
  return out;
};

test('every row is in exactly one known group, and every group has a row', () => {
  const ids = new Set(j.groups.map(g => g.id));
  assert.equal(ids.size, j.groups.length, 'group ids are unique');
  assert.equal(new Set(j.rows.map(r => r.id)).size, j.rows.length, 'row ids are unique');
  for (const r of j.rows) assert.ok(ids.has(r.group), `${r.id}: group ${r.group}`);
  for (const g of j.groups) assert.ok(j.rows.some(r => r.group === g.id), `${g.id} has no row`);
});

test("each row's cell is a letter the app's cellOf gives for its stage, with a hover word and a code line", () => {
  for (const r of j.rows) {
    const { letter } = todayCell(r.cell);
    assert.ok(CELLS.includes(letter), `${r.id}: ${letter}`);
    const stage = r.stage.split('→').at(-1).trim();
    assert.ok(lettersOf(stage).has(letter), `${r.id}: cellOf never gives ${letter} for ${stage}`);
    assert.ok(r.hover && r.from?.length, `${r.id}: hover and code line`);
  }
});

test('a group that reads wrong offers 2 or 3 fixes, each a look, a word and a draw in the grammar; a kept group offers none', () => {
  const FILL = ['none', 'tint', 'solid', 'hatch', 'fade'], TONE = ['acc', 'you', 'bad', 'grey'], RING = ['none', 'solid', 'dash'];
  for (const g of j.groups) {
    assert.ok(g.needs && g.why, `${g.id}: needs and why`);
    if (g.verdict === 'keep' || g.verdict === 'hidden') { assert.ok(!g.fixes?.length, `${g.id} is ${g.verdict}`); continue; }
    assert.equal(g.verdict, 'fix', g.id);
    assert.ok(g.wrong, `${g.id}: what reads wrong`);
    assert.ok(g.fixes.length >= 2 && g.fixes.length <= 3, `${g.id}: ${g.fixes.length} fixes`);
    for (const f of g.fixes) {
      assert.ok(f.look && f.word, `${g.id} ${f.key}: look and word`);
      const d = f.draw;
      assert.ok(d.as ? CELLS.includes(d.as) && (!d.line || CELLS.includes(d.line)) : FILL.includes(d.fill) && TONE.includes(d.tone) && RING.includes(d.ring), `${g.id} ${f.key}: draw`);
    }
    if (g.pick) assert.ok(g.fixes.some(f => f.key === g.pick), `${g.id}: pick ${g.pick} is one of its fixes`);
  }
});

test('every ruled-out combination names why and the code line that rules it out', () => {
  assert.ok(j.impossible.length > 0);
  for (const x of j.impossible) assert.match(x.line, /^(src|web)\/[\w/.-]+\.m?js:\d+/, x.combo);
});

test('a hidden group names the line that hides it', () => {
  for (const g of j.groups.filter(g => g.verdict === 'hidden')) assert.match(g.hiddenBy, /^web\/[\w/.-]+\.js:\d+/, g.id);
});

test('the grammar gives motion a still sign', () => {
  const m = j.grammar.find(s => s.sign === 'motion');
  assert.ok(m?.still);
});
