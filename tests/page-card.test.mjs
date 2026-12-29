// The web page card of a question: one change at a time in one large before and after picture, a press for each change, one answer
// for all of them, and what the engine found once the change is live. Shown only while `cards.reviews` is on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { changesOf, initCard, press, back, pageAnswer, liveOf, moveLine, lineAt, cardOn, stepsOf, STEPS } from '../web/model/page-card.js';
import { pageCardHtml, pageResultHtml } from '../web/views/page-card.js';
import { ownerSettings } from '../web/model/owner-settings.js';
import { answerFor } from '../web/model/questions.js';

const P = n => `data:image/png;base64,${n}`;
const pair = n => [{ label: 'Wide', size: '1440x900', before: P(`b${n}`), after: P(`a${n}`) }];
const q = (extra = {}) => ({ round: 2, body: { text: 'Ship these looks?', changes: [
  { name: 'Header', text: 'The header is taller.', page: 'https://app.example/home', pairs: pair(1), live: { state: 'matches' } },
  { name: 'Footer', text: 'The footer has links.', page: 'https://app.example/home#foot', pairs: pair(2), live: { state: 'differs', before: P('lb'), after: P('la'), fix: 'T-9' } },
  { name: 'Menu', text: 'The menu is wider.', pairs: pair(3), live: { state: 'not-compared', why: 'the page needs a sign-in' } }], ...extra } });

test('the card is on only while cards.reviews is on, and ships off', () => {
  assert.equal(ownerSettings(null)['cards.reviews'], false);
  assert.equal(ownerSettings({ 'cards.reviews': true })['cards.reviews'], true);
  assert.equal(ownerSettings({ 'cards.reviews': 'yes' })['cards.reviews'], false);
  assert.equal(cardOn({ 'cards.reviews': true }), true);
  assert.equal(cardOn({ 'cards.reviews': false }), false);
});

test('a question with pictures but no pairs has no page card', () => {
  assert.equal(changesOf({ body: { text: 'x', changes: [{ name: 'A', pairs: [] }, { name: 'B', pairs: [{ before: P('x') }] }] } }), null);
  assert.equal(changesOf({ body: { text: 'x' } }), null);
  assert.equal(changesOf(q()).length, 3);
});

test('three changes: press, press, go back, change one press, press: one answer with the three choices', () => {
  const cs = changesOf(q());
  let st = initCard();
  st = press(st, 3, 'ship'); assert.deepEqual([st.at, st.send], [1, false]);
  st = press(st, 3, 'keep'); assert.deepEqual([st.at, st.send], [2, false]);
  st = back(st); assert.equal(st.at, 1);
  st = press(st, 3, 'ship'); // the second press changed from keep to ship
  assert.deepEqual([st.at, st.send], [2, false]);
  st = press(st, 3, 'keep');
  assert.equal(st.send, true, 'the last press asks for the one answer');
  const made = pageAnswer(q(), cs, st, 'one note');
  assert.equal(made.body.card, 'page');
  assert.equal(made.body.round, 2);
  assert.deepEqual(made.body.choices, [{ change: 'Header', choice: 'ship' }, { change: 'Footer', choice: 'ship' }, { change: 'Menu', choice: 'keep' }]);
  assert.equal(made.body.text, 'Header: Ship it\nFooter: Ship it\nMenu: Keep it as is\none note');
});

test('an answer needs a press for every change', () => {
  const cs = changesOf(q());
  assert.equal(pageAnswer(q(), cs, press(initCard(), 3, 'ship'), '').error, 'pick-many');
  assert.equal(back(initCard()).at, 0, 'going back stops at the first change');
  assert.equal(press(initCard(), 3, 'nope').at, 0, 'a press that is neither choice is ignored');
});

test('the changes are counted apart from the open questions: "1 of 2" is the change', () => {
  const cs = changesOf(q());
  const html = pageCardHtml({ t: { id: 'T-1' }, q: q() }, { changes: cs, st: initCard(), split: 50, pos: { n: 2, of: 5 } });
  assert.match(html, /<span class="pgpos"[^>]*>1 of 3<\/span>/);
  assert.doesNotMatch(html, /2 of 5/, 'the count of open questions is not this card\'s');
});

test('the card draws its buttons and one large compare that opens in the zoom view', () => {
  const html = pageCardHtml({ t: { id: 'T-1' }, q: q() }, { changes: changesOf(q()), st: initCard(), split: 50 });
  for (const w of ['Add note', 'Open page', 'Keep it as is', 'Ship it', 'Something else']) assert.match(html, new RegExp(w));
  assert.match(html, /class="cmp pgcmp" role="slider" tabindex="0"[^>]*aria-valuenow="50"/);
  assert.match(html, /data-act="pcard:zoom:T-1"/);
  assert.match(html, /href="https:\/\/app\.example\/home"/);
  assert.match(html, /data-act="pcard:press:T-1:ship"/);
  const last = pageCardHtml({ t: { id: 'T-1' }, q: q() }, { changes: changesOf(q()), st: { at: 2, picks: ['ship', 'keep'] }, split: 50 });
  assert.match(last, /pcard:back:T-1/);
  assert.match(last, /sends your answer for all 3 changes/, 'the last press sends');
});

test('the line moves with a pointer, a finger and the arrow keys, and stays between 0 and 100', () => {
  const rect = { left: 100, width: 400 };
  assert.equal(lineAt(300, rect), 50);
  assert.equal(lineAt(50, rect), 0);
  assert.equal(lineAt(900, rect), 100);
  assert.equal(moveLine(50, 'ArrowLeft'), 45);
  assert.equal(moveLine(50, 'ArrowRight'), 55);
  assert.equal(moveLine(50, 'ArrowRight', true), 70);
  assert.equal(moveLine(2, 'ArrowLeft'), 0);
  assert.equal(moveLine(99, 'ArrowRight'), 100);
  assert.equal(moveLine(50, 'Home'), 0);
  assert.equal(moveLine(50, 'End'), 100);
  assert.equal(moveLine(50, 'Tab'), null);
});

test('the compare answers a pointer press, a finger press and the arrow keys on the page', async () => {
  const dom = makeDom('<div id="r"><form class="qbody"><div class="cmp pgcmp" role="slider" tabindex="0" style="--split:50%" aria-valuenow="50"><i class="hdl"></i></div></form></div>');
  dom.install();
  const { S } = await import('../web/core/store.js');
  const { dispatcher } = await import('../web/core/dispatch.js');
  await import('../web/ctl/compare.js');
  dispatcher.install(dom.document);
  const c = dom.document.querySelector('.cmp');
  c.getBoundingClientRect = () => ({ left: 100, top: 0, width: 400, height: 200 });
  const ev = (el, type, init) => el.dispatchEvent(Object.assign(new dom.window.Event(type, { bubbles: true, cancelable: true }), init));
  for (const pointerType of ['mouse', 'touch']) {
    S.split = 50; c.style.setProperty('--split', '50%');
    ev(c, 'pointerdown', { clientX: 200, clientY: 50, pointerType });
    assert.equal(S.split, 50, `${pointerType}: a press alone does not move the line (it marks a spot on release)`);
    ev(dom.window, 'pointermove', { clientX: 400, clientY: 50, pointerType });
    assert.equal(S.split, 75, `${pointerType} drag`);
    assert.equal(c.style.getPropertyValue('--split'), '75%');
    ev(dom.window, 'pointerup', { clientX: 400, clientY: 50, pointerType });
    ev(dom.window, 'pointermove', { clientX: 120, pointerType });
    assert.equal(S.split, 75, `${pointerType}: a move after the lift does nothing`);
    ev(c, 'pointerdown', { clientX: 400, clientY: 50, pointerType }); // on the line (75% of 400 from 100): the line takes the press
    ev(dom.window, 'pointermove', { clientX: 300, clientY: 50, pointerType });
    assert.equal(S.split, 50, `${pointerType}: a press on the line drags it at once`);
    ev(dom.window, 'pointerup', { clientX: 300, clientY: 50, pointerType });
    S.split = 75;
  }
  ev(c, 'keydown', { key: 'ArrowLeft' });
  assert.equal(S.split, 70);
  assert.equal(c.getAttribute('aria-valuenow'), '70');
  ev(c, 'keydown', { key: 'ArrowRight', shiftKey: true });
  assert.equal(S.split, 90);
  ev(c, 'keydown', { key: 'Home' });
  assert.equal(S.split, 0);
});

test('after a release each result shows: the look is live, both pictures with the fix ticket, or live and not compared with why', () => {
  const cs = changesOf(q());
  assert.equal(liveOf(undefined).state, 'pending');
  assert.equal(liveOf({ state: 'odd' }).state, 'pending');
  const html = pageResultHtml({ t: { id: 'T-1' }, q: q() }, { changes: cs, split: 50 });
  assert.match(html, /Header[\s\S]*The look is live\./);
  assert.match(html, /Footer[\s\S]*T-9[\s\S]*class="cmp pgcmp"[\s\S]*src="data:image\/png;base64,lb"[\s\S]*src="data:image\/png;base64,la"/);
  assert.match(html, /Menu[\s\S]*Live, not compared: the page needs a sign-in/);
  const none = pageResultHtml({ t: { id: 'T-1' }, q: { body: { changes: [{ name: 'Header', pairs: pair(1) }] } } }, { changes: changesOf({ body: { changes: [{ name: 'Header', pairs: pair(1) }] } }), split: 50 });
  assert.match(none, /not live yet/);
  assert.equal(STEPS.length, 4);
  assert.deepEqual(stepsOf(undefined).map(s => s.done), [true, false, false, false]);
  assert.deepEqual(stepsOf({ state: 'matches' }).map(s => s.done), [true, true, true, true]);
});

test('a card that cannot draw leaves the ordinary question', async () => {
  const { pageCardOrNull } = await import('../web/views/page-card.js');
  assert.equal(pageCardOrNull({ t: { id: 'T-1' }, q: q() }, { on: false, st: initCard() }), null, 'off: today\'s form');
  assert.equal(pageCardOrNull({ t: { id: 'T-1' }, q: { body: { text: 'x' } } }, { on: true, st: initCard() }), null, 'no pairs: today\'s form');
  assert.equal(pageCardOrNull({ t: { id: 'T-1' }, q: q() }, { on: true, st: null, changes: 5 }), null, 'a fault in drawing: today\'s form');
  assert.match(pageCardOrNull({ t: { id: 'T-1' }, q: q() }, { on: true, st: initCard() }), /class="pgcard"/);
  assert.equal(answerFor(q(), undefined, '').error, 'write-answer', 'the ordinary form still answers its question');
});

test('the card uses the app\'s own compare and adds no new component: its css only sizes it', () => {
  const css = readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8');
  assert.match(css, /\.qbody \.cmp\.pgcmp \{[^}]*max-width:none/);
});
