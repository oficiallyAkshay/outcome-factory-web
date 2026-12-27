// Previous and next question in every question view, and the answer footer on the bottom edge of its pane.
// The page is drawn on the test DOM over a fake engine, and clicked and keyed through the real controllers.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { sizeGraph } from './helpers/boot.mjs';
import { makeEnv, keepOutcomesPage, engineRoutes, T, Qe } from './fe-env.mjs';
import { S, onDraw, invalidate } from '../web/core/store.js';
import { draw, graphSideHtml } from '../web/draw.js';
import { dispatcher } from '../web/core/dispatch.js';
import { applyRoute } from '../web/ctl/nav.js';
import { load } from '../web/ctl/load.js';
import { handleKey } from '../web/ctl/keys.js';
import { askInPane } from '../web/ctl/graph.js';
import '../web/ctl/answer.js';
import { viewModel } from '../web/core/vm.js';
import { askNodeHtml, needsHtml } from '../web/views/question.js';

keepOutcomesPage(); // these cover the Outcomes page itself, which only the tour still shows

const INDEX = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/g, '').replace(/<link[^>]*>/g, '');
const dom = makeDom(INDEX);
dom.install();
dispatcher.install(dom.document);
sizeGraph(dom);

const tickets = [T('P', null, 'running', { job: 'outcome' }), T('P-1', 'P', 'waiting'), T('P-2', 'P', 'waiting'), T('Q', null, 'running', { job: 'outcome' }), T('Q-1', 'Q', 'waiting')];
const ASKS = { 'P-1': 1, 'P-2': 2, 'Q-1': 3 };
const details = Object.fromEntries(Object.entries(ASKS).map(([id, at]) => [id, { id, entries: [{ ...Qe(1), at }] }]));
const questions = Object.entries(ASKS).map(([ticket, at]) => ({ ticket, round: 1, at, text: 'Which?', choices: [{ label: 'Yes' }, { label: 'No' }] }));
const realST = globalThis.setTimeout;
afterEach(() => new Promise(r => realST(r, 30)));
async function page(hash) {
  const env = makeEnv(engineRoutes({ tickets, details, questions }));
  onDraw(draw);
  env.loc.hash = hash; applyRoute(); await load();
  paint(env);
  return env;
}
const paint = env => { invalidate(); env.frame(); };
const $$ = sel => dom.document.querySelector(sel);
const click = (env, el) => { el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); paint(env); };
const press = (env, k) => { handleKey({ key: k, target: { id: '', closest: () => null, matches: () => false }, preventDefault() {} }); paint(env); };
const shown = scope => $$(`${scope} form[data-id]`)?.dataset.id;
const btn = (scope, by) => $$(`${scope} .qans [data-act^="gstep:${by}:"]`);
const count = scope => $$(`${scope} .qans .npos`)?.textContent;
const wrote = env => env.calls.filter(c => c.method !== 'GET');

const ask = id => ({ t: { id, title: id }, q: { round: 1, body: { text: 'Which?', choices: [{ label: 'Yes' }, { label: 'No' }] } } });

test('previous and next are in the footer of every question view when more than one question is open, and not for one', () => {
  const list = [ask('A-1'), ask('A-2'), ask('A-3')], detail = Object.fromEntries(list.map(a => [a.t.id, { entries: [] }]));
  const views = { box: askNodeHtml(list[0], { pos: { n: 1, of: 3 } }), pane: needsHtml(list, { rail: false, sel: 'A-1', detail }), page: needsHtml(list, { sel: 'A-1', detail }) };
  for (const [name, h] of Object.entries(views)) {
    const bar = h.slice(h.indexOf('<div class="qans">'));
    assert.match(bar, /data-act="gstep:-1:A-1" aria-label="Previous question"[^>]* disabled/, `${name}: nothing before the first`);
    assert.match(bar, /<span class="npos">1 of 3<\/span>/, name);
    assert.match(bar, /data-act="gstep:1:A-1" aria-label="Next question" title="Next question \(j\)">/, name);
    assert.match(bar, /<button type="button" class="qsec qstep"/, `${name}: a plain button never sends the form`);
  }
  for (const h of [askNodeHtml(list[0], { pos: { n: 1, of: 1 } }), needsHtml([list[0]], { sel: 'A-1', detail })]) assert.doesNotMatch(h, /gstep/);
});

test('the graph pane walks every open question by button and by j and k, across outcomes, and writes nothing', async () => {
  const env = await page('#/graph');
  askInPane('P', 'P-1'); paint(env);
  assert.equal(shown('.gside'), 'P-1'); assert.equal(count('.gside'), '1 of 3');
  click(env, btn('.gside', 1));
  assert.equal(shown('.gside'), 'P-2');
  press(env, 'j');
  assert.equal(shown('.gside'), 'Q-1', 'the next question is of another outcome: the pane follows it');
  assert.equal(S.r.ticket, 'Q'); assert.equal(count('.gside'), '3 of 3');
  press(env, 'k');
  assert.equal(shown('.gside'), 'P-2');
  assert.equal(wrote(env).length, 0, 'browsing never answers, skips or dismisses');
  assert.deepEqual([S.answered.length, Object.keys(S.gclosed).length], [0, 0]);
});

test('a pick and a note not sent stay on their question while you browse', async () => {
  const env = await page('#/needs/P-1');
  click(env, $$('.dec form .op[data-act="pick:B"]'));
  const field = $$('.dec form textarea');
  field.value = 'my words'; field.dispatchEvent(new dom.window.Event('input', { bubbles: true })); paint(env);
  click(env, btn('.dec', 1));
  assert.equal(shown('.dec'), 'P-2');
  assert.equal($$('.dec form textarea').value, '', 'the note does not follow to the next question');
  press(env, 'k');
  assert.equal(shown('.dec'), 'P-1');
  assert.equal($$('.dec form textarea').value, 'my words');
  assert.match($$('.dec form .op.pick').getAttribute('data-act'), /pick:B/);
  assert.equal(wrote(env).length, 0);
});

test('the Outcomes tab walks on into the next outcome', async () => {
  const env = await page('#/outcomes/P/needs/P-2');
  press(env, 'j');
  assert.equal(env.loc.hash, '#/outcomes/Q/needs/Q-1');
});

test('j and k browse the question box too; a field being typed in keeps its letters', async () => {
  const env = await page('#/graph/~/P');
  assert.equal(viewModel().overlay.id, 'P-1');
  assert.deepEqual(viewModel().overlay.pos, { n: 1, of: 3 });
  press(env, 'j');
  assert.equal(viewModel().overlay.id, 'P-2');
  handleKey({ key: 'j', target: { id: 'g-ans', closest: s => (/textarea/.test(s) ? {} : null), matches: () => false }, preventDefault() {} });
  assert.equal(viewModel().overlay.id, 'P-2', 'typing is not browsing');
  press(env, 'j');
  assert.equal(viewModel().overlay?.id, 'Q-1', 'the box moves to the card that asks');
  press(env, 'k');
  assert.equal(viewModel().overlay?.id, 'P-2');
  assert.equal(wrote(env).length, 0);
});

// A card's question badge opens the box beside that card: its count and arrows cover that card's questions only (P has 2 of the 3).
const badgeClick = env => {
  const host = dom.document.createElement('div');
  host.innerHTML = `<div class="oc" data-oc="P"><a class="oc-badge you" data-oc-go data-kid-id="P" href="#/outcomes/P">2 questions</a></div>`;
  dom.document.body.appendChild(host);
  try { click(env, host.querySelector('.oc-badge')); } finally { host.remove(); }
};
test('a card\'s question badge counts and steps through that card\'s questions only', async () => {
  const env = await page('#/graph');
  badgeClick(env);
  assert.equal(viewModel().overlay.id, 'P-1');
  assert.deepEqual(viewModel().overlay.pos, { n: 1, of: 2 }, '1 of 2, not 1 of 3');
  click(env, btn('.qnode', 1));
  assert.equal(viewModel().overlay.id, 'P-2');
  assert.deepEqual(viewModel().overlay.pos, { n: 2, of: 2 });
  assert.equal(btn('.qnode', 1).hasAttribute('disabled'), true, 'Next stops at the card\'s last question');
  press(env, 'j');
  assert.equal(viewModel().overlay.id, 'P-2', 'j stops there too: Q-1 is another card\'s');
  press(env, 'k');
  assert.equal(viewModel().overlay.id, 'P-1');
  assert.equal(wrote(env).length, 0);
});
test('opened from Needs you, the count still covers every open question', async () => {
  const env = await page('#/needs/P-1');
  assert.equal(count('.dec'), '1 of 3');
  click(env, btn('.dec', 1)); click(env, btn('.dec', 1));
  assert.equal(shown('.dec'), 'Q-1'); assert.equal(count('.dec'), '3 of 3');
});

// ---- The footer sits on the bottom edge of its pane --------------------------------------------------------------------
// The test DOM has no layout, so this walks the style chain that makes the layout: every box from the pane to the footer fills the
// height and none scrolls by itself. The footer came back up each time one link of that chain was missing (sticky alone only holds a
// footer that would scroll out of view). It was measured in Chromium and WebKit when written.

// The declarations that win for an element, from the page's own sheets (media queries and animations left out).
function sheets() {
  const files = [...readFileSync(new URL('../web/index.html', import.meta.url), 'utf8').matchAll(/href="([\w-]+\.css)"/g)].map(m => m[1]);
  const css = files.map(f => readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8')).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = []; let depth = 0, start = 0, head = '', skip = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '{') { head = css.slice(start, i).trim(); depth++; start = i + 1; if (head.startsWith('@') && !skip) skip = depth; }
    else if (css[i] === '}') {
      if (!skip && head) rules.push([head, css.slice(start, i)]);
      if (depth === skip) skip = 0;
      depth--; start = i + 1; head = '';
    }
  }
  return rules;
}
const weight = sel => [(sel.match(/#[\w-]+/g) ?? []).length, (sel.match(/\.[\w-]+|\[[^\]]*\]|:(?!:|not\b|is\b)[\w-]+/g) ?? []).length, (sel.match(/(^|[\s>+~(])[a-z][\w-]*/g) ?? []).length].reduce((a, n) => a * 100 + n, 0);
const sides = v => { const p = v.trim().split(/\s+(?![^()]*\))/); return { top: p[0], bottom: p[2] ?? p[0] }; };
function styleOf(rules, el) {
  const won = {};
  rules.forEach(([head, body], order) => {
    const hit = head.split(/,(?![^()]*\))/).map(s => s.trim()).filter(s => { try { return el.matches(s); } catch { return false; } });
    if (!hit.length) return;
    const w = Math.max(...hit.map(weight));
    for (const d of body.split(';')) {
      const at = d.indexOf(':'); if (at < 0) continue;
      const prop = d.slice(0, at).trim(), value = d.slice(at + 1).trim();
      const set = prop === 'margin' || prop === 'padding' ? Object.entries(sides(value)).map(([k, v]) => [`${prop}-${k}`, v]) : [[prop, value]];
      for (const [k, v] of set) if (!won[k] || w > won[k].w || (w === won[k].w && order >= won[k].order)) won[k] = { v, w, order };
    }
  });
  return Object.fromEntries(Object.entries(won).map(([k, x]) => [k, x.v]));
}
const scrolls = s => /auto|scroll|hidden/.test(s.overflow ?? s['overflow-y'] ?? '');
// scroller: the box whose bottom edge the footer must sit on.
function chain(rules, scroller) {
  const foot = $$(`${scroller} .qans`); assert.ok(foot, `${scroller}: a footer`);
  const path = []; for (let el = foot.parentElement; el && !el.matches(scroller); el = el.parentElement) path.push({ el, s: styleOf(rules, el) });
  return { foot: styleOf(rules, foot), form: path[0], body: path[1], above: path.slice(2) };
}
function footerHolds(rules, scroller) {
  const c = chain(rules, scroller);
  assert.equal(c.foot['margin-top'], 'auto', 'the footer takes the free space above it');
  assert.equal(c.foot.position, 'sticky'); assert.equal(c.foot.bottom, '0');
  assert.equal(c.form.s.display, 'contents', 'the form is no box of its own, so a long question cannot hold the footer down');
  assert.equal(c.body.s.display, 'flex'); assert.equal(c.body.s['flex-direction'], 'column'); assert.equal(c.body.s.flex, '1 0 auto');
  assert.equal(c.body.s['padding-bottom'], '0', 'nothing under the footer');
  return c;
}

test('the answer footer sits on the bottom edge of the graph pane at every content height', async () => {
  const rules = sheets(), env = await page('#/graph');
  askInPane('P', 'P-1'); paint(env);
  assert.match(graphSideHtml(), /class="qans"/);
  const c = footerHolds(rules, '.gside');
  for (const { el, s } of [c.body, ...c.above]) assert.ok(!scrolls(s), `no box inside the pane scrolls by itself: ${el.className}`);
  const [pane, dec, onds] = c.above.map(x => x.s);
  assert.equal(pane.height, '100%');
  assert.equal(dec.display, 'block');
  assert.equal(onds.flex, '1 0 auto'); assert.equal(onds['grid-template-rows'], '1fr');
});

test('the answer footer sits on the bottom edge of the Needs page and the Outcomes tab', async () => {
  const rules = sheets();
  await page('#/needs/P-1');
  const needs = footerHolds(rules, '.dec > .pane');
  assert.equal(needs.body.el.parentElement.parentElement.className, 'dec norail');
  assert.equal(styleOf(rules, $$('.dec'))['grid-template-rows'], 'minmax(0,1fr)');
  await page('#/outcomes/P/needs/P-1');
  footerHolds(rules, '.dec > .pane');
  assert.equal(styleOf(rules, $$('.onds')).flex, '1 1 0', 'the question area fills the tab');
  assert.equal(styleOf(rules, $$('.onds .dec')).flex, '1 1 0');
});

test('the footer of the box beside a card is a plain last row under the part that scrolls: a sticky one floats up on the canvas in WebKit', async () => {
  const rules = sheets(), box = dom.document.createElement('div');
  box.className = 'qnode on'; box.innerHTML = askNodeHtml(ask('A-1'), {}); dom.document.body.appendChild(box);
  try {
    const form = box.querySelector('form'), foot = form.querySelector('.qans'), scroll = form.querySelector('.qscroll');
    assert.equal(form.children[form.children.length - 1], foot);
    assert.equal(foot.parentElement, form);
    assert.ok(scroll.querySelector('.dq') && scroll.querySelector('.qopts') && !scroll.querySelector('.qans'));
    assert.equal(styleOf(rules, foot).position, 'static');
    assert.equal(styleOf(rules, scroll)['overflow-y'], 'auto');
    assert.equal(styleOf(rules, scroll)['min-height'], '0');
  } finally { box.remove(); }
});
