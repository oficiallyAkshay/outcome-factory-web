// The stop sign (design C): a sign on a post above an outcome card, put on from the graph toolbar, taken off from the card
// or Home. It replaces the Paused badge; the just-filed badge keeps its look.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { S } from '../web/core/store.js';
import { load } from '../web/ctl/load.js';
import { pickNode, openNode, unlinkNodes, onCardLink } from '../web/ctl/graph.js';
import { outcomePause } from '../web/ctl/pause.js';
import { dispatcher } from '../web/core/dispatch.js';
import { viewModel } from '../web/core/vm.js';
import { derive } from '../web/core/model.js';
import { signZones, withPost, SIGN_ROOM } from '../web/model/signs.js';
import { graphCardHtml } from '../web/graph/render.js';
import { outcomes } from '../web/model/outcomes.js';
import { cardHtml } from '../web/card/view.js';
import { graphHtml } from '../web/views/graph-chrome.js';
import { homeData } from '../web/model/home.js';
import { homeHtml } from '../web/views/home.js';
import { demoData, liveData } from '../web/model/home-data.js';
import { cardModel } from './helpers/ctx.mjs';
import { makeEnv, engineRoutes, T, later } from './fe-env.mjs';

const realSetTimeout = globalThis.setTimeout;
const wait = ms => new Promise(r => realSetTimeout(r, ms));
afterEach(() => wait(20));

// A chain of outcomes: A -> S1 -> B -> S2 -> C, and S1 -> D. S1 and S2 carry a sign; A is done, so S1 holds work.
const chain = () => [
  T('A', null, 'done', { job: 'outcome', body: 'Done when\n- [x] a\n' }), T('a1', 'A', 'done'),
  T('S1', null, 'new', { job: 'outcome', body: 'Done when\n- s\n', signed: true, holdsWork: true, lane: 'games', title: 'Sign one' }), T('s1', 'S1', 'new', { blockers: ['a1'] }),
  T('B', null, 'new', { job: 'outcome', body: 'Done when\n- b\n' }), T('b1', 'B', 'new', { blockers: ['s1'] }),
  T('S2', null, 'new', { job: 'outcome', body: 'Done when\n- t\n', signed: true }), T('t1', 'S2', 'new', { blockers: ['b1'] }),
  T('C', null, 'new', { job: 'outcome', body: 'Done when\n- c\n' }), T('c1', 'C', 'new', { blockers: ['t1'] }),
  T('D', null, 'new', { job: 'outcome', body: 'Done when\n- d\n' }), T('d1', 'D', 'new', { blockers: ['s1'] }),
];

test('two signs on one chain each get their own held zone, and the zones never draw over each other', () => {
  // Columns left to right: A, S1, B and D, S2, C. Each card 300 x 80.
  const at = { A: [0, 0], S1: [400, 0], B: [800, 0], D: [800, 120], S2: [1200, 0], C: [1600, 0] };
  const pos = new Map(Object.entries(at).map(([k, [x, y]]) => [k, { x, y }])), size = new Map(Object.keys(at).map(k => [k, { w: 300, h: 80 }]));
  const nodes = Object.keys(at).map(id => ({ id, signed: id === 'S1' || id === 'S2', holdsWork: id === 'S1' }));
  const links = [['A', 'S1'], ['S1', 'B'], ['S1', 'D'], ['B', 'S2'], ['S2', 'C']].map(([source, target]) => ({ source, target }));
  const zs = signZones(nodes, links, pos, size);
  assert.deepEqual(zs.map(z => [z.id, z.holds, z.cards]), [['S1', true, ['S1', 'B', 'D']], ['S2', false, ['S2', 'C']]]);
  const cross = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const rs = zs.map(z => z.rects);
  for (const a of rs[0]) for (const b of rs[1]) assert.ok(!cross(a, b), `${JSON.stringify(a)} crosses ${JSON.stringify(b)}`);
  // A layout where the two boxes would cross: each zone falls back to one box per card, and still none cross.
  pos.set('C', { x: 800, y: 240 });
  const zs2 = signZones(nodes, links, pos, size);
  assert.equal(zs2[1].rects.length, 2, 'one box per card');
  for (const a of zs2[0].rects) for (const b of zs2[1].rects) assert.ok(!cross(a, b));
  assert.ok(zs2.every(z => z.tight), 'a tight zone names itself beside its post');
  assert.deepEqual(signZones(nodes.map(n => ({ ...n, signed: false })), links, pos, size), [], 'no sign, no zone');
});

test('a signed card shows the sign on its post, which takes the sign off; a Backlog outcome that never started shows it with no other label', () => {
  const outs = outcomes([T('P', null, 'new', { job: 'outcome', body: 'Done when\n- a\n', signed: true })], { now: 5 }), by = Object.fromEntries(outs.map(o => [o.id, o]));
  const h = cardHtml(cardModel(by.P, by));
  assert.match(h, /<div class="oc signed"/);
  assert.match(h, /<button type="button" class="oc-sign" data-act="opause:P:off" data-tip="Remove sign"/);
  assert.doesNotMatch(h, /oc-badge|Paused|Not started/, 'no other label');
  const plain = outcomes([T('Q', null, 'new', { job: 'outcome', body: 'Done when\n- a\n', paused: true })], { now: 5 }), bq = Object.fromEntries(plain.map(o => [o.id, o]));
  assert.doesNotMatch(cardHtml(cardModel(bq.Q, bq)), /oc-sign|Paused|class="oc paused/, 'the paused flag is read nowhere');
});

test('the just-filed badge keeps its look: the same classes and the same rule', () => {
  const css = readFileSync(new URL('../web/card.css', import.meta.url), 'utf8');
  assert.match(css, /\.oc-badge\.paused \{ background:color-mix\(in srgb, var\(--surf\) 90%, var\(--white\)\); border-color:var\(--line\); color:var\(--text\) \}/);
  assert.doesNotMatch(css, /\.oc\.paused/, 'no card state reads paused');
  assert.doesNotMatch(readFileSync(new URL('../web/card/view.js', import.meta.url), 'utf8'), /m\.paused/);
  assert.doesNotMatch(readFileSync(new URL('../web/model/card.js', import.meta.url), 'utf8'), /head\.paused/);
});

test('the Stop sign tool sits in the toolbar of the outcome graph only, and shows when it is on', () => {
  const data = { nodes: [{ id: 'o:A', kind: 'outcome', key: 'A', title: 'A' }], links: [] };
  assert.match(graphHtml(data, {}), /<button type="button" class="tbtn gsign" data-act="gsign" aria-pressed="false">.*Stop sign<\/button>/);
  const on = graphHtml(data, { sign: true });
  assert.match(on, /class="tbtn gsign on"[^>]*aria-pressed="true"/);
  assert.doesNotMatch(on, /gmsg/, 'no hint in the corner: the card under the pointer says what a click does');
  assert.doesNotMatch(graphHtml({ nodes: [{ id: 't', kind: 'ticket', key: 't' }], links: [] }, { focus: { id: 'A', title: 'A' } }), /gsign/, 'a ticket graph has no sign tool');
});

async function graphPage(extra = {}) {
  await wait(25);
  const env = makeEnv(engineRoutes({ tickets: [T('P', null, 'ready', { job: 'outcome' }), T('P-1', 'P', 'ready'), T('Q', null, 'ready', { job: 'outcome' })], extra: { 'PUT tickets/P/sign': {}, 'PUT tickets/P-1/blockers': {}, ...extra } }));
  env.loc.hash = '#/graph';
  await load();
  S.r = { ...S.r, view: 'graph' };
  return env;
}

test('in the sign mode a click on an outcome card puts the sign there and ends the mode; a ticket card, a line or the canvas does nothing', async () => {
  const env = await graphPage();
  S.gsign = true;
  await pickNode({ id: 't', kind: 'ticket', key: 'P-1' });
  await pickNode(null);
  await unlinkNodes({ from: { kind: 'outcome', key: 'Q' }, to: { kind: 'outcome', key: 'P' } });
  assert.equal(env.sent('PUT', /./).length, 0, 'nothing is sent');
  assert.equal(S.gsign, true, 'the mode stays on');
  await pickNode({ id: 'o:P', kind: 'outcome', key: 'P', card: { signed: false } });
  assert.deepEqual(env.sent('PUT', /sign/).map(c => [c.path, c.body]), [['tickets/P/sign', { signed: true }]]);
  assert.equal(S.gsign, false, 'the mode ends');
});

const homeOf = (outs, laneCfg, asking = new Set()) => homeHtml(liveData({ tickets: S.tickets ?? [{ id: 'T', lane: 'games', job: 'build', intent: 'open', stage: 'ready', blockers: [], rank: 0 }], asking, laneCfg, cells: { local: [], limits: {} }, meters: null, ends: null, tally: homeData(outs, { laneCfg }).streams, now: 10 }), { now: 10 });

test('the Home row of a workstream shows each sign that holds work, with a button that removes it', () => {
  const outs = outcomes(chain(), { now: 5 });
  const h = homeOf(outs, { lanes: [{ id: 'games', mode: 'live', slots: 2, used: 0 }, { id: 'rest', mode: 'live', slots: 2, used: 0, catchAll: true }] });
  assert.match(h, /<div class="hx-row [^"]* signs" data-ws="games"[^>]*>[\s\S]*?<button type="button" class="hx-sign" data-act="opause:S1:off" aria-label="Remove the sign on S1" title="Sign holds work: S1 · [^"]*\. Remove sign">/);
  assert.equal((h.match(/class="hx-sign"/g) ?? []).length, 1, 'one per sign that holds work');
});

test('a Home row with many signs keeps its name: the signs sit beside it as small buttons, one for each', () => {
  const signs = [{ id: 'S1', title: 'One' }, { id: 'S2', title: 'Two' }];
  const D = { ...demoData(0), streams: demoData(0).streams.map(s => (s.id === 'iphone-app' ? { ...s, signs } : s)) };
  const nm = homeHtml(D, { now: 0 }).match(/<span class="hx-nm"><a class="hname" [^>]*>iPhone app<\/a>[\s\S]*?<\/span>(?=<span class="hx-cells">)/)[0];
  assert.equal((nm.match(/class="hx-sign"/g) ?? []).length, 2, 'one button for each sign, in the name line');
  const css = readFileSync(new URL('../web/home.css', import.meta.url), 'utf8');
  assert.match(css, /\.hx-nm \{[^}]*min-width:0/, 'the name line can shrink, so the signs never push the row wide');
});

test('a signed card keeps its place in its row: the post stands above it, inside its held zone', () => {
  assert.deepEqual(withPost({ x: 10, y: 100 }, { w: 300, h: 80 }), { p: { x: 10, y: 100 - SIGN_ROOM }, z: { w: 300, h: 80 + SIGN_ROOM } });
  const pos = new Map([['S', { x: 0, y: 200 }], ['B', { x: 400, y: 200 }]]), size = new Map([['S', { w: 300, h: 80 }], ['B', { w: 300, h: 80 }]]);
  const [z] = signZones([{ id: 'S', signed: true }, { id: 'B' }], [{ source: 'S', target: 'B' }], pos, size);
  assert.ok(z.rects[0].y < 200 - SIGN_ROOM, 'the zone goes around the post, with room for its name above it');
  const card = (signed) => graphCardHtml({ id: 'o:S', kind: 'outcome', key: 'S', stage: 'new', card: { id: 'S', title: 'S', signed } });
  assert.match(card(false), /<span class="oc-ghost" aria-hidden="true">.*Click a card to put a sign on it\. Esc ends\.<\/b><\/span>/, 'an unsigned card holds the sign it would get');
  assert.doesNotMatch(card(true), /oc-ghost/);
  assert.match(card(true), /class="gn outcome [^"]*ocn signed"/);
});

test('a held zone covers the signed card and the cards it holds, and no other card', () => {
  // The Open Source graph: R, a reached card the sign does not hold, sits above the signed card S; S holds H1 to H3 in the next
  // column, which runs from above R to below S. One box around S and H1 to H3 would cover R.
  const at = { R: [0, 0], S: [0, 260], H1: [600, -40], H2: [600, 120], H3: [600, 380], X: [600, 560] };
  const pos = new Map(Object.entries(at).map(([k, [x, y]]) => [k, { x, y }])), size = new Map(Object.keys(at).map(k => [k, { w: 400, h: 100 }]));
  const nodes = Object.keys(at).map(id => ({ id, signed: id === 'S' }));
  const links = [['R', 'X'], ['S', 'H1'], ['S', 'H2'], ['S', 'H3']].map(([source, target]) => ({ source, target }));
  const [z] = signZones(nodes, links, pos, size);
  assert.deepEqual(z.cards, ['S', 'H1', 'H2', 'H3']);
  const meets = (r, id) => { const p = pos.get(id), s = size.get(id); return r.x < p.x + s.w && p.x < r.x + r.w && r.y < p.y + s.h && p.y < r.y + r.h; };
  for (const r of z.rects) for (const id of ['R', 'X']) assert.ok(!meets(r, id), `the zone ${JSON.stringify(r)} covers ${id}`);
  for (const id of z.cards) assert.ok(z.rects.some(r => meets(r, id)), `the zone leaves out ${id}`);
  assert.ok(meets(z.rects[0], 'S') && z.rects[0].y < 260 - SIGN_ROOM, 'the first box, which carries the name, goes around the signed card and its post');
  assert.ok(!z.tight, 'a zone with room keeps its full padding');
  // With nothing else in its way, the zone stays one box, as in the mock.
  pos.delete('R'); pos.delete('X');
  assert.equal(signZones(nodes.filter(n => pos.has(n.id)), links, pos, size)[0].rects.length, 1);
});

// ---- The sign shows at once (a busy engine took 5 to 12 s to answer the write and the full read after it) ----------------------
// The engine holds the sign write until the test lets it go, so each check below runs while the write is still on its way.
async function heldSign(tickets, lanes = []) {
  await wait(25);
  const gate = later();
  const env = makeEnv(engineRoutes({ tickets, extra: { 'GET lanes': lanes, 'PUT tickets/P/sign': () => gate.p } }));
  await load();
  return { env, gate };
}
const signedNow = id => !!S.outs.find(o => o.id === id)?.head?.signed;
const pressAct = act => dispatcher.dispatch('click', { target: { closest: sel => (sel === '[data-act]' ? { dataset: { act }, tagName: 'BUTTON' } : null) }, preventDefault() {}, stopPropagation() {} });
const homeNow = () => homeOf(S.outs, viewModel().laneCfg, S.asking);
const actOf = (html, label) => html.match(new RegExp(`data-act="(opause:[^"]+)"[^>]*>(?:<[^>]+>)*${label}`))?.[1] ?? html.match(/data-act="(opause:[^"]+:off)"/)?.[1];

test('in the sign mode a click on an outcome card shows the sign and ends the mode at once, and the second click of a double-click does not open the card', async () => {
  const { env, gate } = await heldSign([T('P', null, 'ready', { job: 'outcome' }), T('P-1', 'P', 'ready')]);
  env.loc.hash = '#/graph'; S.r = { ...S.r, view: 'graph', ticket: null };
  const node = viewModel().graph.nodes.find(n => n.key === 'P');
  S.gsign = true;
  const done = pickNode(node);
  assert.equal(S.gsign, false, 'the mode ends');
  assert.equal(signedNow('P'), true, 'the sign shows before the engine answers');
  pickNode(node); openNode(node); // the rest of a double-click
  const cell = { dataset: { tk: 'P-1' }, getAttribute: () => '#/ticket/P-1', closest: () => null };
  const e = { target: { closest: sel => (sel === '[data-oc-go]' ? cell : null) }, preventDefault() { this.prevented = true; }, stopPropagation() {} };
  onCardLink(e); // or a second click that lands on a cell of the card
  assert.equal(S.r.ticket, null, 'the card does not open');
  assert.deepEqual(env.hist.replaced.concat(env.hist.pushed), [], 'the address does not change');
  assert.equal(env.sent('PUT', /sign/).length, 1, 'one write');
  gate.resolve({ id: 'P', signed: true, holdsWork: true });
  await done;
});

test('a click on the sign of a card takes the sign off at once, on the first click', async () => {
  const { env, gate } = await heldSign([T('P', null, 'ready', { job: 'outcome', signed: true }), T('P-1', 'P', 'ready')]);
  const by = Object.fromEntries(S.outs.map(o => [o.id, o]));
  const act = cardHtml(cardModel(by.P, by)).match(/class="oc-sign[^"]*" data-act="([^"]+)"/)[1];
  pressAct(act);
  assert.equal(signedNow('P'), false, 'the sign is off before the engine answers');
  pressAct(act);
  assert.deepEqual(env.sent('PUT', /sign/).map(c => c.body), [{ signed: false }], 'one write');
  gate.resolve({ id: 'P', signed: false });
  await wait(10);
});

for (const [where, extra] of [['the Home row', {}], ['the Needs you item (a Home row that waits for you)', { asks: true }]]) {
  test(`Remove sign on ${where} takes the sign off at once, on the first click`, async () => {
    const kid = T('P-1', 'P', extra.asks ? 'waiting' : 'ready', { lane: 'games' });
    const { env, gate } = await heldSign([T('P', null, 'ready', { job: 'outcome', signed: true, holdsWork: true, lane: 'games' }), kid], { lanes: [{ id: 'games', mode: 'live', slots: 1 }] });
    if (extra.asks) { S.asking = new Set(['P-1']); derive(); }
    const before = homeNow();
    assert.match(before, extra.asks ? /<div class="hx-row needs [^"]*signs"[^>]*>/ : /<div class="hx-row [^"]*signs"[^>]*>/);
    pressAct(actOf(before, 'Remove sign'));
    assert.equal(signedNow('P'), false, 'the sign is off before the engine answers');
    assert.doesNotMatch(homeNow(), /class="hx-sign"/, 'the row no longer offers it');
    assert.deepEqual(env.sent('PUT', /sign/).map(c => [c.path, c.body]), [['tickets/P/sign', { signed: false }]]);
    gate.resolve({ id: 'P', signed: false });
    await wait(10);
  });
}

test('a write the engine refuses puts the sign back as it was and says why', async () => {
  await wait(25);
  makeEnv(engineRoutes({ tickets: [T('P', null, 'ready', { job: 'outcome', signed: true }), T('P-1', 'P', 'ready')], extra: { 'PUT tickets/P/sign': { status: 502, json: { error: 'the tracker did not take it' } } } }));
  await load();
  await outcomePause('P', 'off');
  assert.equal(signedNow('P'), true);
  assert.equal(S.hmsg, 'Could not take the sign off P: the tracker did not take it');
});

test('a full read that lands while the sign write is on its way does not put back the old sign', async () => {
  const { env, gate } = await heldSign([T('P', null, 'ready', { job: 'outcome', signed: true }), T('P-1', 'P', 'ready')]);
  const done = outcomePause('P', 'off');
  await load(); // the live stream asks for a read; the engine has not taken the write yet, so it still says signed
  assert.equal(signedNow('P'), false, 'the sign stays off on the page');
  env.routes['GET tickets?limit=500&offset=0'] = [T('P', null, 'ready', { job: 'outcome', signed: false }), T('P-1', 'P', 'ready')];
  gate.resolve({ id: 'P', signed: false });
  await done;
  assert.equal(signedNow('P'), false);
});

// The held zone's room is kept clear: a card outside the zone that sits on its edge moves off it, cards inside it do not.
test('a card outside a held zone keeps off the zone, with a gap', async () => {
  const { separate, CARD_GAP } = await import('../web/graph/layout.js');
  const { ZONE } = await import('../web/model/signs.js');
  const size = new Map([['out', { w: 420, h: 70 }], ['in1', { w: 420, h: 90 }], ['in2', { w: 420, h: 90 }]]);
  // 'out' ends at y 70; the zone's card starts at y 100, so its zone (32 above it) would run into 'out'.
  const pos = new Map([['out', { x: 1200, y: 0 }], ['in1', { x: 1100, y: 100 }], ['in2', { x: 1700, y: 100 }]]);
  const room = { key: 'in1', l: ZONE.pad + ZONE.gap, t: ZONE.top, r: ZONE.pad + ZONE.gap, b: ZONE.bottom };
  const out = separate(pos, size, new Map([['in1', room], ['in2', room]]));
  assert.ok(out.get('in1').y - ZONE.top >= 70 + CARD_GAP, 'the zone top clears the card above it');
  assert.deepEqual(out.get('in2'), { x: 1700, y: 100 }, 'a card in the same zone is not pushed by its zone mate');
  assert.deepEqual(separate(pos, size).get('in1'), { x: 1100, y: 100 }, 'without zones nothing moves');
});

// The zone's name sits at the corner of the signed card's own room, which separate keeps clear of every card outside the zone.
// The zone's box can reach higher than that room (a held card further on sits higher), and a card outside the zone may sit in
// that box's top-left corner: the name never goes there (the Open Source graph covered it).
test('the held zone\'s name is never under a card outside the zone, wherever the zone\'s box reaches', async () => {
  const { separate } = await import('../web/graph/layout.js');
  const { ZONE } = await import('../web/model/signs.js');
  const size = new Map([['out', { w: 420, h: 109 }], ['S', { w: 420, h: 283 }], ['far', { w: 420, h: 405 }]]);
  const pos0 = new Map([['out', { x: 596, y: 135 }], ['S', { x: 596, y: 356 }], ['far', { x: 3576, y: 190 }]]);
  const nodes = [{ id: 'out' }, { id: 'S', signed: true }, { id: 'far' }], links = [{ source: 'S', target: 'far' }];
  const room = { key: 'S', l: ZONE.pad + ZONE.gap, t: ZONE.top, r: ZONE.pad + ZONE.gap, b: ZONE.bottom };
  const sepPos = new Map([...pos0].map(([id, p]) => [id, id === 'S' ? withPost(p, size.get(id)).p : p]));
  const sepSize = new Map([...size].map(([id, z]) => [id, id === 'S' ? withPost(pos0.get(id), z).z : z]));
  const moved = separate(sepPos, sepSize, new Map([['S', room], ['far', room]]));
  const pos = new Map([...moved].map(([id, p]) => [id, id === 'S' ? { x: p.x, y: p.y + SIGN_ROOM } : p]));
  const [z] = signZones(nodes, links, pos, size);
  const r = z.rects[0], at = z.corner ?? { x: r.x, y: r.y };
  const label = { x: at.x + 12, y: at.y + 8, w: 123, h: 18 }; // graph.css .gsignz b: 12px in, 8px down, one line of --t4
  const o = pos.get('out'), so = size.get('out');
  const under = label.x < o.x + so.w && o.x < label.x + label.w && label.y < o.y + so.h && o.y < label.y + label.h;
  assert.equal(under, false, `the name at ${label.x},${label.y} is under the card outside the zone`);
  assert.ok(label.x >= r.x && label.y >= r.y && label.x + label.w <= r.x + r.w, 'the name stays inside the zone');
  const [lone] = signZones([{ id: 'S', signed: true }], [], pos, size);
  assert.deepEqual(lone.corner, { x: lone.rects[0].x, y: lone.rects[0].y }, 'a zone that starts at its sign has the name at its top-left, as in design C');
});
