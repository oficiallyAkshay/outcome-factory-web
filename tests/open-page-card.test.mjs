// The Open page card: four states (ready, opening, opened, failed with its reason), drawn in the three places a question opens
// (the Needs page, the graph's box, the ticket's sheet). It is built from shared parts only, shows no address and no file name,
// and holds one action. The app has one (dark) look, so the three places are checked in it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { askNodeHtml, needsHtml } from '../web/views/question.js';
import { qaHtml } from '../web/views/sheet.js';
import { rounds } from '../web/model/questions.js';
import { pressKey, PRESS_ROUTE } from '../web/model/pagepress.js';

const API = 'http://127.0.0.1:7878';
const body = { text: 'Which look?', page: { url: '/p/look', title: 'Home look', files: [{ name: 'index.html', hash: 'h1', entry: true }] } };
const href = `${API}/p/look`;
const ask = { t: { id: 'X-1', title: 'Pick' }, q: { round: 1, body }, outcome: null, at: Date.now() };
const STATES = { ready: {}, opening: { busy: true }, opened: { opened: true }, failed: { err: 'The page did not answer in 10 seconds.' } };
const views = preview => ({
  pane: needsHtml([ask], { sel: 'X-1', detail: { 'X-1': { id: 'X-1', entries: [] } }, pick: null, api: API, now: Date.now(), preview }),
  box: askNodeHtml(ask, { pick: null, draft: '', api: API, preview }),
  sheet: qaHtml(rounds([{ kind: 'question', round: 1, body }]), { d: { id: 'X-1' }, now: Date.now(), redo: {}, live: false, api: API, docs: {}, preview }),
});
const cardOf = h => h.match(/<div class="st-card qpage[^"]*">[\s\S]*?<\/div><\/div><\/div>/)?.[0];
const SHARED = new Set(['st-card', 'st-row', 'st-t', 'st-c', 'btn', 'sm', 'acc', 'msg-err', 'pill', 'warn', 'bad', 'neutral', 'qsay']);

for (const [name, st] of Object.entries(STATES)) {
  test(`${name}: one card in each place, shared parts only, one action, no address`, () => {
    const preview = { [PRESS_ROUTE]: { on: true }, [pressKey('X-1', href)]: st };
    for (const [where, h] of Object.entries(views(preview))) {
      const c = cardOf(h);
      assert.ok(c, `${where}: the card is drawn`);
      assert.equal((c.match(/data-open-page/g) ?? []).length, 1, `${where}: one action`);
      for (const cls of [...c.matchAll(/class="([^"]+)"/g)].flatMap(m => m[1].split(/\s+/))) assert.ok(SHARED.has(cls) || /^qpage/.test(cls), `${where}: ${cls} is not a shared part`);
      const text = c.replace(/<[^>]*>/g, ' ');
      assert.match(text, /Home look/, `${where}: the page title`);
      assert.doesNotMatch(text, /127\.0\.0\.1|\/p\/look|index\.html|↗/, `${where}: no address, no file name, no arrow`);
      assert.equal((text.match(/Home look/g) ?? []).length, 1, `${where}: the title once`);
    }
  });
}

test('each state says its own thing, and a failure shows its reason', () => {
  const text = st => cardOf(views({ [PRESS_ROUTE]: { on: true }, [pressKey('X-1', href)]: st }).pane).replace(/<[^>]*>/g, ' ');
  assert.match(text(STATES.ready), /Open/); assert.match(text(STATES.opening), /Opening[\s\S]*Opening…/);
  assert.match(text(STATES.opened), /Opened[\s\S]*Open again/);
  assert.match(text(STATES.failed), /Failed[\s\S]*did not answer in 10 seconds[\s\S]*Try again/);
  assert.match(cardOf(views({ [PRESS_ROUTE]: { on: true }, [pressKey('X-1', href)]: STATES.opening }).pane), /disabled aria-busy="true"/);
});

test('a failure wears the bad badge, and the button is a 44 px target', () => {
  const c = cardOf(views({ [PRESS_ROUTE]: { on: true }, [pressKey('X-1', href)]: STATES.failed }).pane);
  assert.match(c, /class="pill bad"/);
  assert.match(readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8'), /\.qpage \.btn \{ min-height:44px/);
});

test('an engine with no press route keeps the plain link, in the same card', () => {
  const c = cardOf(views({}).pane);
  assert.match(c, /<a class="btn sm acc" data-open-page href=/);
});

test('the card draws no part of its own: its markup comes from parts.js', () => {
  const src = readFileSync(new URL('../web/views/pagebtn.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /<(div|button|a|ul|li|i|b)\b/, 'pagebtn.js writes no tag of its own');
});

test('every state draws the same two lines: one badge and one sentence, so the card keeps its height', () => {
  for (const st of Object.values(STATES)) {
    const c = cardOf(views({ [PRESS_ROUTE]: { on: true }, [pressKey('X-1', href)]: st }).pane);
    assert.equal((c.match(/class="pill/g) ?? []).length, 1);
    assert.equal((c.match(/class="qsay/g) ?? []).length, 1);
    assert.equal((c.match(/<b>/g) ?? []).length, 1);
  }
});
