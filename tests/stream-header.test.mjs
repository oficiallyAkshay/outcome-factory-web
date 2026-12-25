// The work stream graph has one header: the stream name is the picker and its pause is Home's icon button; nothing else.
import test, { afterEach } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { graphHtml } from '../web/views/graph-chrome.js';
import { homeHtml } from '../web/views/home.js';
import { demoData } from '../web/model/home-data.js';
import { pauseIconBtn } from '../web/ui/pause.js';
import { S } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import '../web/ctl/pause.js';
import { load } from '../web/ctl/load.js';
import { makeEnv, engineRoutes, T } from './fe-env.mjs';

const realSetTimeout = globalThis.setTimeout;
const wait = ms => new Promise(r => realSetTimeout(r, ms));
afterEach(() => wait(20));

const o = { id: 'o1', key: 'P', kind: 'outcome', title: 'Outcome one', asks: 0, live: [] };
const data = { nodes: [o], links: [], columns: [], lanes: true, streams: [{ id: 'outcome-factory', n: 10 }, { id: 'web', n: 3 }] };
const header = h => h.match(/<div class="gfloat gtools gtitle[^"]*">[^]*?(?=<div class="gfloat gbeacon"|<\/div>\s*<div class="gfloat gcam gbar")/)[0]; // the title card alone
const left = h => h.match(/<div class="gleft">[^]*?(?=<div class="gfloat gcam gbar")/)[0]; // the top-left column: the title card, then the beacon
const bar = h => h.match(/<div class="gfloat gcam gbar"[^]*$/)[0];

test('the stream graph shows the stream name once, as the picker, and no count strip', () => {
  const h = graphHtml(data, { ws: 'outcome-factory', wsPause: { id: 'outcome-factory', off: false, label: 'workstream' } });
  assert.equal(h.match(/Outcome Factory/g).length, 1, 'the picker\'s face only: the open stream is not a row of its own list');
  assert.match(header(h), /<details class="wsdd" data-keep-open><summary class="wsn"[^>]*>Outcome Factory<\/summary>/, 'the title is the picker, with no count beside it');
  assert.doesNotMatch(h, /<b class="gt"/, 'no second title beside the picker');
  assert.doesNotMatch(h, /tickets done|\d+ outcomes?<|running<\/span>|class="gsum"/, 'no count strip');
  assert.doesNotMatch(bar(h), /wsdd|hstate|Pause/, 'the tools bar holds neither the picker nor the pause');
});

test('the header holds the switcher over the controls: no line under the name, no beacon', () => {
  const streams = [{ id: 'outcome-factory', n: 12, open: 12, running: 2, waits: 6, asks: 2 }, { id: 'web', n: 3, open: 3 }];
  const nodes = [{ ...o, asks: 1 }, { ...o, id: 'o2', key: 'Q', asks: 1 }];
  const face = h => header(h).replace(/<div class="wslist">[^]*?<\/div><\/details>/, '</details>'); // the header without the picker's closed list
  const h = graphHtml({ ...data, nodes, streams }, { ws: 'outcome-factory', wsPause: { id: 'outcome-factory', off: false, label: 'workstream' } });
  assert.doesNotMatch(face(h), /gflow|gbeacon|gneed|running|wait on another/, 'no metadata in the header');
  assert.match(face(h), /^<div class="gfloat gtools gtitle ws"><div class="wssw"><details class="wsdd" data-keep-open><summary class="wsn"[^]*<\/summary>\s*<\/details>[^]*<\/div>\s*<div class="wset"><button type="button" class="hstate"[^]*<\/button><span class="wscells"><\/span><\/div><\/div>\s*$/, 'the switcher, then the pause and the slots, nothing else');
  assert.doesNotMatch(face(graphHtml({ ...data, nodes, streams }, {})), /gflow|gbeacon|\b15\b/, 'All workstreams: no line and no total');
});

test('the need-you pill fits a narrow window: its words wrap, its text never clips', () => {
  const css = readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8');
  const rule = sel => [...css.matchAll(new RegExp(`(?:^|\\n|\\} )${sel.replace(/[.*()~]/g, '\\$&')} \\{([^}]*)\\}`, 'g'))].map(m => m[1]).join(';'); // every rule for that selector
  assert.doesNotMatch(rule('.gbeacon'), /white-space:nowrap/, 'the beacon lets the pill wrap');
  assert.doesNotMatch(rule('.gneed'), /(?:^|[ ;])height:/, 'the pill grows with its lines');
  assert.match(rule('.gneed'), /max-width:100%/, 'the pill is never wider than its float');
  assert.match(rule('.gtitle'), /height:auto/, 'the title card grows with its rows');
  assert.doesNotMatch(rule('.graph:has(~ .gside) .gbar'), /top:calc\(var\(--s3\) \+ var\(--gt-h\)/, 'with a pane open the bar is not pinned at a fixed height under the title');
  assert.match(css, /\.graph\.home:has\(~ \.gside\) :is\(\.gleft, \.gbar\) \{[^}]*position:relative/, 'with a pane open the title column (title and beacon) and the bar stack in the flow');
});

test('one workstream: the name is the plain title', () => {
  const one = graphHtml({ ...data, streams: [{ id: 'web', n: 3 }] }, { ws: 'web' });
  assert.match(header(one), /<b class="gt" title="Web">Web<\/b>/);
  assert.doesNotMatch(one, /wsdd/);
});

test('what needs you floats on its own top left, under the title card, clear of the cards and the meters', () => {
  const h = graphHtml({ ...data, nodes: [{ ...o, asks: 1 }] }, { ws: 'outcome-factory' });
  assert.doesNotMatch(header(h), /gbeacon|gneed/, 'never part of the title card');
  assert.match(left(h), /^<div class="gleft"><div class="gfloat gtools gtitle ws">[^]*<\/div><div class="gfloat gbeacon"><button type="button" class="gneed" data-act="gneed">[^]*1 outcome needs you/, 'its own float, under the title card in the top-left column');
  assert.doesNotMatch(bar(h), /gbeacon|gneed/, 'not in the tools bar or the meters strip');
  assert.doesNotMatch(graphHtml(data, { ws: 'outcome-factory' }), /gbeacon|gneed/, 'nothing needs you: no beacon');
  const css = readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8');
  assert.match(css, /\n\.gleft \{ position:absolute; left:var\(--s3\); top:var\(--s3\);[^}]*flex-direction:column/, 'the column sits top left, the beacon under the title');
  assert.doesNotMatch(css, /\.gbeacon \{[^}]*left:50%/, 'no longer at the top centre, over the cards');
});

test('Pause work stream is Home\'s pause icon button, on the title card', () => {
  const live = { id: 'outcome-factory', off: false, label: 'workstream' };
  const h = header(graphHtml(data, { ws: 'outcome-factory', wsPause: live }));
  const btn = pauseIconBtn({ act: 'ws:pause:outcome-factory', off: false, label: 'Pause workstream', title: 'Pause workstream' });
  assert.ok(h.includes(btn), 'the shared component, unchanged');
  assert.match(btn, /class="hstate"[^>]*aria-pressed="false"[^>]*title="Pause workstream"><svg[^>]*><rect/);
  const paused = header(graphHtml(data, { ws: 'outcome-factory', wsPause: { ...live, off: true } }));
  assert.match(paused, /class="hstate" data-act="ws:resume:outcome-factory" aria-pressed="true" aria-label="Resume workstream" title="Resume workstream"><svg[^>]*><path/, 'paused: Play, pressed');
  const all = header(graphHtml(data, { wsPause: { id: 'pause', off: false, label: 'all workstreams', all: true } }));
  assert.match(all, /data-act="ws:all:pause"[^>]*title="Pause all workstreams"/);
  const factory = header(graphHtml(data, { ws: 'outcome-factory', wsPause: { id: 'factory', off: true, label: 'workstream', factory: true } })).match(/<div class="wset">[^]*/)[0]; // the card's own pause, under the switcher
  assert.match(factory, /class="hstate" disabled aria-pressed="true"[^>]*title="The whole factory is paused\. Resume it from Home\."/);
  assert.doesNotMatch(factory, /hstate" data-act/, 'held: it sends nothing');
  // Home draws its row's control with the same component.
  const home = homeHtml({ ...demoData(0), demo: false, streams: [{ ...demoData(0).streams[0], id: 'web', name: 'Web', paused: false, asks: 0 }] }, { now: 0 });
  assert.ok(home.includes(pauseIconBtn({ act: 'ws:pause:web', off: false, label: 'Pause Web', title: 'Pause' })));
});

test('the title card\'s pause button pauses and resumes the stream', async () => {
  await wait(25);
  let mode = 'live'; // the engine keeps the mode it was sent
  const env = makeEnv(engineRoutes({ tickets: [T('P', null, 'running')], extra: { 'GET lanes': () => ({ lanes: [{ id: 'web', mode }] }), 'POST lanes/web': body => { mode = body.mode; return {}; } } }));
  env.loc.hash = '#/graph';
  await load();
  const press = async wsPause => {
    const act = header(graphHtml(data, { ws: 'web', wsPause })).match(/<div class="wset"><button[^>]*class="hstate" data-act="([^"]+)"/)[1]; // the open stream's own pause, under the switcher
    const e = { target: { closest: sel => (sel === '[data-act]' ? { dataset: { act }, tagName: 'BUTTON' } : null) }, preventDefault() {}, stopPropagation() {} };
    await dispatcher.dispatch('click', e); await wait(30); // a click while the first save is on its way sends nothing more, so the next waits for the answer
  };
  await press({ id: 'web', off: false, label: 'workstream' });
  await press({ id: 'web', off: true, label: 'workstream' });
  assert.deepEqual(env.sent('POST', /^lanes/).map(c => [c.path, c.body]), [['lanes/web', { mode: 'off' }], ['lanes/web', { mode: 'live' }]]);
  assert.equal(S.hmsg, null);
});

test('each dropdown row shows pause, name, slot cells and the question cell, for every stream but the open one', () => {
  const streams = [{ id: 'audits', n: 30, open: 23, questions: 3 }, { id: 'web', n: 3, open: 0, questions: 2 }, { id: 'docs', n: 1, open: 1, questions: 0 }];
  const slots = { audits: { id: 'audits', used: 2, slots: 4, max: 8, can: 4, held: '' }, web: { id: 'web', used: 2, slots: 4, max: 8, can: 4, held: '' }, docs: { id: 'docs', used: 0, slots: 1, max: 8, can: 0, held: 'Can use 0 of 1: the factory has 0 slots' } };
  const h = graphHtml({ ...data, streams }, { ws: 'audits', slotsOf: id => slots[id] ?? null });
  const rows = h.match(/<div class="wslist">([^]*?)<\/div><\/details>/)[1].split('<div class="wsr').filter(Boolean);
  assert.equal(rows.length, 2, 'one row for each other stream, and no row for the open one');
  assert.match(rows[0], /^"><button type="button" class="hstate" data-act="ws:pause:web"[^]*<\/button>\s*<span class="wnm"><a class="wsn" href="#\/graph\/@web">Web<\/a><span class="cells wslots" role="img" aria-label="2 of 4 slots in use"[^>]*>(?:<i class="c r[^]*?<\/i>){2}(?:<i class="c n[^]*?<\/i>){2}<\/span><\/span><span class="kq qn" title="2 questions for you">2 Q<\/span>/, 'pause, name, its slots as cells, the question cell at the far right');
  assert.doesNotMatch(rows[0], /slstep|lslot/, 'no row has − or +');
  assert.doesNotMatch(rows[1], /kq qn/, 'no questions: no cell');
  assert.match(rows[1], /aria-label="Can use 0 of 1: the factory has 0 slots"/, 'why slots are held back is in the cells\' hover');
  assert.match(rows[1], /<a class="wsn" href="#\/graph\/@docs">Docs<\/a>/);
  const switcher = h.match(/<div class="wssw">[^]*?<\/div><\/details>([^]*?)<\/div>\s*<div class="wset">/)[1];
  assert.match(switcher, /^<span class="kq qn" title="3 questions for you">3 Q<\/span><svg/, 'the switcher shows the open stream\'s question cell and the arrow');
  assert.doesNotMatch(h, /slots in use<|of <input class="slin"/, 'no "N of M slots" text and no typed count on the card');
  assert.match(readFileSync(new URL('../web/card.css', import.meta.url), 'utf8'), /:is\(\.oc-kid, \.wssw\) \.kq\.qn \{/, 'the switcher and the child outcome row share one question cell style');
  assert.doesNotMatch(graphHtml({ ...data, streams }, { ws: 'audits' }), /wslots/, 'no slot model from the engine: no cells');
});
