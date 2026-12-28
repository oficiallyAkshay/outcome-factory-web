import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cellRows, meterLine, drawCells } from '../web/slot-cells.js';
import { ticketCell } from '../web/model/card.js';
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
  assert.deepEqual(rows.groups[0].cells, [{ label: 'Local 1', state: 'busy', mark: 'r', line: 'A-1 Fix the login · step build · 12 min' }, { label: 'Local 2', state: 'free', line: 'Free' }]);
  assert.deepEqual(rows.groups[1].cells[0], { label: 'Remote 1', state: 'busy', mark: 'r', line: 'B-2 · between steps · 1 h 35 min' });
  assert.equal(rows.groups[1].cells[1].line, 'C-3 Add a file named proof/batch-3.txt that holds o… · step make · 0 min', 'a long title is cut, and the step is the last part of its id');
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
  assert.deepEqual(rows.groups.map(g => [g.id, g.name, g.used, g.total]), [['local', 'Local', 0, 1], ['remote', 'Remote', 0, 1], ['burst', 'Railway', 1, 3]]);
  assert.deepEqual(rows.groups[2].cells, [{ label: 'Railway 1', state: 'busy', mark: 'r', line: 'D-4 Add a page · step make · 0 min' }, { label: 'Railway 2', state: 'free', line: 'Free' }, { label: 'Railway 3', state: 'starting', line: 'Starting' }]);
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

test('the strip and its list draw the one shared cell with that mark, and the mark follows the board when the state changes', () => {
  const dom = makeDom('<span id="cells"></span>'), undo = dom.install();
  try {
    const host = dom.document.getElementById('cells');
    const marks = () => [...host.querySelectorAll('.tb-cells-g .tb-cell')].map(n => n.className);
    drawCells(host, cellRows(CELLS, NOW, null, id => ticketCell(id, board(), ctx)));
    assert.deepEqual(marks(), ['c r tb-cell busy', 'c g tb-cell busy', 'c q tb-cell busy', 'c r tb-cell busy', 'tb-cell free']);
    assert.equal(host.querySelectorAll('.tb-cells-g .c.r .trace').length, 2, 'a running cell holds the running light (spinner)');
    assert.deepEqual([...host.querySelectorAll('.tb-cells-r .tb-cell')].map(n => n.className), marks(), 'the list shows the same marks');
    assert.match(host.querySelector('.tb-cells-g .c.q').getAttribute('aria-label'), /^Needs you$/);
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
    drawCells(host, cellRows(base, NOW));
    assert.equal(host.querySelector('a.tb-cells-w'), null, 'no lists: no waiting section');
    assert.deepEqual(cellRows(base, NOW).groups[0].cells.map(c => c.line).slice(-1), ['Free']);
    assert.equal(cellRows({ ...base, free: [], waiting: [] }, NOW).waiting, undefined, 'empty lists show nothing extra');
  } finally { undo(); }
});
