// A spot on the picture: a click or tap marks a box and opens the note, a drag of the line never marks one, Escape or an empty
// note removes it, the keyboard marks one from Add note, a spot belongs to the picture under it, and the sent note says where.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDom } from './helpers/dom.mjs';
import { makeSpot, spotAt, middleSpot, moveSpot, sideAt, isDrag, noteWithSpot, spotWords, boxesOf, keepSent, emptySpots, withOpen } from '../web/model/spot.js';
import { answerFooterHtml } from '../web/views/question.js';
import { fileCardButtons } from '../web/views/filecard.js';
import { pageCardHtml } from '../web/views/page-card.js';
import { changesOf, initCard } from '../web/model/page-card.js';
import { openCompareZoom, syncZoom, closeZoom } from '../web/ui/zoom.js';

const P = n => `data:image/png;base64,${n}`;
const card = () => ({ round: 1, body: { text: 'Ship it?', changes: [{ name: 'Header', text: 't', pairs: [{ label: 'Wide', size: '1440x900', before: P('b'), after: P('a') }] }] } });
const page = '<div id="r"><div class="pgcard" data-id="T-1"><form class="qbody" data-id="T-1"><div class="cmp pgcmp" role="slider" tabindex="0" style="--split:50%" aria-valuenow="50"><i class="hdl"></i></div><textarea class="qnote" name="text"></textarea></form></div></div>';

let shared = null; // the page's listeners bind once; every test starts from the same page with clean state
async function setup(width = 400) {
  if (!shared) {
    const dom = makeDom(page);
    dom.install();
    const { S } = await import('../web/core/store.js');
    const { dispatcher } = await import('../web/core/dispatch.js');
    const spot = await import('../web/ctl/spot.js');
    await import('../web/ctl/compare.js'); await import('../web/ctl/pcard.js');
    dispatcher.install(dom.document);
    shared = { dom, S, spot };
  }
  const { dom, S, spot } = shared;
  S.spots = {}; S.noteOpen = {}; S.split = 50; dom.document.querySelectorAll('textarea').forEach(t => { t.value = ''; });
  const c = dom.document.querySelector('.cmp'); c.querySelectorAll('[data-spot]').forEach(n => n.remove());
  c.getBoundingClientRect = () => ({ left: 100, top: 40, width, height: width / 2 });
  const ev = (el, type, init) => el.dispatchEvent(Object.assign(new dom.window.Event(type, { bubbles: true, cancelable: true }), init));
  return { dom, S, spot, c, ev };
}

test('a click or a tap marks a spot, with a pointer and with a finger; the box is a share of the picture', async () => {
  const { dom, S, c, ev } = await setup();
  for (const pointerType of ['mouse', 'touch']) {
    S.spots = {}; S.split = 50;
    ev(c, 'pointerdown', { clientX: 140, clientY: 70, pointerType });
    ev(dom.window, 'pointerup', { clientX: 140, clientY: 70, pointerType });
    const s = S.spots['T-1']?.open;
    assert.ok(s, `${pointerType}: a spot is open`);
    assert.deepEqual([s.x, s.y, s.side], [10, 15, 'before'], `${pointerType}: 40 of 400 across, 30 of 200 down, left of the line`);
    assert.equal(S.noteOpen['T-1'], true, `${pointerType}: the note opens`);
    assert.equal(S.split, 50, `${pointerType}: the line did not move`);
  }
});

test('a drag of the line never marks a spot; a press on the line itself does not either', async () => {
  const { dom, S, c, ev } = await setup();
  for (const pointerType of ['mouse', 'touch']) {
    S.spots = {}; S.split = 50;
    ev(c, 'pointerdown', { clientX: 150, clientY: 70, pointerType });
    ev(dom.window, 'pointermove', { clientX: 160, clientY: 70, pointerType });
    ev(dom.window, 'pointerup', { clientX: 160, clientY: 70, pointerType });
    assert.equal(S.spots['T-1']?.open ?? null, null, `${pointerType}: a drag marks nothing`);
    assert.equal(Math.round(S.split), 15, `${pointerType}: the line followed it`);
    S.split = 50;
    ev(c, 'pointerdown', { clientX: 300, clientY: 70, pointerType }); // on the line (50% of 400 from 100)
    ev(dom.window, 'pointerup', { clientX: 300, clientY: 70, pointerType });
    assert.equal(S.spots['T-1']?.open ?? null, null, `${pointerType}: a press on the line marks nothing`);
    ev(c, 'pointerdown', { clientX: 380, clientY: 70, pointerType }); ev(dom.window, 'pointerup', { clientX: 380, clientY: 70, pointerType });
    assert.equal(S.spots['T-1']?.open?.side, 'after', `${pointerType}: a press right of the line marks a spot on the After picture`);
    ev(c, 'pointerdown', { clientX: 120, clientY: 70, pointerType }); ev(dom.window, 'pointerup', { clientX: 120, clientY: 70, pointerType });
    assert.equal(S.spots['T-1']?.open?.side, 'before', `${pointerType}: a second press on the other side moves the one spot there`);
  }
  assert.equal(isDrag(4), false); assert.equal(isDrag(5), true); assert.equal(isDrag(-9), true);
});

test('Escape removes the spot, and so does an emptied note; a spot is dropped when an empty note is sent', async () => {
  const { dom, S, spot, c, ev } = await setup();
  ev(c, 'pointerdown', { clientX: 140, clientY: 70 }); ev(dom.window, 'pointerup', { clientX: 140, clientY: 70 });
  assert.ok(S.spots['T-1'].open);
  ev(dom.document.querySelector('textarea'), 'keydown', { key: 'Escape' });
  assert.equal(S.spots['T-1'].open, null, 'Escape in the note removes it');
  ev(c, 'pointerdown', { clientX: 140, clientY: 70 }); ev(dom.window, 'pointerup', { clientX: 140, clientY: 70 });
  const t = dom.document.querySelector('textarea');
  t.value = 'a note'; ev(t, 'input', {});
  assert.ok(S.spots['T-1'].open, 'words keep the spot');
  t.value = ''; ev(t, 'input', {});
  assert.equal(S.spots['T-1'].open, null, 'an emptied note removes it');
  ev(c, 'pointerdown', { clientX: 140, clientY: 70 }); ev(dom.window, 'pointerup', { clientX: 140, clientY: 70 });
  assert.equal(spot.spotNote('T-1', '  '), '  '); assert.equal(S.spots['T-1'].open, null, 'an empty send drops it');
});

test('the sent note holds the same place at two window widths, and says which picture', async () => {
  const words = [];
  for (const width of [400, 800]) {
    const { dom, S, spot, c, ev } = await setup(width);
    const x = 100 + width * 0.8, y = 40 + (width / 2) * 0.4; // 80% across, 40% down: right of the line
    ev(c, 'pointerdown', { clientX: x, clientY: y }); ev(dom.window, 'pointerup', { clientX: x, clientY: y });
    words.push(spot.spotNote('T-1', 'Too tight here'));
    spot.spotSent('T-1');
    assert.equal(S.spots['T-1'].open, null); assert.equal(S.spots['T-1'].sent.length, 1, 'the sent spot stays, numbered');
  }
  assert.equal(words[0], words[1]);
  assert.equal(words[0], 'On the marked spot, After picture (80% across, 40% down): Too tight here');
});

test('the keyboard alone marks a spot: Add note offers one at the middle, the arrow keys move it, Escape removes it', async () => {
  const { dom, S, spot, c, ev } = await setup();
  S.split = 20;
  assert.equal(spot.offerSpot('T-1', 'pcard:note:T-1'), true);
  assert.deepEqual(S.spots['T-1'].open, { x: 50, y: 50, side: 'after', kbd: true }, 'the middle, on the picture the line leaves there');
  const html = pageCardHtml({ t: { id: 'T-1' }, q: card() }, { changes: changesOf(card()), st: initCard(), split: 20 });
  assert.match(html, /data-act="pcard:note:T-1"/, 'Add note is on the card');
  const box = dom.document.createElement('i'); box.id = 'spot-open'; box.dataset.spot = 'open'; c.querySelector('#spot-open')?.remove(); c.append(box);
  ev(box, 'keydown', { key: 'ArrowLeft' }); ev(box, 'keydown', { key: 'ArrowDown', shiftKey: true });
  assert.deepEqual([S.spots['T-1'].open.x, S.spots['T-1'].open.y], [48, 60]);
  ev(box, 'keydown', { key: 'Tab' });
  assert.deepEqual([S.spots['T-1'].open.x, S.spots['T-1'].open.y], [48, 60], 'Tab moves nothing');
  for (let i = 0; i < 40; i++) ev(box, 'keydown', { key: 'ArrowRight', shiftKey: true });
  assert.equal(S.spots['T-1'].open.x, 94, 'the box stays whole inside the picture');
  ev(box, 'keydown', { key: 'Escape' });
  assert.equal(S.spots['T-1'].open, null);
});

test('a spot belongs to the picture under it: left of the line is Before, right is After, and moving the line moves the side', () => {
  assert.equal(makeSpot(10, 50, 50).side, 'before'); assert.equal(makeSpot(90, 50, 50).side, 'after');
  assert.equal(sideAt(30, 20), 'after'); assert.equal(sideAt(30, 80), 'before');
  const r = { left: 0, top: 0, width: 200, height: 100 };
  assert.equal(spotAt(20, 50, r, 50).side, 'before'); assert.equal(spotAt(180, 50, r, 50).side, 'after');
  assert.match(spotWords(makeSpot(10, 50)), /^On the marked spot, Before picture$/);
  assert.match(noteWithSpot('x', makeSpot(90, 50)), /^On the marked spot, After picture \(90% across, 50% down\): x$/);
  assert.equal(moveSpot(middleSpot(), 'q'), null);
  const two = keepSent(withOpen(withOpen(emptySpots(), makeSpot(10, 20)), makeSpot(10, 20)));
  assert.deepEqual(boxesOf(withOpen(two, makeSpot(90, 50))).map(b => [b.n, b.side, b.open]), [[1, 'before', false], [2, 'after', true]], 'one spot for each note, several notes');
});

test('Add note is on a question with no picture and no file, and on a plain pick question and a file card', () => {
  const a = { t: { id: 'T-9' }, q: { round: 1, body: { text: 'What should the build do?' } } };
  const text = answerFooterHtml(a, { pick: undefined, draft: '', note: false });
  assert.match(text, /data-act="gnote:T-9"[^>]*>Add note</, 'a text question with its field open still has Add note');
  assert.doesNotMatch(text, /marked spot/i, 'and no spot, no extra words');
  const pick = { t: { id: 'T-9' }, q: { round: 1, body: { text: 'Which?', options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] } } };
  assert.match(answerFooterHtml(pick, { draft: '', note: false }), /Add note/);
  assert.match(answerFooterHtml(pick, { draft: 'words', note: true }), /Add note/, 'also with the note open');
  const fc = { version: 2 };
  assert.match(fileCardButtons({ t: { id: 'T-9' } }, fc, { noteOpen: true }), /Add note/, 'a file card with its note open');
  assert.match(answerFooterHtml(pick, { draft: '', note: false, card: { primary: { act: 'npmsetup', label: 'Set up' } } }), /Add note/, 'the npm card, while a build runs');
});

test('the zoom view shows the same picture, line and spot, and the click, the line and Escape work in it', async () => {
  const { dom, S, spot, c, ev } = await setup();
  const zbox = openCompareZoom(dom.document, c);
  assert.ok(zbox, 'the zoom view opens from the page picture');
  const big = zbox.querySelector('.cmp');
  big.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 500 });
  assert.match(zbox.textContent, /Arrow keys move the spot\. Escape removes it\./);
  ev(big, 'pointerdown', { clientX: 200, clientY: 100 }); ev(dom.window, 'pointerup', { clientX: 200, clientY: 100 });
  assert.deepEqual([S.spots['T-1'].open.x, S.spots['T-1'].open.y, S.spots['T-1'].open.side], [20, 20, 'before'], 'a click in the zoom view marks the same spot, in the picture\'s own percent');
  assert.equal(zbox.querySelectorAll('[data-spot="open"]').length, 1, 'and the zoom view draws it');
  assert.match(zbox.querySelector('.zchip').textContent, /Spot 1 on Before/);
  assert.equal(zbox.querySelector('.zstrip'), null, 'no scroll strip');
  assert.doesNotMatch(zbox.textContent, /Drag sideways/);
  ev(big, 'pointerdown', { clientX: 700, clientY: 100 }); ev(dom.window, 'pointermove', { clientX: 900, clientY: 100 }); ev(dom.window, 'pointerup', { clientX: 900, clientY: 100 });
  assert.equal(Math.round(S.split), 90, 'the line moves in the zoom view');
  assert.equal(c.style.getPropertyValue('--split'), '90%', 'and on the page picture');
  zbox.querySelector('textarea').value = 'a note'; closeZoom(dom.document);
  assert.equal(dom.document.querySelector('.zoom'), null);
  assert.equal(dom.document.querySelector('textarea').value, 'a note', 'the words typed in the zoom view go back to the page');
  assert.ok(S.spots['T-1'].open, 'the spot stays');
  syncZoom(dom.document, 'T-1');
});

test('Add note is on a question while its chat is open, and the page draws the Zoom button and the rail', () => {
  const a = { t: { id: 'T-9' }, q: { round: 1, body: { text: 'Which?', options: [{ id: 'a', label: 'A' }] } } };
  const html = answerFooterHtml(a, { lock: true });
  assert.match(html, /data-act="qchat:note:T-9"[^>]*>Add note</);
  assert.match(html, /qlock/);
  const cardHtml = pageCardHtml({ t: { id: 'T-1' }, q: card() }, { changes: changesOf(card()), st: initCard(), split: 50 });
  assert.match(cardHtml, /data-act="spot:zoom:T-1"[^>]*>Zoom</);
});

test('the note about a spot is one bordered card with the chip, the field, Remove and Send; Remove drops the spot and the words', async () => {
  const { dom, S, c, ev } = await setup();
  dom.document.activeElement?.blur?.();
  ev(c, 'pointerdown', { clientX: 140, clientY: 70 }); ev(dom.window, 'pointerup', { clientX: 140, clientY: 70 });
  assert.notEqual(dom.document.activeElement, c, 'a press that marks leaves the focus off the picture (no outline round it)');
  const html = pageCardHtml({ t: { id: 'T-1' }, q: card() }, { changes: changesOf(card()), st: initCard(), split: 50, note: true });
  assert.match(html, /<div class="spotrail"><div class="spotcard"><span class="spotchip">[\s\S]*<textarea[\s\S]*<div class="spotact"><button[^>]*spot:remove:T-1[^>]*>Remove<\/button><button[^>]*spot:send:T-1[^>]*>Send<\/button><\/div><\/div><\/div>/);
  assert.doesNotMatch(html, /Arrow keys move the spot/, 'a spot marked by a pointer has no keyboard line');
  assert.doesNotMatch(html, /class="qadd"[^>]*spot:send/, 'Send in the note card is a quiet button, not the filled one');
  const b = dom.document.createElement('button'); b.dataset.act = 'spot:remove:T-1'; dom.document.body.append(b);
  S.draft['T-1'] = 'words'; dom.document.querySelector('textarea').value = 'words';
  ev(b, 'click', {});
  assert.equal(S.spots['T-1'].open, null); assert.equal(S.draft['T-1'], ''); assert.equal(dom.document.querySelector('textarea').value, '');
  b.remove();
});

test('after Send the sent note shows as its chip and "Spot N: text"; a plain note has its own card with Cancel and Send', async () => {
  const { dom, S, spot, c, ev } = await setup();
  ev(c, 'pointerdown', { clientX: 140, clientY: 70 }); ev(dom.window, 'pointerup', { clientX: 140, clientY: 70 });
  spot.spotSent('T-1', ' Too tight ');
  const html = pageCardHtml({ t: { id: 'T-1' }, q: card() }, { changes: changesOf(card()), st: initCard(), split: 50, note: false });
  assert.match(html, /<ul class="spotsent"[^>]*><li>(?:<span class="spotpic">[^]*?<\/span>)?<span class="spotchip"><b>1<\/b>Spot 1 on Before<\/span>(?:<span class="spotwhere">on the marked spot<\/span>)?<span class="spottext"><b>Spot 1:<\/b> Too tight<\/span><\/li><\/ul>/);
  const a = { t: { id: 'T-9' }, q: { round: 1, body: { text: 'Which?', options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] } } };
  const plain = answerFooterHtml(a, { draft: '', note: true });
  assert.match(plain, /class="spotcard notecard"[\s\S]*placeholder="Write a note for the build"[\s\S]*spot:cancel:T-9[^>]*>Cancel<[\s\S]*spot:send:T-9[^>]*>Send</);
  assert.doesNotMatch(answerFooterHtml(a, { draft: '', note: false }), /notecard/);
});

test('the keyboard state: the line sits under the field, focus stays on Add note, the arrow keys move the spot from there, and a round that closes drops the spots', async () => {
  const { dom, S, spot, c, ev } = await setup();
  spot.offerSpot('T-1', 'pcard:note:T-1');
  const html = pageCardHtml({ t: { id: 'T-1' }, q: card() }, { changes: changesOf(card()), st: initCard(), split: 50, note: true });
  assert.match(html, /<textarea[\s\S]*<\/textarea><p class="spotkeys">Arrow keys move the spot\. Escape removes it\.<\/p><div class="spotact">/);
  const add = dom.document.createElement('button'); add.dataset.act = 'pcard:note:T-1'; dom.document.querySelector('form').append(add);
  ev(add, 'keydown', { key: 'ArrowRight' });
  assert.equal(S.spots['T-1'].open.x, 52, 'from Add note the arrow key moves the spot');
  assert.equal(S.spots['T-1'].open.kbd, true);
  add.remove();
  spot.spotSent('T-1', 'x'); spot.spotEnd('T-1');
  assert.equal(S.spots['T-1'], undefined, 'the answer closed the round: no spot, no sent note left');
  const a = { t: { id: 'T-1' }, q: { round: 2, body: { text: 'No picture here' } } };
  S.spots['T-1'] = { open: { x: 50, y: 50, side: 'after' }, sent: [{ x: 10, y: 10, side: 'before', text: 'old' }] };
  const none = answerFooterHtml(a, { draft: '', note: true, picture: false });
  assert.doesNotMatch(none, /spotsent|On the marked spot|Spot 1/, 'a question with no picture shows no spot of another one');
});

test('after a click marks a spot the cursor is in the note field, so typing lands there; the spot box has a clear inside; a plain note is one line', async () => {
  const { dom, S, c, ev } = await setup();
  const { onDraw, flush } = await import('../web/core/store.js');
  onDraw(() => {});
  dom.document.activeElement?.blur?.();
  ev(c, 'pointerdown', { clientX: 140, clientY: 70 }); ev(dom.window, 'pointerup', { clientX: 140, clientY: 70 });
  flush();
  assert.equal(dom.document.activeElement, dom.document.querySelector('textarea'), 'the focus is in the note field once the draw has shown it');
  const css = (await import('node:fs')).readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8');
  assert.match(css, /\.qbody \.cmp \.spot \{[^}]*background:none/, 'the box is an outline with a clear inside');
  assert.doesNotMatch(css, /\.spot \{[^}]*rgba\(224,164,88,\.05\)/);
  const a = { t: { id: 'T-9' }, q: { round: 1, body: { text: 'Which?', options: [{ id: 'a', label: 'A' }] } } };
  assert.match(answerFooterHtml(a, { draft: '', note: true }), /class="spotcard notecard"><textarea[^>]*rows="1"/);
});

test('Send sends the note with its place and lists it in the rail, with no open note card under it', async () => {
  const { dom, S, c, ev } = await setup();
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { sent.push([String(url), init?.body]); return { ok: true, status: 200, json: async () => ({}), text: async () => '{}', headers: new Map() }; };
  try {
    ev(c, 'pointerdown', { clientX: 140, clientY: 70 }); ev(dom.window, 'pointerup', { clientX: 140, clientY: 70 });
    S.draft['T-1'] = 'Too tight here'; dom.document.querySelector('textarea').value = 'Too tight here';
    const b = dom.document.createElement('button'); b.dataset.act = 'spot:send:T-1'; dom.document.body.append(b);
    ev(b, 'click', {}); await new Promise(r => setTimeout(r, 50)); b.remove();
  } finally { globalThis.fetch = realFetch; }
  assert.ok(sent.some(([u, body]) => /tickets\/T-1\/notes/.test(u) && /On the marked spot, Before picture \(10% across, 15% down\): Too tight here/.test(body)), 'the note went with its place');
  assert.equal(S.spots['T-1'].open, null); assert.equal(S.spots['T-1'].sent[0].text, 'Too tight here');
  assert.equal(S.noteOpen['T-1'], false, 'after Send the rail shows the chip and the sent line only');
});

test('the zoom view always opens with a spot and its chip, and the note field is one line with no resize corner', async () => {
  const { dom, S, c } = await setup();
  const z = openCompareZoom(dom.document, c);
  assert.ok(S.spots['T-1'].open, 'a spot is offered at the middle when none is marked');
  assert.match(z.querySelector('.zchip').textContent, /Spot 1 on /);
  assert.equal(z.querySelector('textarea').getAttribute('rows'), '1');
  closeZoom(dom.document);
  const html = pageCardHtml({ t: { id: 'T-1' }, q: card() }, { changes: changesOf(card()), st: initCard(), split: 50, note: true });
  assert.match(html, /<textarea[^>]*rows="1"/);
  const css = (await import('node:fs')).readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8');
  assert.match(css, /\.spotcard \.qnote[^{]*\{[^}]*resize:none[^}]*field-sizing:content/);
});

test('a mouse click on Add note puts the cursor in the note field; a key keeps the focus on Add note', async () => {
  const { dom, S, spot } = await setup();
  const { onDraw, flush } = await import('../web/core/store.js');
  onDraw(() => {});
  dom.document.activeElement?.blur?.();
  spot.offerSpot('T-1', '');
  flush();
  assert.equal(dom.document.activeElement, dom.document.querySelector('textarea'), 'a mouse click: typing lands in the note');
  assert.equal(S.spots['T-1'].open.kbd, undefined, 'a spot offered to the mouse has no keyboard line');
});

test('the hint under the picture changes once a spot is marked, and a sent note shows its picture side', async () => {
  const { dom, S, spot, c, ev } = await setup();
  const hint = () => dom.document.querySelector('.spothint span');
  const redraw = () => pageCardHtml({ t: { id: 'T-1' }, q: card() }, { changes: changesOf(card()), st: initCard(), split: 50, note: false });
  assert.match(redraw(), /<span>Click or tap the picture to mark a spot\.<\/span>/);
  ev(c, 'pointerdown', { clientX: 380, clientY: 70 }); ev(dom.window, 'pointerup', { clientX: 380, clientY: 70 });
  assert.match(redraw(), /<span>Drag the box to move it\. Escape removes it\.<\/span>/);
  assert.doesNotMatch(redraw(), /Click or tap/);
  spot.spotSent('T-1', 'x');
  assert.match(redraw(), /Spot 1 on After/);
});
