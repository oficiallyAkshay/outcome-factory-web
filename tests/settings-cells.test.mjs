// Settings > Capacity, the Cells row: this Mac's cells and the other machine's, set through PUT /api/config/slots { total, remote },
// and the Railway cells' limit, set through PUT /api/cells/limits { burst }.
import test, { afterEach } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { S } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import { setupWrite } from '../web/ctl/setup.js';
import { setupAct, cellCounts, railwayLine } from '../web/model/setup.js';
import { setupHtml } from '../web/views/setup.js';
import { cellRows, readCells } from '../web/slot-cells.js';
import { makeDom } from './helpers/dom.mjs';
import { makeEnv, engineRoutes } from './fe-env.mjs';

const realSetTimeout = globalThis.setTimeout;
const wait = ms => new Promise(r => realSetTimeout(r, ms));
afterEach(() => wait(20));

// The cells route as the engine sends it: one entry per cell, null when free, a run when busy.
const run = n => ({ run: `R${n}`, ticket: `T-${n}`, title: 'A made-up ticket', step: 'build/make', since: 0 });
const cells = (local, remote) => ({ local: Array.from({ length: local }, (_, i) => (i === 0 ? run(i) : null)), remote: Array.from({ length: remote }, () => null) });
const page = (c, extra = {}) => setupHtml({ page: 'capacity', stats: { slots: { total: 10, used: 1 } }, config: { paused: false, slots: 10 }, roles: [], cells: c, ...extra });
const rowOf = html => { const d = makeDom(html).document; return [...d.querySelectorAll('.st-row')].find(r => r.querySelector('.st-t b')?.textContent === 'Cells') ?? null; };
const spins = row => [...row.querySelectorAll('[role="spinbutton"]')].map(s => [s.getAttribute('aria-label'), s.getAttribute('value')]);

test('the row shows the live counts: This Mac 4, On the other machine 6, Total 10', () => {
  const row = rowOf(page(cells(4, 6)));
  assert.ok(row, 'the Cells row is on the Capacity page');
  assert.deepEqual(spins(row), [['This Mac', '4'], ['On the other machine', '6']]);
  assert.equal(row.querySelector('.st-t span').textContent, 'Total 10');
});

test('a local change: This Mac from 4 to 3 sends total 9 and remote 6', () => {
  const w = setupAct('set:cells:local:-1', null, { cells: cells(4, 6) });
  assert.deepEqual([w.method, w.path, w.body, w.id], ['PUT', '/api/config/slots', { total: 9, remote: 6 }, 'cells']);
  assert.deepEqual(setupAct('set:cells:remote:+1', null, { cells: cells(4, 6) }).body, { total: 11, remote: 7 });
  assert.deepEqual(setupAct('set:cells:local:-1', null, { cells: cells(0, 6) }), null, 'this Mac stops at 0');
  assert.deepEqual(setupAct('set:cells:local:-1', null, { cells: cells(1, 6) }).body, { total: 6, remote: 6 }, 'this Mac may go to 0 while the other machine has cells');
  assert.deepEqual(setupAct('set:cells:remote:-1', null, { cells: cells(4, 1) }), null, 'the other machine keeps one cell, so its stepper stays');
});

test('no remote slots: one stepper only, and its count is the total', () => {
  const row = rowOf(page({ local: [null, null, null] , remote: [] }));
  assert.deepEqual(spins(row), [['This Mac', '3']]);
  assert.equal(row.querySelector('.st-t span').textContent, 'Total 3');
  assert.deepEqual(setupAct('set:cells:local:+1', null, { cells: { local: [null, null, null], remote: [] } }).body, { total: 4, remote: 0 });
  assert.equal(setupAct('set:cells:remote:+1', null, { cells: { local: [null], remote: [] } }), null);
  assert.deepEqual(setupAct('set:cells:local:-1', null, { cells: { local: [null], remote: [] } }), null, 'one cell is the least with no other machine');
  assert.equal(rowOf(page(null)), null, 'an engine without the cells route shows no row');
  assert.equal(cellCounts(undefined), null);
});

test('a refused save: the sentence shows under the row and the old values return', async () => {
  const sentence = "the lanes' own slots set the machine total to 8: change them (POST /api/lanes/:id), or send total 8";
  const env = makeEnv(engineRoutes({ extra: { 'GET cells': cells(4, 6), 'PUT config/slots': { status: 409, json: { error: sentence } }, 'GET config': { slots: 10 }, 'GET integrations': [], 'GET roles': [] } }));
  S.cells = cells(4, 6);
  const done = setupWrite('set:cells:local:-1', null);
  assert.equal(S.pending.cells, true);
  assert.deepEqual(spins(rowOf(page(S.cells, { pending: S.pending, cellsWant: S.cellsWant }))), [['This Mac', '3'], ['On the other machine', '6']], 'the row shows the count it sends');
  await done;
  assert.deepEqual(env.sent('PUT', /^config\/slots$/).map(c => c.body), [{ total: 9, remote: 6 }]);
  assert.equal(S.pending.cells, undefined);
  const row = rowOf(page(S.cells, { pending: S.pending, cellsWant: S.cellsWant, msg: S.smsg }));
  assert.equal(row.querySelector('.st-res.err')?.textContent, `Could not save: ${sentence}.`);
  assert.equal(row.querySelector('.st-res.err').getAttribute('role'), 'alert');
  assert.deepEqual(spins(row), [['This Mac', '4'], ['On the other machine', '6']]);
});

test('a saved change reads the cells again, so the row and the header strip show the new counts', async () => {
  const env = makeEnv(engineRoutes({ extra: { 'GET cells': cells(4, 6), 'PUT config/slots': body => { env.routes['GET cells'] = cells(body.total - body.remote, body.remote); return { total: body.total, local: body.total - body.remote, remote: body.remote }; }, 'GET config': { slots: 10 }, 'GET integrations': [], 'GET roles': [] } }));
  S.cells = cells(4, 6);
  await setupWrite('set:cells:remote:+1', null);
  assert.deepEqual(env.sent('PUT', /^config\/slots$/).map(c => c.body), [{ total: 11, remote: 7 }]);
  assert.deepEqual(cellCounts(S.cells), { local: 4, remote: 7, total: 11, burst: null, max: null });
  assert.equal(S.smsg.text, 'Saved.');
});

test('keyboard: Tab reaches both steppers, and the arrow keys change each count', async () => {
  const row = rowOf(page(cells(4, 6)));
  const stops = [...row.querySelectorAll('button, [tabindex="0"]')].map(n => n.getAttribute('aria-label'));
  assert.deepEqual(stops, ['One fewer cell on this Mac', 'This Mac', 'One more cell on this Mac', 'One fewer cell on the other machine', 'On the other machine', 'One more cell on the other machine']);
  for (const s of row.querySelectorAll('[role="spinbutton"]')) assert.equal(s.getAttribute('tabindex'), '0');

  const env = makeEnv(engineRoutes({ extra: { 'GET cells': cells(4, 6), 'PUT config/slots': { total: 9, local: 3, remote: 6 }, 'GET config': { slots: 10 }, 'GET integrations': [], 'GET roles': [] } }));
  S.cells = cells(4, 6);
  const key = (which, k) => { let stopped = false; const e = { key: k, target: { closest: sel => (sel === '[data-act]' ? { dataset: { act: `cellkey:${which}` }, tagName: 'SPAN' } : null) }, preventDefault() { stopped = true; } }; const took = dispatcher.dispatch('keydown', e); return { took, stopped }; };
  assert.deepEqual(key('local', 'ArrowDown'), { took: true, stopped: true });
  await wait(30);
  assert.deepEqual(key('remote', 'ArrowUp'), { took: true, stopped: true });
  await wait(30);
  assert.deepEqual(key('local', 'Tab'), { took: false, stopped: false }, 'Tab is left to the browser');
  assert.deepEqual(env.sent('PUT', /^config\/slots$/).map(c => c.body), [{ total: 9, remote: 6 }, { total: 11, remote: 7 }]);
});

// With a burst block the engine's cells route also gives the open burst (or null), the third row (each Railway cell up or starting,
// with its run or null) and the limits: the Railway limit now and maxCells.
const railway = (limit, row = [], open = true, max = 4) => ({ ...cells(4, 6), burst: open ? { id: 'B1', openedAt: 0, cells: limit, running: row.length, state: 'open' } : null, burstCells: row, limits: { remote: 6, burst: limit, maxCells: max } });
const up = (n, busy) => ({ cell: `c${n}`, state: 'up', run: busy ? run(n) : null }), starting = n => ({ cell: `c${n}`, state: 'starting', run: null });
const railLine = row => row.querySelector('.st-rail')?.textContent ?? null;

test('with a burst block the row has a third count, On Railway, with its limit, and no engine without one shows it', () => {
  const row = rowOf(page(railway(2, [up(1, true), up(2, false)])));
  assert.deepEqual(spins(row), [['This Mac', '4'], ['On the other machine', '6'], ['On Railway', '2']]);
  const spin = row.querySelector('[role="spinbutton"][aria-label="On Railway"]');
  assert.deepEqual([spin.getAttribute('aria-valuemin'), spin.getAttribute('aria-valuemax'), spin.getAttribute('tabindex')], ['0', '4', '0']);
  assert.equal(row.querySelector('.st-t span').textContent, 'Total 10', 'the total stays the machine total');
  const plain = rowOf(page(cells(4, 6)));
  assert.deepEqual(spins(plain), [['This Mac', '4'], ['On the other machine', '6']]);
  assert.equal(railLine(plain), null, 'no burst block: no Railway count and no line');
  assert.equal(railwayLine(cells(4, 6)), '');
});

test('the line under the row says how many Railway cells are up and run a ticket, or why none is up', () => {
  assert.equal(railLine(rowOf(page(railway(3, [up(1, true), up(2, false), starting(3)])))), 'Railway 2 cells up, 1 runs a ticket, 1 starting.');
  assert.equal(railwayLine(railway(4, [up(1, true), up(2, true)])), '2 cells up, 2 run a ticket.');
  assert.equal(railwayLine(railway(4, [up(1, false)])), '1 cell up, none runs a ticket.');
  assert.equal(railwayLine(railway(4, [starting(1)])), '0 cells up, 1 starting.');
  assert.equal(railLine(rowOf(page(railway(2, [])))), 'Railway No cell is up: no ticket waits for one.');
  assert.equal(railwayLine(railway(2, [], false)), 'No cell is up: no burst is open.');
  assert.equal(railwayLine(railway(0, [])), 'No cell is up: the limit is 0, so none starts.');
});

test('a Railway change sends the burst limit alone, from 0 to maxCells and never above it', () => {
  const w = setupAct('set:cells:burst:+1', null, { cells: railway(2) });
  assert.deepEqual([w.method, w.path, w.body, w.id], ['PUT', '/api/cells/limits', { burst: 3 }, 'cells']);
  assert.deepEqual(setupAct('set:cells:burst:-1', null, { cells: railway(1) }).body, { burst: 0 }, 'the limit may go to 0: no cell starts');
  assert.equal(setupAct('set:cells:burst:-1', null, { cells: railway(0) }), null);
  assert.equal(setupAct('set:cells:burst:+1', null, { cells: railway(4) }), null, 'never above maxCells');
  assert.equal(setupAct('set:cells:burst:+1', null, { cells: railway(2, [], true, 2) }), null, 'maxCells comes from the engine');
  assert.equal(setupAct('set:cells:burst:+1', null, { cells: cells(4, 6) }), null, 'no burst block: nothing to send');
  const btns = lim => [...rowOf(page(railway(lim))).querySelectorAll('button')].filter(b => /on Railway$/.test(b.getAttribute('aria-label'))).map(b => [b.getAttribute('aria-label'), b.hasAttribute('disabled')]);
  assert.deepEqual(btns(4), [['One fewer cell on Railway', false], ['One more cell on Railway', true]]);
  assert.deepEqual(btns(0), [['One fewer cell on Railway', true], ['One more cell on Railway', false]]);
  assert.deepEqual(setupAct('set:cells:local:-1', null, { cells: railway(2) }).body, { total: 9, remote: 6 }, 'the other counts still send the slots');
});

test('a saved Railway limit goes to the engine and the row shows what the engine kept', async () => {
  const env = makeEnv(engineRoutes({ extra: { 'GET cells': railway(2), 'PUT cells/limits': body => { env.routes['GET cells'] = railway(body.burst); return railway(body.burst); }, 'GET config': { slots: 10 }, 'GET integrations': [], 'GET roles': [] } }));
  S.cells = railway(2);
  const done = setupWrite('set:cells:burst:+1', null);
  assert.deepEqual(spins(rowOf(page(S.cells, { pending: S.pending, cellsWant: S.cellsWant }))), [['This Mac', '4'], ['On the other machine', '6'], ['On Railway', '3']], 'the row shows the limit it sends');
  await done;
  assert.deepEqual(env.sent('PUT', /^cells\/limits$/).map(c => c.body), [{ burst: 3 }]);
  assert.equal(env.sent('PUT', /^config\/slots$/).length, 0, 'the slots are not sent');
  assert.equal(cellCounts(S.cells).burst, 3);
  assert.equal(S.smsg.text, 'Saved.');
  assert.deepEqual(spins(rowOf(page(S.cells, { pending: S.pending, cellsWant: S.cellsWant, msg: S.smsg }))).at(-1), ['On Railway', '3']);
});

test('a refused Railway limit shows the engine sentence and the old limit, and the arrow keys step it', async () => {
  const env = makeEnv(engineRoutes({ extra: { 'GET cells': railway(2), 'PUT cells/limits': { status: 400, json: { error: 'burst is over maxCells (2)' } }, 'GET config': { slots: 10 }, 'GET integrations': [], 'GET roles': [] } }));
  S.cells = railway(2);
  let stopped = false;
  const took = dispatcher.dispatch('keydown', { key: 'ArrowUp', target: { closest: sel => (sel === '[data-act]' ? { dataset: { act: 'cellkey:burst' }, tagName: 'SPAN' } : null) }, preventDefault() { stopped = true; } });
  assert.deepEqual([took, stopped], [true, true]);
  await wait(30);
  assert.deepEqual(env.sent('PUT', /^cells\/limits$/).map(c => c.body), [{ burst: 3 }]);
  const row = rowOf(page(S.cells, { pending: S.pending, cellsWant: S.cellsWant, msg: S.smsg }));
  assert.equal(row.querySelector('.st-res.err')?.textContent, 'Could not save: burst is over maxCells (2).');
  assert.deepEqual(spins(row).at(-1), ['On Railway', '2']);
});

test('while Settings is open the row follows each read of the cells, so the Railway line says what is up now', async () => {
  const env = makeEnv(engineRoutes({ extra: { 'GET cells': railway(2, []) } })), was = S.r;
  S.r = { view: 'setup' }; S.cells = railway(2, []);
  env.routes['GET cells'] = railway(2, [up(1, true)]);
  await readCells(); // the header strip's read, every 5 seconds
  assert.equal(railwayLine(S.cells), '1 cell up, 1 runs a ticket.');
  env.routes['GET cells'] = railway(2, [up(1, true), up(2, false)]);
  S.pending.cells = true; await readCells();
  assert.equal(railwayLine(S.cells), '1 cell up, 1 runs a ticket.', 'a save on its way keeps its counts');
  delete S.pending.cells; S.r = { view: 'home' }; await readCells();
  assert.equal(railwayLine(S.cells), '1 cell up, 1 runs a ticket.', 'another view: the row is read on the next visit');
  S.r = was;
});

// The engine's own answers (tests/fixtures/railway-cells-live.json: GET /api/cells and PUT /api/cells/limits on a scratch engine with
// 6 remote slots of 10 and a burst block of 2 cells, at most 4).
const LIVE = JSON.parse(readFileSync(new URL('./fixtures/railway-cells-live.json', import.meta.url), 'utf8'));

test('on the engine\'s live answers: the limit, the line of each state, the saved limit and the refusal', async () => {
  const shown = c => { const row = rowOf(page(c)); return [spins(row).map(s => s[1]).join(' '), railLine(row)]; };
  assert.deepEqual(shown(LIVE.noBlock), ['4 6', null], 'an engine with no burst block');
  assert.deepEqual(shown(LIVE.noBurst), ['4 6 2', 'Railway No cell is up: no burst is open.']);
  assert.deepEqual(shown(LIVE.openNoCell), ['4 6 2', 'Railway No cell is up: no ticket waits for one.']);
  assert.deepEqual(shown(LIVE.up), ['4 6 2', 'Railway 2 cells up, 1 runs a ticket, 1 starting.']);
  assert.deepEqual(shown(LIVE.zero.body), ['4 6 0', 'Railway 2 cells up, 1 runs a ticket, 1 starting.'], 'a limit of 0 lets the running work finish');
  assert.deepEqual(cellRows(LIVE.up, LIVE.up.burstCells[0].run.since).groups.map(g => [g.name, g.used, g.total, g.cells.map(c => c.state).join(' ')]).at(-1), ['Railway', 1, 3, 'busy free starting']);
  assert.equal(cellRows(LIVE.noBurst).groups.length, 2, 'no Railway cell: no third group in the header');
  // The page sends what the engine took: 2 to 3 is saved, and the engine's refusal of a limit over maxCells is the sentence shown.
  assert.deepEqual([LIVE.saved.status, LIVE.over.status, LIVE.noBlockPut.status], [200, 400, 409]);
  const env = makeEnv(engineRoutes({ extra: { 'GET cells': LIVE.up, 'PUT cells/limits': body => { env.routes['GET cells'] = LIVE.saved.body; return LIVE.saved.body; }, 'GET config': { slots: 10 }, 'GET integrations': [], 'GET roles': [] } }));
  S.cells = LIVE.up;
  await setupWrite('set:cells:burst:+1', null);
  assert.deepEqual(env.sent('PUT', /^cells\/limits$/).map(c => c.body), [{ burst: LIVE.saved.body.limits.burst }]);
  assert.deepEqual(shown(S.cells), ['4 6 3', 'Railway 2 cells up, 1 runs a ticket, 1 starting.']);
  env.routes['PUT cells/limits'] = { status: LIVE.over.status, json: LIVE.over.body };
  S.cells = { ...LIVE.up, limits: { ...LIVE.up.limits, maxCells: 9 } }; // a page that holds an older, higher maxCells than the engine
  await setupWrite('set:cells:burst:+1', null);
  assert.equal(S.smsg.text, 'Could not save: burst is over maxCells (4).');
});
