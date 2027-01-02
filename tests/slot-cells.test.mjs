import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cellRows, meterLine, drawCells, lightSlot, slotTicket } from '../web/slot-cells.js';
import { ticketCell, ticketNow } from '../web/model/card.js';
import { makeDom } from './helpers/dom.mjs';
import { readFileSync } from 'node:fs';
import { summary, slotsText } from '../web/model/tickets.js';
import { streamSlots, slotWait } from '../web/model/lanes.js';

const NOW = Date.parse('2026-12-22T10:00:00Z');

test('no strip without remote cells: an engine with no remote slots, or no cells route, shows nothing new', () => {
  assert.equal(cellRows(null, NOW), null);
  assert.equal(cellRows({ local: [null, null], remote: [] }, NOW), null);
});

test('each local and remote cell is free or holds a run, with its ticket, the step that runs now and how long', () => {
  const rows = cellRows({
    local: [{ run: 'A#1', ticket: 'A-1', title: 'Fix the login', step: 'build', since: '2026-12-22T09:48:00Z' }, null],
    remote: [{ run: 'B#1', ticket: 'B-2', title: null, step: null, since: NOW - 95 * 60000 }, { run: 'C#1', ticket: 'C-3', title: 'Add a file named proof/batch-3.txt that holds one line of text', step: 'build/make', since: NOW }, null],
  }, NOW);
  assert.deepEqual(rows.groups.map(g => [g.id, g.used, g.total, g.held]), [['local', 1, 2, false], ['remote', 2, 3, false]]);
  assert.deepEqual(rows.groups.map(g => g.meter), ['', '']);
  assert.deepEqual(rows.groups[0].cells, [{ label: 'Dev Mac 1', state: 'busy', ticket: 'A-1', mark: 'r', what: 'A-1 Fix the login', info: 'Build · 12 min', line: 'A-1 Fix the login · Build · 12 min' }, { label: 'Dev Mac 2', state: 'free', line: 'Free' }]);
  assert.deepEqual(rows.groups[1].cells[0], { label: 'Prod Mac 1', state: 'busy', ticket: 'B-2', mark: 'r', what: 'B-2', info: 'Between steps · 1 h 35 min', line: 'B-2 · Between steps · 1 h 35 min' });
  assert.equal(rows.groups[1].cells[1].line, 'C-3 Add a file named proof/batch-3.txt that holds o… · Making the change · 0 s', 'the hover cuts a long title, and the step is in plain words');
});

test('while the other machine takes no job, its free cells are held and its busy cells stay busy', () => {
  const rows = cellRows({ local: [null], remote: [{ run: 'B#1', ticket: 'B-2', step: 'build' }, null], remoteDownUntil: NOW + 60000 }, NOW);
  assert.deepEqual(rows.groups[1].cells.map(c => c.state), ['busy', 'held']);
  assert.equal(rows.groups[1].held, true);
  assert.deepEqual(cellRows({ local: [null], remote: [null], remoteDownUntil: NOW - 1 }, NOW).groups[1].cells.map(c => c.state), ['free']);
});

test("each machine's meters are one line under its heading: this machine, and the other one when the engine reads it", () => {
  const here = { host: { cores: 12 }, cpu: { busy: 25 }, load: { one: 3.79 }, memory: { total: 16e9, free: 4e9 } };
  const rows = cellRows({ local: [null], remote: [null] }, NOW, { ...here, remote: { host: { cores: 10 }, cpu: null, load: { one: 11.52 }, memory: { total: 16e9, free: 11.2e9 } } });
  assert.deepEqual(rows.groups.map(g => g.meter), ['Processor 25% · load 3.8 of 12 cores · memory 25% free', 'load 11.5 of 10 cores · memory 70% free']);
  assert.equal(cellRows({ local: [null], remote: [null] }, NOW, here).groups[1].meter, '', 'no source for the other machine: no line');
  for (const m of [null, { reading: true }, { error: 'the command failed' }, {}]) assert.equal(meterLine(m), '');
});

test('the Railway cells that are up or starting are a third group; with none, or no burst block, the strip has two', () => {
  const base = { local: [null], remote: [null] };
  const rows = cellRows({ ...base, burstCells: [{ cell: 'c1', state: 'up', run: { run: 'D#1', ticket: 'D-4', title: 'Add a page', step: 'build/make', since: NOW } }, { cell: 'c2', state: 'up', run: null }, { cell: 'c3', state: 'starting', run: null }] }, NOW);
  assert.deepEqual(rows.groups.map(g => [g.id, g.name, g.used, g.total]), [['local', 'Dev Mac', 0, 1], ['remote', 'Prod Mac', 0, 1], ['burst', 'Railway', 1, 3]]);
  assert.deepEqual(rows.groups[2].cells, [{ label: 'Railway 1', state: 'busy', ticket: 'D-4', mark: 'r', what: 'D-4 Add a page', info: 'Making the change · 0 s', line: 'D-4 Add a page · Making the change · 0 s' }, { label: 'Railway 2', state: 'free', line: 'Free' }, { label: 'Railway 3', state: 'starting', line: 'Starting' }]);
  assert.equal(cellRows({ ...base, burstCells: [] }, NOW).groups.length, 2);
  assert.equal(cellRows(base, NOW).groups.length, 2);
});

// A board of one outcome: R-1 has an engine run, C-2 waits on its pull request's checks, Q-3 waits on the owner's answer.
const board = (stages = {}) => {
  const kids = [{ id: 'R-1', stage: 'running' }, { id: 'C-2', stage: 'held', why: 'waits on pull request 12 to merge' }, { id: 'Q-3', stage: 'waiting' }].map(t => ({ ...t, ...stages[t.id] }));
  return { 'O-1': { id: 'O-1', head: { id: 'O-1', stage: 'running' }, kids, live: kids.filter(t => t.stage === 'running').map(t => ({ t, run: { started: NOW } })) } };
};
const ctx = { asking: new Set(['Q-3']), reading: new Map(), paused: false };
const CELLS = { local: [{ ticket: 'R-1', step: 'build/make' }, { ticket: 'C-2', step: 'build/merged' }], remote: [{ ticket: 'Q-3', step: 'build/report' }, { ticket: 'Z-9', step: 'build' }, null] };

test("each busy cell's mark is its ticket's cell on the outcome card: running, CI and question; a ticket the board does not hold shows a run", () => {
  const by = board();
  const rows = cellRows(CELLS, NOW, null, id => ticketCell(id, by, ctx));
  assert.deepEqual(rows.groups.flatMap(g => g.cells.map(c => c.mark ?? c.state)), ['r', 'g', 'q', 'r', 'free']);
  assert.deepEqual(['R-1', 'C-2', 'Q-3'].map(id => ticketCell(id, by, ctx)), ['r', 'g', 'q'], 'the same letters the card model gives');
  assert.equal(ticketCell('Z-9', by, ctx), null);
});

test("a cell in use never looks free when the page's copy of the ticket is behind the engine", () => {
  const mark = (letter, step = 'build/make') => cellRows({ local: [{ ticket: 'A-1', step }], remote: [null] }, NOW, null, () => letter).groups[0].cells[0].mark;
  assert.deepEqual([...'nxdp'].map(l => mark(l)), ['r', 'r', 'r', 'r'], 'a running step is running, whatever the older copy says');
  assert.deepEqual([...'rgqa'].map(l => mark(l)), ['r', 'g', 'q', 'a'], 'GitHub, a question and an answer being read stay');
  assert.deepEqual(['n', 'p'].map(l => mark(l, null)), ['r', 'p'], 'between steps: never empty, and a wait stays a wait');
});

test("a ticket cell hovered on a card lights the slot its ticket runs in, through a redraw, and one with no slot lights nothing", () => {
  const { document } = makeDom(), old = globalThis.document; globalThis.document = document;
  try {
    const host = document.createElement('div'), on = () => host.querySelectorAll('.tb-cell.lit').map(c => c.dataset.slotOf);
    const draw = () => drawCells(host, cellRows(CELLS, NOW, null, id => ticketCell(id, board(), ctx)));
    draw(); assert.deepEqual(on(), []);
    assert.equal(lightSlot(host, 'C-2'), 1); assert.deepEqual(on(), ['C-2']); assert.ok(host.classList.contains('finding'));
    draw(); assert.deepEqual(on(), ['C-2'], 'the light stays when the strip is drawn again');
    assert.equal(lightSlot(host, 'NONE-1'), 0); assert.ok(!host.classList.contains('finding'), 'nothing fades');
    lightSlot(host, null); assert.deepEqual(on(), []);
    const card = document.createElement('div'); card.innerHTML = '<a class="c r oc-tk" data-tk="C-2"><svg></svg></a>';
    assert.equal(slotTicket(card.querySelector('svg')), 'C-2'); assert.equal(slotTicket(card), null);
  } finally { globalThis.document = old; }
});

test('a free slot says why in short plain words, and a paused machine says until when', () => {
  const until = Date.UTC(2026, 11, 28, 18, 4), at = new Date(until).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const say = (code, remoteDownReason, why = 'the engine sentence') => cellRows({ local: [null], remote: [null], remoteDownUntil: until, remoteDownReason, free: [{ kind: 'remote', code, why }] }, until - 60000).groups[1].cells[0].line;
  assert.equal(say('machine-down', '[cell] the job service is at capacity: at capacity'), `Paused until ${at}: the machine was full`);
  assert.equal(say('machine-down', '[cell] the disk is read only: read only'), `Paused until ${at}: the disk is read only`, 'no mark, and no part said twice');
  assert.equal(say('machine-down', null), `Paused until ${at}`);
  assert.equal(say('over-load'), 'Paused: the machine is too busy');
  for (const [code, why] of [['none-may-run-here', 'Free: No this-mac-only tickets waiting'], ['none-may-run-here', 'Free: None of the 17 ready tickets can run here'], ['no-ready-ticket', 'Free: No ticket is ready'], ['machine-down', 'Full: it runs 4 jobs. Tries again in 30 seconds']])
    assert.equal(say(code, '[cell] the job service is at capacity: at capacity', why), why, "the engine's own words, exactly");
  assert.equal(say('starts-next', null, 'A-1 starts here next'), 'A-1 starts here next', "every other reason is the engine's own");
});

test('a running cell names its worker and what it does now, only while the board is about the same step, and never a raw command', () => {
  const cell = (now, step = 'build/land') => cellRows({ local: [{ ticket: 'R-1', title: 'Fix it', step, since: NOW - 60000 }], remote: [null] }, NOW, null, null, id => ticketNow(id, board({ 'R-1': { stage: 'running', now } }))).groups[0].cells[0];
  const now = { step: 'build/land', holder: 'agent', agent: 'claude-code', act: 'reading the red check' };
  assert.deepEqual([cell(now).info, cell(now).act], ['Getting the change merged · 1 min · Claude', 'Reading the red check']);
  assert.equal(cell({ ...now, label: 'Landing it' }).info, 'Landing it · 1 min · Claude', "the engine's own label comes first");
  for (const [act, want] of [['Bash: grep -n "x" a.js', 'Searching the files'], ['Running git status --short', 'Reading the change history'], ['Running on the other machine (job 94191cf28e36)', undefined], [null, undefined]]) assert.equal(cell({ ...now, act }).act, want, String(act));
  const old = cell({ ...now, step: 'build/make' });
  assert.deepEqual([old.info, old.act], ['Getting the change merged · 1 min', undefined], 'an older copy names no worker');
});

test('the strip and its list draw the one shared cell with that mark, and the mark follows the board when the state changes', () => {
  const dom = makeDom('<span id="cells"></span>'), undo = dom.install();
  try {
    const host = dom.document.getElementById('cells');
    const marks = () => [...host.querySelectorAll('.tb-cells-sq .tb-cell')].map(n => n.className);
    drawCells(host, cellRows(CELLS, NOW, null, id => ticketCell(id, board(), ctx)));
    assert.deepEqual(marks(), ['c r tb-cell busy', 'c g tb-cell busy', 'c q tb-cell busy', 'c r tb-cell busy', 'tb-cell free']);
    assert.equal(host.querySelectorAll('.tb-cells-sq .c.r .trace').length, 2, 'a running cell holds the running light (spinner)');
    assert.deepEqual([...host.querySelectorAll('.tb-cells-r .tb-cell')].map(n => n.className), marks(), 'the list shows the same marks');
    assert.match(host.querySelector('.tb-cells-sq .c.q').getAttribute('aria-label'), /^Needs you$/);
    // R-1's run ends and it waits on its checks; Q-3 is answered and runs again.
    const later = board({ 'R-1': { stage: 'held', why: 'waits on pull request 13 to merge' }, 'Q-3': { stage: 'running' } });
    drawCells(host, cellRows(CELLS, NOW, null, id => ticketCell(id, later, ctx)));
    assert.deepEqual(marks().slice(0, 3), ['c g tb-cell busy', 'c g tb-cell busy', 'c r tb-cell busy']);
  } finally { undo(); }
});

const RAIL = { local: [null], remote: [null], burst: { state: 'open' }, limits: { burst: 4 },
  burstCells: [{ cell: 'c1', state: 'starting', run: null }, { cell: 'c2', state: 'up', run: null }, { cell: 'c3', state: 'up', run: { ticket: 'Q-3', step: 'build/report', since: NOW } }] };

test('the Railway squares run busy, then free, then starting; the total is the limit and none is a dashed square', () => {
  const g = cellRows(RAIL, NOW).groups[2];
  assert.deepEqual(g.cells.map(c => [c.label, c.state]), [['Railway 1', 'busy'], ['Railway 2', 'free'], ['Railway 3', 'free'], ['Railway 4', 'starting']]);
  assert.deepEqual([g.used, g.total], [1, 4], 'the limit while a burst is open');
  assert.equal(g.cells[3].line, 'Starting', 'its hover still says Starting');
  assert.equal(cellRows({ ...RAIL, burst: null }, NOW).groups[2].total, 3, 'no open burst: the cells listed');
  assert.doesNotMatch(readFileSync(new URL('../web/app.css', import.meta.url), 'utf8'), /\.tb-cell\.starting\s*\{[^}]*dashed/);
});

test("a busy Railway square shows its ticket's graph state, as a local one does", () => {
  const by = board(), mark = id => ticketCell(id, by, ctx);
  assert.equal(cellRows(RAIL, NOW, null, mark).groups[2].cells[0].mark, 'q', 'Q-3 waits on the owner: a question');
  const rows = cellRows({ ...RAIL, burstCells: [{ state: 'up', run: { ticket: 'R-1' } }, { state: 'up', run: { ticket: 'C-2' } }] }, NOW, null, mark);
  assert.deepEqual(rows.groups[2].cells.slice(0, 2).map(c => c.mark), ['r', 'g']);
});

test("the header's slot figure is the sum of the Local, Remote and Railway figures, and the graph title and waits use it", () => {
  const stats = { slots: { used: 3, total: 3, burst: 4 } };
  const groups = cellRows({ ...RAIL, local: [{ ticket: 'A-1' }, null], remote: [{ ticket: 'B-2' }] }, NOW).groups;
  const s = summary([], [], stats, NOW);
  assert.equal(s.total, groups.reduce((a, g) => a + g.total, 0));
  assert.equal(s.used, groups.reduce((a, g) => a + g.used, 0));
  assert.equal(slotsText(s), 'Slots 3 of 7');
  const cfg = { total: 3, lanes: [{ id: 'a', slots: 7, used: 3 }] };
  assert.match(streamSlots(cfg, 'a', { slots: { used: 6, total: 3, burst: 4 } }).note, /other streams use 3 of 7/);
  assert.match(slotWait(cfg, 'x', { slots: { used: 7, total: 3, burst: 4 } }), /All 7 of the factory/);
  assert.equal(summary([], [], { slots: { used: 1, total: 3 } }, NOW).total, 3, 'no burst: the total alone');
});

test('with the page hidden the cell strip reads nothing, and it reads again when the page shows', async () => {
  const { startCells } = await import('../web/slot-cells.js');
  const urls = [], realFetch = globalThis.fetch;
  globalThis.fetch = async u => { urls.push(String(u)); return { ok: true, status: 200, json: async () => null, text: async () => 'null', headers: { get: () => null } }; };
  let state = 'hidden', wake = null;
  const doc = { get visibilityState() { return state; }, addEventListener: (_, f) => { wake = f; } };
  const host = { ownerDocument: doc };
  let timer;
  try {
    timer = startCells(host, 5);
    await new Promise(r => setTimeout(r, 60));
    assert.equal(urls.length, 0, 'hidden: no read of the cells or the meters');
    state = 'visible'; wake();
    await new Promise(r => setTimeout(r, 30));
    assert.ok(urls.length >= 2, 'visible: both routes are read');
  } finally { clearInterval(timer); globalThis.fetch = realFetch; }
});

test("a free slot shows the engine's sentence, a waiting ticket is listed with its sentence and opens its page; an engine with no lists draws as before", () => {
  const dom = makeDom('<span id="cells"></span>'), undo = dom.install();
  try {
    const host = dom.document.getElementById('cells');
    const base = { local: [{ ticket: 'A-1', step: 'build' }, null], remote: [null] };
    const rows = cellRows({ ...base, free: [{ kind: 'local', code: 'idle', why: 'No ready ticket fits this slot' }, { kind: 'remote', code: 'hot', why: 'The other machine is hot' }],
      waiting: [{ ticket: 'W-7', title: 'Add a page', code: 'pr', why: 'Waits its turn to open a pull request' }] }, NOW);
    assert.deepEqual(rows.groups.map(g => g.cells.map(c => c.line).slice(-1)[0]), ['No ready ticket fits this slot', 'The other machine is hot']);
    drawCells(host, rows);
    const text = host.textContent;
    assert.match(text, /No ready ticket fits this slot/); assert.match(text, /The other machine is hot/);
    assert.match(text, /W-7/); assert.match(text, /Waits its turn to open a pull request/);
    assert.equal(host.querySelector('a.tb-cells-w').getAttribute('href'), '#/ticket/W-7');
    const row = host.querySelector('a.tb-cells-w .tb-cells-t');
    assert.equal(row.children.length, 2, 'the title and the reason are on two lines');
    assert.equal(row.lastElementChild.textContent, rows.waiting[0].why, 'the reason is whole, with no title in front');
    const busy = [...host.querySelectorAll('.tb-cells-r.busy .tb-cells-info')].map(n => n.textContent);
    assert.ok(busy.length && busy.every(t => !/step (make|land)/.test(t)), 'a running cell says its step in plain words');
    drawCells(host, cellRows(base, NOW));
    assert.equal(host.querySelector('a.tb-cells-w'), null, 'no lists: no waiting section');
    assert.deepEqual(cellRows(base, NOW).groups[0].cells.map(c => c.line).slice(-1), ['Free']);
    assert.equal(cellRows({ ...base, free: [], waiting: [] }, NOW).waiting, undefined, 'empty lists show nothing extra');
  } finally { undo(); }
});

test('a redraw keeps each cell node, so its light turns on: a minute passing, a mark that changes and a third group replace no cell', () => {
  const dom = makeDom('<span id="cells"></span>'), undo = dom.install();
  try {
    const host = dom.document.getElementById('cells'), lights = () => [...host.querySelectorAll('.tb-cells-sq .trace')], cells = () => [...host.querySelectorAll('.tb-cells-sq .tb-cell')];
    const at = (now, extra = {}) => cellRows({ local: [{ ticket: 'A-1', step: 'build', since: NOW }, null], remote: [{ ticket: 'B-2', step: 'build', since: NOW }], ...extra }, now);
    drawCells(host, at(NOW));
    const was = lights(), wasCells = cells(), list = host.querySelector('.tb-cells-pop'), title = wasCells[0].title;
    assert.equal(was.length, 2);
    drawCells(host, at(NOW + 120000));
    assert.notEqual(cells()[0].title, title, 'the hover has the new time');
    assert.ok(lights().every((n, i) => n === was[i]) && lights().length === 2, 'the lights are the same nodes');
    drawCells(host, at(NOW + 180000, { burstCells: [{ state: 'up', run: { ticket: 'C-3', step: 'build', since: NOW } }], limits: { burst: 1 }, burst: {} }));
    assert.equal(host.querySelectorAll('.tb-cells-g').length, 3);
    assert.ok(wasCells.every((n, i) => n === cells()[i]), 'a Railway group leaves the other cells alone');
    assert.equal(host.querySelector('.tb-cells-pop'), list, 'the open list stays');
    drawCells(host, null);
    assert.equal(host.hidden, true); assert.equal(host.children.length, 0);
  } finally { undo(); }
});

test('what comes and goes in the top bar sits left of the cell strip, so the strip holds still', () => {
  const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8'), at = id => html.indexOf(`id="${id}"`);
  for (const id of ['miss', 'live', 'slots']) assert.ok(at(id) > 0 && at(id) < at('cells'), id);
  assert.ok(html.indexOf('class="sp"') < at('miss'), 'the bar\'s space takes up the change');
});

test('a cell on a proof check shows the fingerprint, one on an outcome review the infinity sign, and neither shows a holder or a ring for an urgent fix', () => {
  const run = (ticket, step) => ({ ticket, step, runbook: 'build', urgent: true });
  const r = cellRows({ local: [run('A-1', 'proof-check/read'), run('A-2', 'review/review'), run('A-3', 'design/review')], remote: [], burst: {}, limits: { local: 3, remote: 0 }, free: [], waiting: [] });
  const cs = r.groups.find(g => g.id === 'local').cells;
  assert.deepEqual(cs.map(c => c.check ?? null), ['proof', 'review', null]);
  assert.ok(cs.slice(0, 2).every(c => c.mark === 'r' && !c.holder));
  assert.doesNotMatch(readFileSync(new URL('../web/app.css', import.meta.url), 'utf8'), /\.tb-cell\.urgent/);
});
