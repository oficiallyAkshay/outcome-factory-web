// The settled layout rules, held by tests of geometry and counts, so a later edit cannot undo them: the action bar
// of the question sits at the bottom of its pane and its box; no two cards overlap, on any layout or after a drag; a card has one
// border; and in every card state each fact shows once. Each ruling has a checker and a planted fault the checker must refuse
// (the "must fail" case), so a checker that cannot fail is caught. No browser: the page's own HTML, CSS and layout code are read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { T } from './fe-env.mjs';
import { cardModel } from './helpers/ctx.mjs';
import { outcomes } from '../web/model/outcomes.js';
import { cardHtml } from '../web/card/view.js';
import { needsHtml, askNodeHtml } from '../web/views/question.js';
import { layout, flow, nest, NEST_W, freeSpot, separate, placeSaved, CARD_GAP } from '../web/graph/layout.js';

const css = f => readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = text => [...text.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map(([, sel, body]) => [sel.trim(), body]);
const doc = html => makeDom(`<div id="root">${html}</div>`).document.getElementById('root');

// ---- 1. The action bar sits at the bottom, in the pane and in the modal box --------------------------------------

// The bar is the last thing inside the answer form, so nothing is drawn under it.
const barLast = html => {
  const form = doc(html).querySelector('form.qbody'), last = form?.children.at(-1);
  return !!last && [...last.classList].includes('qans');
};
// The style puts the bar at the foot: pinned with bottom:0 and never top:0, and in the pane the free room goes above it (margin-top:auto).
const barStyle = text => {
  const all = rules(text), faults = [];
  const base = all.find(([s]) => s === '.qans')?.[1] ?? '';
  if (!/position:\s*sticky/.test(base) || !/bottom:\s*0/.test(base) || /(^|[;\s])top:/.test(base)) faults.push('.qans is not pinned to the bottom');
  const pane = all.find(([s]) => s.split(',').map(x => x.trim()).includes('.gside .qans'))?.[1] ?? '';
  if (!/margin:\s*auto\b/.test(pane)) faults.push('the pane gives the bar no auto top margin');
  const box = all.find(([s]) => s === '.qnode .qans')?.[1] ?? '';
  if (!/position:\s*static/.test(box) || !/flex:\s*none/.test(box)) faults.push('the box bar is not a fixed row under the scroller');
  return faults;
};
const ask = { t: { id: 'Q-1', title: 'Pick one' }, q: { round: 1, body: { text: 'Which way?', options: [{ label: 'Yes' }, { label: 'No' }] } }, at: 1 };
const paneHtml = () => needsHtml([ask], { sel: 'Q-1', detail: { 'Q-1': { entries: [] } }, now: 2 });
const boxHtml = () => askNodeHtml(ask, { pick: [], api: '' });

test('in the question pane the action bar is the last part of the answer form', () => {
  assert.equal(barLast(paneHtml()), true);
});
test('in the question box on the graph the action bar is the last part of the answer form, under the scrolling body', () => {
  const html = boxHtml();
  assert.equal(barLast(html), true);
  const form = doc(html).querySelector('form.qbody');
  assert.deepEqual([...form.children].map(c => c.classList.contains('qscroll') ? 'scroll' : c.classList.contains('qans') ? 'bar' : '?'), ['scroll', 'bar']);
});
test('the style pins the action bar to the bottom of the pane and of the box', () => {
  assert.deepEqual(barStyle(css('graph.css')), []);
});
test('must fail: a bar moved above its body, or pinned to the top, or left without its margin, is refused', () => {
  const html = boxHtml(), at = html.indexOf('<div class="qans'), bar = html.slice(at, html.indexOf('</form>', at)), top = html.replace(bar, '').replace('<div class="qscroll">', `${bar}<div class="qscroll">`);
  assert.equal(barLast(top), false, 'the bar drawn first');
  const real = css('graph.css');
  assert.deepEqual(barStyle(real.replace('position:sticky; bottom:0;', 'position:sticky; top:0;')), ['.qans is not pinned to the bottom']);
  assert.deepEqual(barStyle(real.replace('margin:auto calc(-1 * var(--s6)) 0;', 'margin:0 calc(-1 * var(--s6)) 0;')), ['the pane gives the bar no auto top margin']);
  assert.deepEqual(barStyle(real.replace('.qnode .qans { position:static; flex:none }', '.qnode .qans { position:sticky }')), ['the box bar is not a fixed row under the scroller']);
});

// ---- 2. No two cards overlap -------------------------------------------------------------------------------------

const hits = (pos, size) => {
  const ids = [...pos.keys()], out = [];
  for (const [i, a] of ids.entries()) for (const b of ids.slice(i + 1)) {
    const p = pos.get(a), q = pos.get(b), s = size.get(a), t = size.get(b);
    if (p.x < q.x + t.w && q.x < p.x + s.w && p.y < q.y + t.h && q.y < p.y + s.h) out.push(`${a}/${b}`);
  }
  return out;
};
const sizeOf = (nodes, w, h) => new Map(nodes.map((n, i) => [n.id, { w, h: h + (i % 4) * 22 }]));
const outcomeNodes = n => Array.from({ length: n }, (_, i) => ({ id: `o${i}`, key: `o${i}`, kind: 'outcome', order: i, stage: 'ready' }));
const ticketNodes = n => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, key: `t${i}`, kind: 'ticket', stage: ['done', 'running', 'ready'][i % 3] }));
const wire = (ids, pairs) => pairs.map(([a, b]) => ({ source: ids[a], target: ids[b] }));
const LAYOUTS = (() => {
  const o = outcomeNodes(14), t = ticketNodes(12), frameNodes = ticketNodes(9).map((n, i) => ({ ...n, frame: `f${i % 3}` }));
  return {
    'outcomes in a grid': [{ nodes: o, links: [], columns: null }, sizeOf(o, 420, 90), 1400],
    'outcomes that wait on each other': [{ nodes: o, links: wire(o.map(n => n.id), [[0, 1], [0, 2], [1, 3], [2, 3], [4, 5]]) }, sizeOf(o, 420, 90), 1400],
    'tickets in columns': [{ nodes: t, columns: ['ready', 'running', 'done'], links: wire(t.map(n => n.id), [[0, 1], [1, 2], [1, 3], [4, 5], [6, 7], [6, 8]]) }, sizeOf(t, 212, 60), 1400],
    'tickets in frames': [{ nodes: frameNodes, links: wire(frameNodes.map(n => n.id), [[0, 3], [1, 4]]), frames: [0, 1, 2].map(i => ({ id: `f${i}` })) }, sizeOf(frameNodes, NEST_W, 60), 1400],
    'one work stream, 40 cards': (() => { const w = [{ id: '__start', kind: 'start' }, ...outcomeNodes(40)]; return [{ nodes: w, ws: 'S', links: w.slice(1).map(n => ({ source: '__start', target: n.id, kind: 'start' })) }, sizeOf(w, 420, 80), 1400]; })(),
  };
})();
test('no two cards overlap on any layout the graph draws', () => {
  for (const [name, [data, size, width]] of Object.entries(LAYOUTS)) {
    const { pos } = data.frames ? nest(data, size, width) : data.ws ? flow(data, size, 420) : layout(data, size, width);
    assert.ok(pos.size >= 9, `${name}: cards placed`);
    assert.deepEqual(hits(pos, size), [], name);
  }
});
test('no two cards overlap after a drag: a card dropped on another goes to a free spot, and a saved layout is separated', () => {
  const nodes = outcomeNodes(6), size = sizeOf(nodes, 420, 90), { pos } = layout({ nodes, links: [] }, size, 1400);
  const drop = pos.get('o4'), moved = new Map(pos).set('o0', { x: drop.x + 30, y: drop.y + 10 }); // o0 dropped on o4
  assert.ok(hits(moved, size).length > 0, 'the drop alone overlaps');
  const free = new Map(pos).set('o0', freeSpot('o0', moved.get('o0'), pos, size));
  assert.deepEqual(hits(free, size), [], 'freeSpot');
  assert.deepEqual(hits(separate(moved, size), size), [], 'separate');
  // A saved layout with two cards on one spot, and one on an automatic card: the first draws where saved, the next draw's overlap pass separates the rest.
  const spot = [drop.x + 30, drop.y + 10], saved = placeSaved(pos, size, { saved: { o0: spot, o1: spot } });
  assert.equal(saved.has('o0') && saved.has('o1'), false, 'two saved cards on one spot: the second is not kept there');
  assert.deepEqual(hits(separate(new Map([...pos, ...saved]), size), size), [], 'a saved layout, then the overlap pass');
  assert.ok(CARD_GAP > 0);
});
test('must fail: the overlap check reports two cards at one spot, and not two that only touch', () => {
  const size = new Map([['a', { w: 100, h: 50 }], ['b', { w: 100, h: 50 }]]);
  assert.deepEqual(hits(new Map([['a', { x: 0, y: 0 }], ['b', { x: 50, y: 20 }]]), size), ['a/b']);
  assert.deepEqual(hits(new Map([['a', { x: 0, y: 0 }], ['b', { x: 0, y: 50 }]]), size), [], 'touching is not overlapping');
});

// ---- 3. Each card has one border ---------------------------------------------------------------------------------

const FULL = /(?<![\w-])border:\s*(?!0\b|none)[^;}]*/;
// The elements of a card that the page's style gives a border on all four sides. Only plain class selectors count: a rule with a state or
// a pseudo-element names no extra border of the drawn card.
const bordered = (root, text) => {
  const sels = rules(text).filter(([, b]) => FULL.test(b)).flatMap(([s]) => s.split(',').map(x => x.trim())).filter(s => !/[:\[]|::/.test(s));
  const out = new Set();
  for (const el of [root, ...root.querySelectorAll('*')]) for (const s of sels) { try { if (el.matches(s)) out.add(el); } catch { /* a selector the harness cannot read */ } }
  return out;
};
// Stacked borders: a bordered part directly inside a bordered part. Returns the pairs.
const stacked = (root, text) => { const b = bordered(root, text); return [...b].filter(e => b.has(e.parentElement)).map(e => `${e.parentElement.className} > ${e.className}`); };

const kidStages = ['done', 'running', 'waiting', 'held', 'stopped', 'ready'];
const STATES = {
  'no tickets': [],
  'one ticket of each stage': kidStages.map((s, i) => [`P-${i}`, s]),
  'done tickets': [['P-0', 'done'], ['P-1', 'done']],
  'running': [['P-0', 'running']],
  'waiting': [['P-0', 'waiting']],
  'held': [['P-0', 'held']],
  'stopped': [['P-0', 'stopped']],
  'a question open': [['P-0', 'waiting']],
};
const stateCard = kids => {
  const ts = [T('P', null, 'ready', { body: 'Done when\n- a thing\n- b thing\n' }), ...kids.map(([id, s]) => ({ ...T(id, 'P', s), line: 1 }))];
  const by = Object.fromEntries(outcomes(ts).map(o => [o.id, o]));
  return cardHtml(cardModel(by.P, by));
};
test('every card state draws one border: the card box alone, with none stacked in it', () => {
  const text = css('card.css') + css('app.css');
  for (const [name, kids] of Object.entries(STATES)) {
    const root = doc(stateCard(kids)).querySelector('.oc');
    assert.ok(root, name);
    const b = bordered(root, text);
    assert.ok([...b].some(e => e.classList.contains('oc-card')), `${name}: the card box has its border`);
    assert.deepEqual(stacked(root, text), [], `${name}: no border stacked on another`);
    assert.equal([...b].filter(e => e === root || e.classList.contains('oc-hd')).length, 0, `${name}: the card's wrapper and head draw no border`);
  }
});
test('must fail: a style that gives the wrapper a border too is caught as stacked', () => {
  const root = doc(stateCard(STATES['no tickets'])).querySelector('.oc');
  const bad = `${css('card.css')}\n.oc { border:1px solid red }`;
  assert.deepEqual(stacked(root, bad), ['oc > oc-card']);
});

// ---- 4. In each card state each fact shows once ------------------------------------------------------------------

const once = (html, name) => {
  const root = doc(html), seen = new Map(), dup = [];
  const mark = (kind, key) => { const k = `${kind}:${key}`; seen.set(k, (seen.get(k) ?? 0) + 1); };
  for (const a of root.querySelectorAll('[data-tk]')) mark('ticket cell', a.getAttribute('data-tk'));
  for (const l of root.querySelectorAll('.oc-row .lb')) mark('line', l.textContent);
  for (const b of root.querySelectorAll('.oc-badge')) mark('badge', b.textContent);
  for (const k of root.querySelectorAll('.oc-id')) mark('id', k.textContent);
  for (const [k, n] of seen) if (n > 1) dup.push(`${name}: ${k} x${n}`);
  return { dup, seen };
};
test('in every card state each ticket cell, line, badge and id shows once', () => {
  for (const [name, kids] of Object.entries(STATES)) {
    const { dup, seen } = once(stateCard(kids), name);
    assert.deepEqual(dup, []);
    assert.equal([...seen.keys()].filter(k => k.startsWith('ticket cell')).length, kids.length, `${name}: one cell for each ticket`);
    assert.equal([...seen.keys()].filter(k => k.startsWith('line')).length, 2, `${name}: both lines drawn`);
  }
});
test('must fail: a card that draws a ticket cell or a line twice is caught', () => {
  const html = stateCard(STATES['one ticket of each stage']);
  assert.deepEqual(once(html, 'plain').dup, []);
  const twice = html.replace('</div></div></div>', m => m) + html;
  const found = once(twice, 'doubled').dup;
  assert.ok(found.some(f => f.includes('ticket cell:P-1 x2')) && found.some(f => f.includes('line:A thing x2')), found.join('; '));
});
