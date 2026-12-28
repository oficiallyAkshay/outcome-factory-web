// The proof card's chat: its button, its place beside the card, the quick actions, the keys it swallows, and the card that stays put.
// On the test DOM through the real controllers; the engine is a fake.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { makeEnv, engineRoutes, T } from './fe-env.mjs';
import { S } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import { placeChat, swallows, QUICK, chatId } from '../web/model/pchat.js';
import { chatButtonHtml, headHtml } from '../web/card/step-head.js';
import { HELP_GROUPS } from '../web/views/help.js';

const INDEX = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/g, '').replace(/<link[^>]*>/g, '');
const dom = makeDom(INDEX);
dom.install();
dispatcher.install(dom.document);
await import('../web/ctl/keys.js');
await import('../web/ctl/pchat.js');
const realST = globalThis.setTimeout;
afterEach(() => new Promise(r => realST(r, 20)));

test('the Chat button is amber while the chat is open, shows lines when a chat exists, and carries no count', () => {
  const shut = chatButtonHtml({ open: false, has: false }), open = chatButtonHtml({ open: true, has: true });
  assert.match(shut, /aria-pressed="false"/); assert.doesNotMatch(shut, /M13 8H7/);
  assert.match(open, /class="lc-chatb on"/); assert.match(open, /aria-pressed="true"/); assert.match(open, /M13 8H7/);
  assert.doesNotMatch(open, /\d+<\/(span|b|i)>/, 'no count');
  assert.match(headHtml({ mark: 'wait', title: 'T', chat: { open: false, has: false } }), /<\/span><button[^>]*data-act="pchat:toggle"/, 'at the head\'s end');
  assert.doesNotMatch(headHtml({ mark: 'wait', title: 'T' }), /pchat/, 'a head with no chat has no button');
});

test('the quick actions are the contract\'s four in order; Mark met and Remove ask for a reason', () => {
  assert.deepEqual(QUICK.map(q => q.label), ['Check now', 'Check and count', 'Mark met', 'Remove']);
  assert.deepEqual(QUICK.filter(q => q.ask).map(q => q.id), ['met', 'remove']);
});

test('the panel joins the card\'s right side with its top and height, and lies over the card when the window is too narrow', () => {
  const card = { left: 100, top: 40, right: 460, width: 360, height: 400 };
  assert.deepEqual(placeChat(card, { width: 1440, height: 900 }), { mode: 'side', left: 460, top: 40, width: 360, height: 400 });
  assert.deepEqual(placeChat(card, { width: 700, height: 900 }), { mode: 'over', left: 100, top: 40, width: 360, height: 400 });
  assert.equal(placeChat({ ...card, height: 200 }, { width: 1440, height: 900 }).height, 200, 'the panel is as tall as its card');
  assert.deepEqual(placeChat({ left: 8, top: 84, right: 1272, width: 1264, height: 800 }, { width: 1280, height: 900 }), { mode: 'over', left: 912, top: 84, width: 360, height: 800 }, 'on a wide card with no room beside it the panel takes its right side');
  // A card partly off a narrow window: the panel over it stays inside the window.
  const off = placeChat({ left: 203, right: 433, top: 40, width: 230, height: 300 }, { width: 390, height: 844 });
  assert.ok(off.left >= 0 && off.left + off.width <= 390, `the panel stays in a 390px window: ${JSON.stringify(off)}`);
  assert.equal(placeChat({ left: -50, right: 310, top: 40, width: 360, height: 300 }, { width: 390, height: 844 }).left, 8, 'a card off the left edge gets its panel pulled in');
});

test('the card\'s place and size are the same before, during and after a check', async () => {
  const box = { left: 100, top: 40, right: 460, width: 360, height: 300 };
  const at = () => JSON.stringify(placeChat(box, { width: 1440, height: 900 }));
  const before = at();
  const env = makeEnv(engineRoutes({ extra: { 'POST tickets/P/lines/1/check': { read: 1, proof: { line: 1, key: 'k', proof: {}, state: 'wait' } } } }));
  const { checkNow } = await import('../web/ctl/proof.js');
  const run = checkNow('P', 1, 50);
  const during = at();
  assert.ok(S.pcheck['P:1']?.busy, 'a check is on its way');
  await run; env.frame();
  assert.equal(during, before); assert.equal(at(), before);
  // The card is locked to its size while the chat is open: pchat.js sets its width and height, and card/hover.js keepIn leaves its top alone.
  const src = readFileSync(new URL('../web/ctl/pchat.js', import.meta.url), 'utf8'), hover = readFileSync(new URL('../web/card/hover.js', import.meta.url), 'utf8');
  assert.match(src, /width: `\$\{r0\.width\}px`, height: `\$\{r0\.height\}px`/);
  assert.match(hover, /const keepIn = \(\) => \{ if \(chatApi\.active\(\)\) return;/);
});

// Every shortcut of the app and of the card, pressed with the chat open: nothing runs, nothing closes, nothing sends.
const KEYS = [
  ...'1234gqrcntejk?/0xyz'.split('').map(key => ({ key })), { key: 'Escape' }, { key: 'Enter' }, { key: 'ArrowDown' }, { key: 'ArrowUp' }, { key: 'ArrowLeft' }, { key: 'ArrowRight' }, { key: 'Home' }, { key: 'End' },
  { key: 'Enter', metaKey: true }, { key: 'Enter', ctrlKey: true }, { key: 'z', metaKey: true }, { key: 'n', metaKey: true }, { key: 'r', metaKey: true }, { key: ',', metaKey: true },
];
test('with the chat open no key of the app or the card does anything, Escape and Command+Enter included', async () => {
  const env = makeEnv(engineRoutes({ tickets: [T('P', null, 'running', { job: 'outcome' })] }));
  env.setRoute({ view: 'graph', ticket: 'P' }, '#/graph/~/P');
  S.pchat = { of: 'P', n: 1, from: null, ask: null };
  const field = dom.document.createElement('textarea'); field.setAttribute('data-cp-text', ''); dom.document.body.append(field);
  const route = JSON.stringify(S.r), sent = env.calls.length;
  for (const target of [dom.document.body, field]) for (const k of KEYS) {
    const e = new dom.window.KeyboardEvent('keydown', { ...k, bubbles: true, cancelable: true });
    target.dispatchEvent(e);
    assert.equal(JSON.stringify(S.r), route, `${k.key} on ${target.tagName} left the route`);
    assert.ok(!S.help && !S.tmodal && !S.pedit && !S.gsign, `${k.key} opened or closed nothing`);
    assert.ok(S.pchat, `${k.key} left the chat open`);
    assert.equal(e.defaultPrevented, false, `${k.key} keeps its typing`);
  }
  assert.equal(env.calls.length, sent, 'no request went out');
  assert.equal(swallows({ key: 'Tab' }), false, 'Tab still moves focus');
  S.pchat = null;
  // The same keys act once the chat is closed.
  dom.document.body.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: '?', bubbles: true, cancelable: true }));
  assert.ok(S.help, 'with the chat closed ? opens the keyboard help');
  S.help = false;
});

test('the keyboard help says the same', () => {
  const g = HELP_GROUPS(false).find(([, t]) => /Proof chat/.test(t));
  assert.ok(g, 'a group for the proof chat'); assert.match(g[1], /no other shortcut works while it is open/);
  assert.ok(g[2].some(([l]) => l === 'New line'));
});

test('the chat id joins the outcome and the line', () => assert.equal(chatId('OF-1', 3), 'OF-1:3'));
