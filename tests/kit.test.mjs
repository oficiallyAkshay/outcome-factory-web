import test from 'node:test';
import assert from 'node:assert/strict';
import { classes, unheldClasses, ownerOf, statesOf, tokens, usage, pageHtml } from '../scripts/kit.mjs';
import { PARTS, PAIRS } from '../scripts/kit-parts.mjs';

test('every class of the page CSS belongs to a part of the kit', () => {
  assert.deepEqual(unheldClasses(), []);
});

test('a part left out of the kit makes its classes show as held by no part (the planted bad case)', () => {
  const cls = classes(), withoutButton = PARTS.filter(p => p.id !== 'button');
  const missing = unheldClasses(cls, withoutButton);
  assert.ok(missing.includes('btn'), 'the button class is reported');
  assert.ok(missing.length >= 1);
  assert.equal(ownerOf('a-class-nobody-styles'), null);
});

test('part ids are unique and each part has a name, a kind and a picture selector', () => {
  assert.equal(new Set(PARTS.map(p => p.id)).size, PARTS.length);
  for (const p of PARTS) assert.ok(p.name && p.kind && p.pic && p.owns instanceof RegExp, p.id);
});

test('each named pair points at a part and two selectors, and both are classes of the CSS', () => {
  const cls = classes();
  for (const x of PAIRS) {
    assert.ok(PARTS.some(p => p.id === x.part), x.part);
    for (const s of [x.a, x.b]) assert.ok(cls.has(s.slice(1)), `${s} is in the CSS`);
  }
});

test('states are read from the CSS: the button has hover, pressed and off', () => {
  const st = statesOf(PARTS.find(p => p.id === 'button'));
  assert.equal(st.hover, true); assert.equal(st.pressed, true); assert.equal(st.off, true);
});

test('the tokens include the colours, the type sizes and the space steps of :root', () => {
  const names = tokens().map(t => t.name);
  for (const n of ['--bg', '--acc', '--t3', '--s4', '--r']) assert.ok(names.includes(n), n);
});

test('the page lists every part, the files that use it and an empty held-by-none list', () => {
  const html = pageHtml({});
  for (const p of PARTS) assert.ok(html.includes(`id="kit-${p.id}"`), p.id);
  assert.ok(html.includes('Nothing: every class of the CSS belongs to a part above.'));
  assert.ok(Object.keys(usage()).length === PARTS.length);
});
