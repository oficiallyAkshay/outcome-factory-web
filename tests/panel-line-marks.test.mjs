// The outcome panel's Done-when lines (Overview, Done when) draw the card's look: the card's six marks from the engine's line state
// only, the card's nesting with its guide lines, no raw Proof or After row, and the card's line card on hover or focus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { same } from './helpers/same.mjs';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { outcomes } from '../web/model/outcomes.js';
import { cardHtml, lineCardHtml } from '../web/card/view.js';
import { overviewHtml } from '../web/views/outcome.js';
import { cardModel } from './helpers/ctx.mjs';

const T = (id, parent, stage, extra = {}) => ({ id, parent, stage, title: id, body: '', updated: 1, ...extra });
const hold = { target: { comparison: '=', number: 0, unit: 'count' }, window: null, trigger: { type: 'clock', at: '10:30' }, source: { type: 'board-query', query: 'differing ids' }, readOn: 'anywhere' };
const rec = (text, state, proof, parents = []) => ({ text, state, parents, ...(proof ? { proof: hold, typedProof: { proof: hold, state: proof, reason: null, lock: { locked: proof === 'locked', waitsFor: proof === 'locked' ? 1 : 0 }, checkIns: [], edits: [] } } : {}) });
function outcome(recs, tickets = []) {
  const lines = recs.map((r, i) => ({ line: i + 1, ...r }));
  const by = Object.fromEntries(outcomes([T('P', null, 'ready', { body: `Done when\n${lines.map(r => `- ${r.text}`).join('\n')}\n`, lines }), ...tickets]).map(o => [o.id, o]));
  return { by, m: cardModel(by.P, by), page: overviewHtml(by.P, { detail: {}, runs: [], now: 5, seen: 0, byOut: by }) };
}
// A line's mark as the card draws it, and as the panel draws it: the first mark element in the row.
const MARK = /<span class="(oc-ring|oc-met|oc-fp [a-z-]+)" role="img" aria-label="([^"]+)">/;
const cardMark = (html, text) => html.split('<div class="oc-row').find(r => r.includes(`<span class="lb">${text}</span>`))?.match(MARK)?.slice(1);
const panelRow = (html, text) => html.split('<details class="dw').find(r => r.includes(`>${text}</span>`));
const panelMark = (html, text) => panelRow(html, text)?.match(MARK)?.slice(1);

test('each of the six marks: the panel draws the same mark as the card, from the engine\'s line state', () => {
  const six = [['Open line', 'open', null, 'oc-ring'], ['Met line', 'met', null, 'oc-met'], ['Locked line', 'open', 'locked', 'oc-fp fp-lock'],
    ['Waiting line', 'wait', 'waiting', 'oc-fp fp-wait'], ['Proved line', 'met', 'met', 'oc-fp fp-ok'], ['Not met line', 'wait', 'not met', 'oc-fp fp-bad']];
  const { m, page } = outcome(six.map(([t, s, p]) => rec(t, s, p)));
  const card = cardHtml(m);
  for (const [text, , , cls] of six) {
    assert.equal(panelMark(page, text)?.[0], cls, `${text}: the panel's mark`);
    assert.deepEqual(panelMark(page, text), cardMark(card, text), `${text}: the same mark as the card`);
  }
  assert.doesNotMatch(page, /class="tick"/, 'no square tick of the panel\'s own');
});

test('a nested pair: the child sits 22 px in under its parent, joined by the card\'s guide lines', () => {
  const { page } = outcome([rec('Root line', 'open'), rec('Child line', 'open', null, [1])]);
  assert.ok(page.indexOf('>Root line</span>') < page.indexOf('>Child line</span>'), 'the child follows its parent');
  const gds = r => [...r.split('</summary>')[0].matchAll(/<i class="gd ([a-z ]+)" style="--k:(\d+)"><\/i>/g)].map(x => `${x[1]}@${x[2]}`);
  assert.match(panelRow(page, 'Root line'), /^ [a-z]+ tree" style="--d:0"/);
  assert.match(panelRow(page, 'Child line'), /^ [a-z]+ tree" style="--d:1"/);
  assert.deepEqual(gds(panelRow(page, 'Root line')), ['dn@1'], 'the parent draws down from its mark');
  assert.deepEqual(gds(panelRow(page, 'Child line')), ['e@1'], 'the child draws its elbow in to its own mark');
  const css = readFileSync(new URL('../web/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.dw\.tree \{[^}]*margin-left:calc\(var\(--d\) \* 22px\)/, 'the indent is 22 px a level, as on the card');
  assert.match(css, /\.dw \.gd \{[^}]*var\(--line3\)/, 'a guide is the card\'s thin --line3 line');
});

test('no raw Proof or After row shows in the panel; the rest of the detail stays', () => {
  const body = 'The picks move over.\n\n## Done when\n\n- [ ] Root line\n- [ ] Picks match\n      The same picks as the old message.\n      Proof: Hold = 0 differing picks, Clock daily 05:30\n      After: root\n';
  const by = Object.fromEntries(outcomes([T('P', null, 'ready', { body })]).map(o => [o.id, o]));
  const page = overviewHtml(by.P, { detail: {}, runs: [], now: 5, seen: 0, byOut: by });
  assert.match(page, /<p class="dw-d">The same picks as the old message<\/p>/);
  assert.doesNotMatch(page, /Proof:|After:|Hold = 0/);
  const eng = outcome([{ ...rec('Picks match', 'wait', 'waiting'), detail: 'The same picks. Proof: Hold = 0 differing picks, Clock daily 05:30' }]).page;
  assert.match(eng, /The same picks\./);
  assert.doesNotMatch(eng, /Proof:|Hold = 0/, 'an engine detail that still holds the row loses it too');
});

test('hovering or focusing a panel line opens the card\'s own line card', async () => {
  const dom = makeDom('<div id="root"></div>');
  dom.install();
  globalThis.addEventListener ??= dom.window.addEventListener.bind(dom.window);
  Object.assign(globalThis, { innerWidth: 1280, innerHeight: 800 });
  const { dispatcher } = await import('../web/core/dispatch.js');
  const { attachCards } = await import('../web/card/hover.js');
  dispatcher.install(dom.document);
  const { m, page } = outcome([rec('Root line', 'open'), rec('Picks match', 'wait', 'waiting', [1])], [T('k1', 'P', 'done', { line: 1 })]);
  attachCards(() => ({ get: id => (id === 'P' ? m : undefined) }));
  dom.document.getElementById('root').innerHTML = page;
  const tip = () => dom.document.querySelector('.oc-tk-tip.oc-lt');
  const ev = (el, type) => el.dispatchEvent(new dom.window.Event(type, { bubbles: true }));
  const row = [...dom.document.querySelectorAll('summary[data-line]')].find(r => r.textContent.includes('Picks match'));
  ev(row, 'mouseover');
  assert.ok(tip(), 'hover opens the line card');
  const want = dom.document.createElement('div'); want.innerHTML = lineCardHtml(m.lines.find(l => l.text === 'Picks match'), Date.now());
  const noNow = h => h.replace(/&quot;now&quot;:\d+/g, 'now'); // the chart data carries the time it was drawn at
  same(noNow(tip().innerHTML), noNow(want.innerHTML), 'the card\'s own line card');
  ev(dom.document.getElementById('root'), 'mouseleave');
  const root = [...dom.document.querySelectorAll('summary[data-line]')].find(r => r.textContent.includes('Root line'));
  ev(root, 'focusin');
  assert.match(tip().innerHTML, /<b>Root line<\/b>[\s\S]*Needs no proof/, 'focus opens it too');
});
