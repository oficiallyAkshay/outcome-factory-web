// A follow-up question: you asked something of an open question and the engine replied (its `reply` entry). The screen shows, in
// order, the title, "You asked:" with your words, the reply, the earlier pictures (two to a row with captions, four at first and
// Show all pictures for the rest), then the choices and the written field. A picture zooms and the arrows step through all of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDom } from './helpers/dom.mjs';
import { askNodeHtml, needsHtml } from '../web/views/question.js';
import { followUp } from '../web/model/questions.js';
import { attachZoom } from '../web/ui/zoom.js';

const P = n => `data:image/png;base64,${n}`;
const t = { id: 'X-1', title: 'a ticket' };
const first = { kind: 'question', round: 1, at: '2026-12-18T10:00:00Z', body: { text: 'Build the answer boxes?', choices: [
  { label: 'Build them', images: [{ src: P('A1'), label: 'Answer box' }, { src: P('A2'), label: 'Mic listening' }, { src: P('A3'), label: 'New goal with attachments' }] },
  { label: 'Change them', images: [{ src: P('A4'), label: 'Voice note' }, { src: P('A5'), label: 'Voice note sent' }] }], images: [{ src: P('A6'), label: 'Settings' }] } };
const reply = { kind: 'reply', at: '2026-12-18T10:05:00Z', body: { text: "Apple's, on the Mac. Whisper is off until you turn it on.", to: 'Which speech engine does the mic use?' } };
const q = { kind: 'question', round: 2, at: '2026-12-18T10:06:00Z', body: { text: "The mic uses Apple's speech. Build as pictured?", choices: [
  { label: 'Build as pictured', description: 'The boxes are built as shown.' }, { label: 'Change it', description: 'Write what to change.' }] } };
const entries = [first, { kind: 'answer', round: 1, at: '2026-12-18T10:04:00Z', body: { choice: null, text: 'Which speech engine does the mic use?' } }, reply, q];
const page = (allPics = {}) => needsHtml([{ t, q, at: 1, outcome: null }], { sel: 'X-1', detail: { 'X-1': { entries } }, allPics });
const pane = (allPics = false) => askNodeHtml({ t, q }, { entries, allPics });

test('a follow-up reads your words, the reply and every earlier picture once, in order', () => {
  const f = followUp(entries, q);
  assert.equal(f.asked, 'Which speech engine does the mic use?');
  assert.equal(f.reply, reply.body.text);
  assert.deepEqual(f.pictures.map(p => p.label), ['Answer box', 'Mic listening', 'New goal with attachments', 'Voice note', 'Voice note sent', 'Settings']);
  assert.equal(followUp([first, q], q), null, 'no reply: no follow-up');
  assert.equal(followUp([reply, first, { ...q, at: '2026-12-18T09:00:00Z' }].map(e => (e === reply ? { ...reply, at: '2026-12-17T10:00:00Z' } : e)), q), null, 'a reply older than the round before is not this one');
});

for (const [name, draw] of [['full page', page], ['pane', pane]]) {
  test(`${name}: title, You asked, the reply, four pictures and Show all pictures, then the choices and the written field`, () => {
    const html = draw();
    const at = s => { const i = html.indexOf(s); assert.ok(i >= 0, `missing ${s}`); return i; };
    const order = [at("Build as pictured?</h1>"), at('You asked: &quot;Which speech engine does the mic use?&quot;'), at('Whisper is off until you turn it on.'),
      at('class="ogrid qprev"'), at('Show all pictures'), at('class="qopts"'), at('<textarea')];
    assert.deepEqual(order, [...order].sort((a, b) => a - b), `in order: ${order}`);
    const grid = html.slice(at('class="ogrid qprev"'), at('Show all pictures'));
    assert.equal((grid.match(/<span class="ofig">/g) ?? []).length, 4, 'four pictures show at first');
    assert.equal((grid.match(/<span class="ofig" hidden>/g) ?? []).length, 2, 'the rest wait for Show all pictures');
    assert.match(grid, /<span class="ocap">Answer box<\/span>/);
    assert.match(html, /<button type="button" class="lnk qmore" data-act="allpics:X-1">Show all pictures<\/button>/);
    assert.doesNotMatch(html, /<textarea[^>]*hidden/, 'the written field is open');
  });

  test(`${name}: Show all pictures shows every picture and goes away`, () => {
    const html = draw(name === 'pane' ? true : { 'X-1': true });
    assert.equal((html.match(/<span class="ofig">/g) ?? []).length, 6);
    assert.doesNotMatch(html, /Show all pictures/);
  });
}

test('a picture zooms and the arrows step through every earlier picture, the hidden ones too', () => {
  const { document: doc, window } = makeDom('<div id="r"></div>');
  doc.getElementById('r').innerHTML = page();
  attachZoom(doc, { inApp: false });
  doc.querySelector('.qprev img.oimg').dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
  const seen = [doc.querySelector('.zoom img').src];
  for (let i = 0; i < 6; i++) {
    doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }));
    seen.push(doc.querySelector('.zoom img').src);
  }
  assert.deepEqual([...new Set(seen)], ['A1', 'A2', 'A3', 'A4', 'A5', 'A6'].map(P));
  assert.match(doc.querySelector('.zoom .zcap').textContent, /6 of 6/);
});

// The engine's own shape (src/questions.mjs followsOf): the follow-up carries `follows` on its body, with the question it follows
// (`asked`), your words on it (`said`) and its pictures, each { caption, description?, image } where image is a stored file's hash.
const H = c => c.repeat(64);
const engineQ = { kind: 'question', round: 2, at: 1797651172393, body: { text: 'Pick one new look for Held?', choices: [{ label: 'Held: A, B or C' }],
  follows: { round: 1, asked: 'Approve the 11 cell groups?', said: 'Grouping: approve the 11 groups\nthe colour is unnecessary',
    pictures: ['a', 'b', 'c', 'd', 'e'].map((c, i) => ({ caption: `Group ${i + 1}`, description: 'why', image: H(c) })) } } };
const engineEntries = [{ kind: 'question', round: 1, at: 1797098480728, body: { text: 'Approve the 11 cell groups?' } },
  { kind: 'answer', round: 1, at: 1797650647922, body: { choice: null, text: engineQ.body.follows.said } }, engineQ];

test("the engine's follows: your words and the earlier pictures, capped, with Show all pictures", () => {
  const f = followUp(engineEntries, engineQ, 'http://e');
  assert.equal(f.asked, engineQ.body.follows.said);
  assert.deepEqual(f.pictures, ['a', 'b', 'c', 'd', 'e'].map((c, i) => ({ src: `http://e/api/blobs/${H(c)}`, label: `Group ${i + 1}` })));
  for (const html of [needsHtml([{ t, q: engineQ, at: 1, outcome: null }], { sel: 'X-1', detail: { 'X-1': { entries: engineEntries } } }),
    askNodeHtml({ t, q: engineQ }, { entries: engineEntries })]) {
    assert.match(html, /You asked: &quot;Grouping: approve the 11 groups/);
    const grid = html.slice(html.indexOf('class="ogrid qprev"'), html.indexOf('Show all pictures'));
    assert.equal((grid.match(/<span class="ofig">/g) ?? []).length, 4);
    assert.equal((grid.match(/<span class="ofig" hidden>/g) ?? []).length, 1);
  }
});
