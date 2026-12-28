// A question with earlier rounds has one tab for each round. A tab holds only what its round had: its text, pictures and choices.
// The open round (the newest) opens first and takes the answer; an earlier tab is read only. A question with one round has no tabs.
// The Needs page and the graph's question box draw the same tabs, and the ticket history draws a past round's choices with the same part.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDom } from './helpers/dom.mjs';
import { askNodeHtml, needsHtml, choiceCardsHtml } from '../web/views/question.js';
import { followUp, pastRounds } from '../web/model/questions.js';
import { attachZoom } from '../web/ui/zoom.js';

const P = n => `data:image/png;base64,${n}`;
const t = { id: 'X-1', title: 'a ticket' };
const first = { kind: 'question', round: 1, at: '2026-12-18T10:00:00Z', body: { text: 'Build the answer boxes?', choices: [
  { label: 'Build them', description: 'As drawn.', images: [{ src: P('A1'), label: 'Answer box' }, { src: P('A2'), label: 'Mic listening' }] },
  { label: 'Change them', images: [{ src: P('A4'), label: 'Voice note' }] }], images: [{ src: P('A6'), label: 'Settings' }] } };
const reply = { kind: 'reply', at: '2026-12-18T10:05:00Z', body: { text: "Apple's, on the Mac.", to: 'Which speech engine does the mic use?' } };
const q = { kind: 'question', round: 2, at: '2026-12-18T10:06:00Z', body: { text: 'Which direction, in words?', choices: [
  { label: 'Keep it plain', description: 'Text only.' }, { label: 'Make it bold', description: 'Text only too.' }] } };
const entries = [first, { kind: 'answer', round: 1, at: '2026-12-18T10:04:00Z', body: { choice: null, text: 'Which speech engine does the mic use?' } }, reply, q];
const page = (tabs = {}, es = entries, qq = q) => needsHtml([{ t, q: qq, at: 1, outcome: null }], { sel: 'X-1', detail: { 'X-1': { entries: es } }, tabs, draft: 'my draft' });
const pane = (tab = null, es = entries, qq = q) => askNodeHtml({ t, q: qq }, { entries: es, tab, draft: 'my draft' });
const imgs = html => [...html.matchAll(/<img class="oimg" src="([^"]*)"/g)].map(m => m[1]);

test('past rounds are the question entries before the open one, with their answers', () => {
  const p = pastRounds(entries, q);
  assert.deepEqual(p.map(r => r.round), [1]);
  assert.equal(p[0].answer.body.text, 'Which speech engine does the mic use?');
  assert.deepEqual(pastRounds([q], q), []);
  assert.equal(followUp(entries, q).asked, 'Which speech engine does the mic use?');
  assert.deepEqual(followUp(entries, q).pictures, [], 'no picture of one round rides along into another');
});

for (const [name, draw] of [['full page', page], ['pane', (tab, ...r) => pane(tab?.['X-1'] ?? tab, ...r)]]) {
  const at = r => (name === 'pane' ? r : { 'X-1': r });
  test(`${name}: the open round opens first with its own choices and no earlier picture; the earlier round's tab shows its pictures and choices read only`, () => {
    const open = draw(at(null));
    assert.match(open, /role="tab" data-act="rtab:X-1:1:2" aria-selected="false">Round 1</);
    assert.match(open, /role="tab" data-act="rtab:X-1:2:2" aria-selected="true">Round 2 · Open</);
    assert.deepEqual(imgs(open), [], 'round 2 has only text choices: no picture');
    assert.doesNotMatch(open, /Show all pictures/);
    assert.match(open, /Keep it plain/); assert.match(open, /<textarea/);
    const one = draw(at(1));
    assert.deepEqual(imgs(one).sort(), ['A1', 'A2', 'A4', 'A6'].map(P).sort(), 'round 1 shows its own pictures');
    assert.match(one, /Build them/); assert.doesNotMatch(one, /Keep it plain/);
    assert.match(one, /aria-selected="true">Round 1</);
    assert.match(one, /You answered: &quot;Which speech engine/);
    assert.doesNotMatch(one, /<textarea|<button type="submit"|data-act="(pick|gpick|mpick)/, 'an earlier round takes no answer');
    assert.match(one, /class="qopts plist ro"/, 'its choices are the read-only cards');
  });
}

test('a question with one round shows no tabs', () => {
  for (const html of [page({}, [q]), pane(null, [q])]) assert.doesNotMatch(html, /role="tab"|rtabs/);
});

test('a draft stays: the earlier tab draws no field, and the open tab draws the draft again', () => {
  assert.match(page(), />my draft<\/textarea>/);
  assert.doesNotMatch(page({ 'X-1': 1 }), /my draft/);
  assert.match(page({ 'X-1': 2 }), />my draft<\/textarea>/, 'back on the open round, the draft is in the field');
  assert.match(pane(2), />my draft<\/textarea>/);
});

test('the ticket history draws a past round with the same read-only cards, pictures included', () => {
  const html = choiceCardsHtml(first.body.choices, { text: 'Build them' }, { q: { body: first.body } });
  assert.match(html, /class="op many pick"/);
  assert.deepEqual(imgs(html), ['A1', 'A2', 'A4'].map(P));
});

test('the arrows on an opened picture step through the pictures of that round only', () => {
  const { document: doc, window } = makeDom('<div id="r"></div>');
  doc.getElementById('r').innerHTML = page({ 'X-1': 1 });
  attachZoom(doc, { inApp: false });
  doc.querySelector('img.oimg').dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
  const seen = [doc.querySelector('.zoom img').src];
  for (let i = 0; i < 6; i++) { doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true })); seen.push(doc.querySelector('.zoom img').src); }
  assert.deepEqual([...new Set(seen)].sort(), ['A1', 'A2', 'A4', 'A6'].map(P).sort());
});

test('a past round draws no checkbox, marks the answered choice and shows the ticket id', async () => {
  const { pastRoundHtml } = await import('../web/views/question.js');
  const html = pastRoundHtml({ round: 1, q: { body: { text: 'Pick', choices: [{ label: 'Option A' }, { label: 'Option B' }] } }, answer: { body: { text: 'Option A' } } }, { id: 'T-1' });
  assert.ok(!html.includes('class="mk"'));
  assert.ok(html.includes('your answer') && html.includes('T-1'));
  assert.match(html, /You answered: &quot;Option A&quot;/, 'the answer is said above the choices, where a long round still shows it');
  const words = pastRoundHtml({ round: 1, q: { body: { text: 'Pick', choices: [{ label: 'Option A' }] } }, answer: { body: { text: 'Option A\nmake it blue' } } }, { id: 'T-1' });
  assert.match(words, /You answered: &quot;Option A · make it blue&quot;/);
});

test('the round tabs use the app tab bar and the chosen tab is kept for the session', async () => {
  const store = new Map();
  globalThis.sessionStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
  const { setJson, getJson, KEYS, session } = await import('../web/core/persist.js');
  setJson(KEYS.roundTab, { 'X-1': 1 }, session());
  assert.deepEqual(getJson(KEYS.roundTab, {}, session()), { 'X-1': 1 });
  const { roundTabsHtml } = await import('../web/views/question.js');
  assert.match(roundTabsHtml('X-1', [{ round: 1 }], 2, null), /class="tabs rtabs" role="tablist"/);
  delete globalThis.sessionStorage;
});

test('a kept tab is dropped once a newer round is open', () => {
  const q3 = { kind: 'question', round: 3, at: '2026-12-18T10:10:00Z', body: { text: 'Third?', choices: [{ label: 'Go on' }] } };
  const es = [...entries, { kind: 'answer', round: 2, at: '2026-12-18T10:08:00Z', body: { choice: 'Keep it plain' } }, q3];
  // he looked at Round 2 while it was the open round (stored with open: 2); round 3 has since arrived
  const stale = page({ 'X-1': { n: 2, open: 2 } }, es, q3);
  assert.match(stale, /<textarea/, 'the newest round opens, with its answer field');
  assert.match(stale, /Go on/); assert.doesNotMatch(stale, /Keep it plain/);
  assert.match(pane({ n: 2, open: 2 }, es, q3), /<textarea/);
  // a choice made while round 3 is open holds
  assert.doesNotMatch(page({ 'X-1': { n: 2, open: 3 } }, es, q3), /<textarea/);
});
