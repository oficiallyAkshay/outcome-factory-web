// Settings > Capacity and the header strip with an engine that gives each machine its own count (the limits hold a local number):
// three counts, This Mac, Production Mac and Railway, each set alone through PUT /api/cells/limits, and no total anywhere.
// An older engine (no local limit) still draws and sends as before.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { S } from '../web/core/store.js';
import { setupWrite } from '../web/ctl/setup.js';
import { setupAct, cellCounts } from '../web/model/setup.js';
import { setupHtml } from '../web/views/setup.js';
import { cellRows } from '../web/slot-cells.js';
import { makeDom } from './helpers/dom.mjs';
import { makeEnv, engineRoutes } from './fe-env.mjs';

const realSetTimeout = globalThis.setTimeout;
const wait = ms => new Promise(r => realSetTimeout(r, ms));
afterEach(() => wait(20));

const run = n => ({ run: `R${n}`, ticket: `T-${n}`, title: 'A made-up ticket', step: 'build/make', since: 0 });
const fill = (n, busy = 0) => Array.from({ length: n }, (_, i) => (i < busy ? run(i) : null));
// The engine's cells answer with each count by itself: limits holds local, remote and burst.
const each = (local, remote, burst = 2, busy = 1) => ({ local: fill(local, busy), remote: fill(remote), burst: null, burstCells: [], limits: { local, remote, burst, maxCells: 4 } });
// The older answer: limits without local.
const older = (local, remote) => ({ local: fill(local, 1), remote: fill(remote), limits: { remote } });
const page = (c, extra = {}) => setupHtml({ page: 'capacity', stats: { slots: { total: 10, used: 1 } }, config: { paused: false, slots: 10 }, roles: [], cells: c, ...extra });
const rowOf = html => { const d = makeDom(html).document; return [...d.querySelectorAll('.st-row')].find(r => r.querySelector('.st-t b')?.textContent === 'Cells') ?? null; };
const spins = row => [...row.querySelectorAll('[role="spinbutton"]')].map(s => [s.getAttribute('aria-label'), s.getAttribute('value')]);

test('the page draws three counts from the engine answer, with no total', () => {
  const row = rowOf(page(each(4, 6, 2)));
  assert.deepEqual(spins(row), [['This Mac', '4'], ['Production Mac', '6'], ['Railway', '2']]);
  assert.equal(row.querySelector('.st-t span')?.textContent ?? '', '');
  assert.ok(!/total/i.test(row.textContent), 'the word total is not drawn');
  assert.ok(!/\bshare\b/i.test(row.textContent), 'no count is called a share of another');
});

test('each count may go to 0 and is set by itself', () => {
  const c = each(4, 6, 2);
  const w = setupAct('set:cells:local:-1', null, { cells: c });
  assert.deepEqual([w.method, w.path, w.body, w.id], ['PUT', '/api/cells/limits', { local: 3 }, 'cells']);
  assert.deepEqual(setupAct('set:cells:remote:+1', null, { cells: c }).body, { remote: 7 });
  assert.deepEqual(setupAct('set:cells:burst:+1', null, { cells: c }).body, { burst: 3 });
  assert.deepEqual(setupAct('set:cells:remote:=0', null, { cells: c }).body, { remote: 0 });
  assert.deepEqual(setupAct('set:cells:local:-1', null, { cells: each(1, 6) }).body, { local: 0 });
  assert.equal(setupAct('set:cells:local:-1', null, { cells: each(0, 6) }), null);
});

test('a set sends one count and reads the cells again', async () => {
  const env = makeEnv(engineRoutes({ extra: { 'GET cells': each(4, 6), 'PUT cells/limits': body => { env.routes['GET cells'] = each(4, body.remote); return {}; }, 'GET config': { slots: 10 }, 'GET integrations': [], 'GET roles': [] } }));
  S.cells = each(4, 6);
  const done = setupWrite('set:cells:remote:+1', null);
  assert.deepEqual(spins(rowOf(page(S.cells, { pending: S.pending, cellsWant: S.cellsWant }))), [['This Mac', '4'], ['Production Mac', '7'], ['Railway', '2']]);
  await done;
  assert.deepEqual(env.sent('PUT', /^cells\/limits$/).map(c => c.body), [{ remote: 7 }]);
  assert.equal(env.sent('PUT', /^config\/slots$/).length, 0);
  assert.equal(cellCounts(S.cells).remote, 7);
});

test('the strip names the three groups and draws no total', () => {
  const rows = cellRows(each(4, 6, 2), 0, null, null);
  assert.deepEqual(rows.groups.map(g => g.name), ['This Mac', 'Production Mac']);
  const rail = cellRows({ ...each(4, 6, 2), burstCells: [{ cell: 'c1', state: 'up', run: null }], burst: { id: 'B', state: 'open' } }, 0, null, null);
  assert.deepEqual(rail.groups.map(g => g.name), ['This Mac', 'Production Mac', 'Railway']);
  assert.equal('total' in rail, false);
});

test('an older engine that answers with a total draws and sends as before', () => {
  const row = rowOf(page(older(4, 6)));
  assert.deepEqual(spins(row), [['This Mac', '4'], ['On the other machine', '6']]);
  assert.equal(row.querySelector('.st-t span').textContent, 'Total 10');
  assert.deepEqual(setupAct('set:cells:local:-1', null, { cells: older(4, 6) }).body, { total: 9, remote: 6 });
  assert.equal(setupAct('set:cells:local:-1', null, { cells: older(4, 6) }).path, '/api/config/slots');
  assert.deepEqual(cellRows(older(4, 6), 0, null, null).groups.map(g => g.name), ['Local', 'Remote']);
});

test('the machine total row is gone with an engine that counts each machine, and stays with an older one', () => {
  const rows = html => [...makeDom(html).document.querySelectorAll('.st-row .st-t b')].map(b => b.textContent);
  assert.deepEqual(rows(page(each(4, 6, 2))), ['Cells']);
  assert.ok(rows(page(older(4, 6))).includes('Slots'));
});
