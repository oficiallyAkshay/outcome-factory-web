// The work stream title card: a switcher over the stream's own controls, with a thin line and a glowing handle for each
// wait across streams. The switcher and a list row open by a click anywhere on them but a pause; the list stays open through a redraw and
// closes on a pick, a click outside and Escape; − and + never move; each side has one handle for each outcome at the other end.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { graphHtml } from '../web/views/graph-chrome.js';
import { setHtml } from '../web/core/mount.js';
import { dispatcher } from '../web/core/dispatch.js';
import { S } from '../web/core/store.js';
import '../web/ctl/graph.js';
import { makeDom } from './helpers/dom.mjs';


const css = readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8');
const rule = sel => [...css.matchAll(new RegExp(`(?:^|\\n|\\} )${sel.replace(/[.*()~>]/g, '\\$&')} \\{([^}]*)\\}`, 'g'))].map(m => m[1]).join(';'); // every rule for that selector
const node = { id: 'o1', key: 'P', kind: 'outcome', title: 'Outcome one', asks: 0, live: [] };
const slotsOf = n => id => ({ id, used: Math.min(1, n), slots: n, max: 20, can: n, held: '' });
const h = (streams, opts = {}) => graphHtml({ nodes: [node], links: [], columns: [], lanes: true, streams }, { ws: 'web', wsPause: { id: 'web', off: false, label: 'workstream' }, slotsOf: slotsOf(3), ...opts });
const base = [{ id: 'web', n: 3, questions: 2 }, { id: 'docs', n: 1, questions: 1 }, { id: 'site', n: 1, questions: 0 }];
const wait = ms => new Promise(r => setTimeout(r, ms));
afterEach(() => wait(5));

// One test DOM for the file; its events go through the document listeners the app installs (core/dispatch.js), as in the browser.
const dom = makeDom('<div id="root"></div>'); dom.install(); dispatcher.install(dom.document);
// The test DOM has no `open` property on <details>; a browser reflects it to the attribute, so this does too.
Object.defineProperty(dom.window.HTMLElement.prototype, 'open', { configurable: true, get() { return this.hasAttribute('open'); }, set(v) { if (v) this.setAttribute('open', ''); else this.removeAttribute('open'); } });
const doc = dom.document, root = doc.getElementById('root');
const press = (target, type = 'click', init = {}) => {
  const e = type === 'keydown' ? new dom.window.KeyboardEvent(type, { bubbles: true, cancelable: true, ...init }) : new dom.window.MouseEvent(type, { bubbles: true, cancelable: true });
  target.dispatchEvent(e); return e;
};

test('the switcher is one button: its name, its question cell and its arrow sit inside the one clickable box', () => {
  const html = h(base);
  const sw = html.match(/<div class="wssw[^"]*"><details class="wsdd" data-keep-open><summary class="wsn"[^>]*>Web<\/summary>[^]*?<\/details>(<span class="kq qn"[^>]*>2 Q<\/span>)<svg class="ico"/);
  assert.ok(sw, 'name, then the question cell, then the arrow, all in the switcher');
  assert.match(rule('.wssw'), /position:relative/, 'the box is the click area\'s frame');
  assert.match(rule('.wsn::after'), /position:absolute; inset:0/, 'the name\'s click area covers the whole box, the question cell and arrow included');
  assert.doesNotMatch(rule('.wsdd'), /position:/, 'the details element is not a frame of its own: the area reaches the switcher\'s edges');
});

test('a row of the list opens its stream by a click anywhere on it but its pause', () => {
  const row = h(base).match(/<div class="wsr">[^]*?<span class="kq qn"[^]*?<\/span><\/div>/)[0];
  assert.equal((row.match(/<a /g) ?? []).length, 1, 'one link in the row');
  assert.equal((row.match(/<button/g) ?? []).length, 1, 'its pause is the only other control');
  assert.match(row, /<a class="wsn" href="#\/graph\/@docs">Docs<\/a>/);
  assert.match(rule('.wsr'), /position:relative/, 'the row is the link\'s frame, so the link\'s area covers the row');
  assert.match(rule('.wsn::after'), /inset:0/);
  assert.match(css, /:is\(\.wset, \.wsr\) > \.hstate \{ position:relative; z-index:var\(--z-base\)/, 'the pause sits above the link\'s area: a click on it is the pause\'s');
  assert.doesNotMatch(row, /slstep|lslot/, 'no row has − or +');
});

test('the switcher and every row show the question cell when the stream has questions, and none when it has none', () => {
  const html = h(base);
  const list = html.match(/<div class="wslist">([^]*?)<\/div><\/details>/)[1].split('<div class="wsr').filter(Boolean);
  assert.equal(list.length, 2, 'a row for each other stream');
  assert.match(list[0], /<a class="wsn" href="#\/graph\/@docs">[^]*<span class="kq qn" title="1 question for you">1 Q<\/span>/);
  assert.doesNotMatch(list[1], /kq qn/, 'site has none: no cell');
  assert.match(html, /<\/details><span class="kq qn" title="2 questions for you">2 Q<\/span><svg/, 'the switcher shows the open stream\'s');
  assert.doesNotMatch(h(base.map(s => ({ ...s, questions: 0 }))), /kq qn/, 'no questions anywhere: no cell');
});

test('the list stays open through a redraw, a pause in it included, and closes on a pick, a click outside and Escape', () => {
  setHtml(root, h(base));
  const dd = () => root.querySelector('.wsdd'), open = () => dd().hasAttribute('open'), redraw = (streams = base, o = {}) => setHtml(root, h(streams, o));
  const show = () => dd().setAttribute('open', '');
  assert.equal(open(), false, 'closed to start');
  show(); redraw(); assert.equal(open(), true, 'a redraw leaves it open');
  redraw(base, { wsPause: { id: 'web', off: true, label: 'workstream' } }); assert.equal(open(), true, 'a pause redraws the card and leaves it open');
  redraw(base.map(s => (s.id === 'docs' ? { ...s, off: true } : s))); assert.equal(open(), true, 'a pause in the list itself too');
  press(root.querySelector('.wsr .hstate')); assert.equal(open(), true, 'a click on a pause in the list is the pause\'s: the list stays');
  press(root.querySelector('summary')); assert.equal(open(), true, 'the click on the switcher itself belongs to the details element, which toggles it');
  press(root.querySelector('.wsr .wsn')); assert.equal(open(), false, 'a pick closes it');
  show(); press(doc.body); assert.equal(open(), false, 'a click outside closes it');
  show(); press(root.querySelector('.wset .hstate')); assert.equal(open(), false, 'a click on the controls under it is outside the switcher');
  show(); press(doc.body, 'keydown', { key: 'a' }); assert.equal(open(), true, 'another key leaves it');
  press(doc.body, 'keydown', { key: 'Escape' }); assert.equal(open(), false, 'Escape closes it');
});

test('− and + keep their place from 0 slots to the most a stream can have', () => {
  const tail = n => h(base, { slotsOf: slotsOf(n) }).match(/<div class="wset">[^]*?<\/div><\/div>/)[0];
  const shape = n => tail(n).replace(/<span class="wscells">[^]*?<\/span><\/span>|<span class="wscells"><\/span>/, '<span class="wscells"></span>').replace(/lslot:web:-?\d+/g, 'lslot:web:N').replace(/ disabled/g, '');
  for (const n of [0, 1, 3, 8, 9, 20]) {
    const t = tail(n);
    assert.equal(shape(n), shape(1), `${n} slots: the same markup around the cells`);
    assert.match(t, /<\/span><button type="button" class="tbtn slstep" data-act="lslot:web:[^"]+" aria-label="One fewer slot for Web"[^>]*>−<\/button><button type="button" class="tbtn slstep" data-act="lslot:web:[^"]+" aria-label="One more slot for Web"[^>]*>\+<\/button><\/div>/, `${n} slots: − and + close the row`);
    assert.equal((t.match(/class="c [rn]/g) ?? []).length, Math.min(n, 8), `${n} slots: at most 8 cells`);
    assert.equal(n > 8 ? t.match(/<em>\+(\d+)<\/em>/)[1] : null, n > 8 ? String(n - 8) : null, 'past 8 the rest are +N');
  }
  assert.match(tail(0), /lslot:web:-1"[^>]*disabled/, 'at 0 the − is disabled, where it stands');
  assert.match(tail(20), /lslot:web:21"[^>]*disabled/, 'at the most the + is disabled, where it stands');
  assert.match(rule('.wset'), /display:flex/); assert.match(rule('.wscells'), /flex:1; min-width:0/, 'the cells take what is left and shrink; the buttons never move');
  assert.match(css, /\.wset > \.slstep[^}]*\}/); assert.match(rule('.tbtn.slstep'), /width:var\(--h-btn\)/, 'a step button has one fixed width');
  assert.match(rule('.gtitle.ws'), /width:min\(296px[^}]*height:94px/, 'the card has one fixed size');
});

const entry = (i, more = {}) => ({ key: `X${i}`, title: `Outcome ${i}`, stage: 'running', ws: `s${i}`, met: 1, lines: 3, left: ['a', 'b', 'c', 'd'], mine: ['Mine one', 'Mine two', 'Mine three'], ...more });
const many = n => Array.from({ length: n }, (_, i) => entry(i + 1));
const handles = (ins, outs, opts = {}) => h([{ id: 'web', n: 3, ins, outs, blocksIn: ins.length, blocksOut: outs.length }, ...base.slice(1)], opts);
const count = (html, side) => (html.match(new RegExp(`class="gh ${side}[ "]`, 'g')) ?? []).length;

test('each side has one handle for each outcome in another stream, with its summary and its link, for 0, 1, 5 and 6 outcomes', () => {
  const none = handles([], []);
  assert.deepEqual([count(none, 'in'), count(none, 'out'), /ghtip/.test(none)], [0, 0, false], '0: no handle, no summary');
  const one = handles([entry(1)], []);
  assert.deepEqual([count(one, 'in'), count(one, 'out')], [1, 0], '1: one handle on the left only');
  const tip = one.match(/<div class="ghtip in"[^>]*>([^]*?)<\/div>/)[1];
  assert.match(tip, /Waits on <b>S1<\/b>/); assert.match(tip, /<p class="t">Outcome 1<\/p>/, 'the summary names the outcome');
  assert.match(tip, /Running · 1 of 3 lines met/, 'its state and lines met');
  assert.equal((tip.match(/<li>/g) ?? []).length, 3, 'up to 3 open lines'); assert.match(tip, /\+1 more/);
  assert.match(tip, /Holds up <b>Mine one<\/b>, <b>Mine two<\/b> \+1 more/, 'this stream\'s outcomes it is joined to');
  assert.match(one, /<a class="gh in" href="#\/graph\/@s1" style="[^"]*" aria-label="Waits on Outcome 1, in S1">/, 'the link opens that stream\'s graph');
  const five = handles(many(5), many(5).map(x => ({ ...x, key: `Y${x.key}`, ws: `t${x.ws}` })));
  assert.deepEqual([count(five, 'in'), count(five, 'out')], [5, 5], '5: a handle for each');
  for (let i = 1; i <= 5; i++) { assert.match(five, new RegExp(`href="#/graph/@s${i}"[^>]*aria-label="Waits on Outcome ${i}, in S${i}"`)); assert.match(five, new RegExp(`class="ghtip out"[^>]*>[^]*?Outcome ${i}`)); }
  assert.doesNotMatch(five, /Waits on \d+ more|Blocks \d+ more/, 'none stands for the rest');
  const six = handles(many(6), many(6));
  assert.deepEqual([count(six, 'in'), count(six, 'out')], [5, 5], '6: five handles; the last stands for the rest');
  const rest = six.match(/<div class="ghtip in"[^>]*><p class="k">Waits on 2 more<\/p><ul>([^]*?)<\/ul>/)[1];
  assert.match(rest, /Outcome 5 <span>S5<\/span>/); assert.match(rest, /Outcome 6 <span>S6<\/span>/, 'its summary lists them');
  assert.match(six, /href="#\/graph\/@s5"[^>]*aria-label="Waits on Outcome 5, in S5; Outcome 6, in S6"/, 'and it opens the first one\'s stream');
  const twelve = handles(many(14), []);
  assert.match(twelve, /Waits on 10 more<\/p><ul>(<li>[^]*?<\/li>){8}<li class="m">\+2 more<\/li>/, 'a long rest lists 8 and counts the others');
});

test('a handle is a line out of the card\'s side to a small glowing dot: amber on the left, blue on the right, shown in one place', () => {
  assert.match(rule('.gh.out'), /--h:var\(--info\)/); assert.match(rule('.gh'), /--h:var\(--acc\)/, 'blue on the right, amber on the left');
  assert.match(rule('.gh i'), /width:7px; height:7px[^}]*box-shadow:0 0 8px/, 'a small glowing dot');
  assert.match(rule('.ghtip'), /top:calc\(100% \+ var\(--s2\)\); left:-1px; right:-1px/, 'always under the card, the same place');
  assert.match(css, /\.gh:is\(:hover, :focus-visible, \.tap\) \+ \.ghtip \{ display:block \}/, 'on hover, on the keyboard and on a tap');
  assert.doesNotMatch(css, /\.gcap/, 'the solid end caps are gone');
});

test('on a phone, the first tap on a handle shows its summary and the second opens the stream; a pointer that hovers opens it at once', () => {
  const html = o => handles([entry(1), entry(2)], [], o), mm = globalThis.matchMedia, handle = n => doc.querySelectorAll('a.gh')[n - 1];
  try {
    setHtml(root, html({})); S.ghTap = null;
    globalThis.matchMedia = q => ({ matches: /hover:\s*none/.test(q) });
    const first = press(handle(1)); assert.equal(first.defaultPrevented, true, 'the first tap opens nothing'); assert.equal(S.ghTap, '#/graph/@s1');
    setHtml(root, html({ tap: S.ghTap }));
    assert.match(root.innerHTML, /<a class="gh in tap" href="#\/graph\/@s1"/, 'the handle is marked: its summary shows');
    assert.match(css, /\.gh:is\(:hover, :focus-visible, \.tap\) \+ \.ghtip \{ display:block \}/);
    const other = press(handle(2)); assert.equal(other.defaultPrevented, true, 'a tap on another handle moves the summary'); assert.equal(S.ghTap, '#/graph/@s2');
    const second = press(handle(2)); assert.equal(second.defaultPrevented, false, 'the second tap on the same handle follows its link'); assert.equal(S.ghTap, null);
    S.ghTap = '#/graph/@s1'; press(doc.body); assert.equal(S.ghTap, null, 'a tap elsewhere puts the summary away');
    globalThis.matchMedia = () => ({ matches: false });
    const mouse = press(handle(1)); assert.equal(mouse.defaultPrevented, false, 'with a pointer the link opens at once'); assert.equal(S.ghTap, null);
  } finally { globalThis.matchMedia = mm; S.ghTap = null; }
});

test('at 390 px the card, its handles and the summary fit the window', () => {
  const phone = css.match(/@media \(max-width:760px\) \{ \.graph\.home \.gtitle\.ws \{([^}]*)\}/)[1];
  assert.match(phone, /width:min\(296px, calc\(100vw - 96px\)\)/, 'the card never fills the row, so its right handles stay on the screen');
  const card = 390 - 96;
  assert.ok(12 + 28 + card + 32 <= 390, 'left gap + the card\'s shift + the card + the right handles fit in 390 px');
  assert.ok(12 + 28 - 32 >= 0, 'the left handles start inside the window');
  assert.match(rule('.ghtip'), /left:-1px; right:-1px/, 'the summary is as wide as the card, never past the window');
  assert.match(rule('.ghtip'), /pointer-events:none/, 'and never catches a tap meant for what is under it');
  assert.match(rule('.wslist'), /max-height:min\(calc\(100vh - 180px\), 680px\); overflow-y:auto/, 'a long list scrolls inside the window');
});
