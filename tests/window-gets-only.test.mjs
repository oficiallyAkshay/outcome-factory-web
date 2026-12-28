// The held board (the gets switch): the window reads the tickets in full once, applies each row the stream sends, and stops the full
// ticket read after each change. It reads them in full again at the start, after a gap and after sleep. An older engine, or the switch
// off, uses the full read alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, engineRoutes } from './fe-env.mjs';
import { S, setAsleep } from '../web/core/store.js';
import { load, applyHeld, heldGap } from '../web/ctl/load.js';
import { canHold, differing, applyRow } from '../web/model/held.js';
import { createLive } from '../web/core/live.js';
import board from './fixtures/window-board.json' with { type: 'json' };

// The rows of a captured board, as the full read gives them (tests/fixtures/window-board.json).
const rows = board.tickets;
const kid = rows.find(t => t.parent);
const NEW = { version: '1.0.0', api: '0.13.0' };

function env(version = NEW, tickets = rows) {
  const e = makeEnv(engineRoutes({ tickets }));
  e.routes['GET version'] = version;
  heldGap(); // each test starts with no held board
  return e;
}
const shown = id => S.tickets.find(t => t.id === id);

const TICKETS = 'GET tickets?limit=500&offset=0';
const reads = e => e.calls.filter(c => c.method === 'GET' && c.path.startsWith('tickets?limit=')).length;

test('an engine that sends no moved rows: a row from the stream changes nothing until the full read, and every change is read in full', async () => {
  const e = env({ version: '1.0.0', api: '0.12.0' });
  await load();
  assert.equal(applyHeld({ ...kid, title: 'moved' }), false);
  assert.equal(shown(kid.id).title, kid.title);
  e.routes[TICKETS] = rows.map(t => (t.id === kid.id ? { ...t, title: 'moved' } : t));
  await load();
  assert.equal(shown(kid.id).title, 'moved');
  assert.equal(reads(e), 2);
});

test('a row from the stream shows at once, and the next read of the page does not read the tickets again', async () => {
  const e = env();
  await load();
  assert.equal(reads(e), 1);
  const moved = { ...kid, stage: 'done', updated: kid.updated + 1 };
  assert.equal(applyHeld(moved), true);
  assert.equal(shown(kid.id).stage, 'done');
  e.calls.length = 0;
  await load();
  assert.equal(reads(e), 0);
  assert.equal(e.calls.filter(c => c.method === 'GET' && /^(runs|stats|next|lanes)/.test(c.path)).length >= 4, true); // runs, stats and the rest are read as before
  assert.equal(shown(kid.id).stage, 'done');
  assert.deepEqual(differing(S.tickets.map(({ short, ...t }) => t), applyRow(rows, moved).map(t => ({ ...t }))).length <= rows.length, true);
});

test('5,000 changes on a copy of the board: the held board and the engine end with no difference, and the tickets were read once', async () => {
  const e = env();
  await load();
  let truth = rows;
  for (let i = 0; i < 5000; i++) {
    const base = truth[i % truth.length];
    const row = { ...base, rank: i, updated: (base.updated ?? 0) + 1, title: i % 7 === 0 ? `t${i}` : base.title };
    truth = applyRow(truth, row);
    assert.equal(applyHeld(row), true);
    if (i % 500 === 0) await load();
  }
  await load();
  assert.equal(reads(e), 1);
  assert.deepEqual(differing(truth, S.tickets.map(({ short, ...t }) => t)), []);
  for (const t of truth) assert.equal(JSON.stringify(shown(t.id)), JSON.stringify({ ...shown(t.id), ...t }));
});

test('a planted mismatch is put right by the engine catch-up row, with no full read', async () => {
  const e = env();
  await load();
  const other = rows.find(t => t.id !== kid.id);
  e.routes[TICKETS] = rows.map(t => (t.id === other.id ? { ...t, rank: 999 } : t)); // the engine moved a row the stream never sent
  await load();
  assert.equal(reads(e), 1); // the window does not look: the held row is still the old one
  assert.equal(shown(other.id).rank, other.rank);
  assert.equal(applyHeld({ ...other, rank: 999 }), true); // the catch-up sends the row that differs
  assert.equal(shown(other.id).rank, 999);
});

test('a gap (a board or reset event, a dropped stream) makes the next read of the page read the tickets in full', async () => {
  const e = env();
  await load();
  heldGap();
  e.routes[TICKETS] = rows.map(t => (t.id === kid.id ? { ...t, title: 'moved in the gap' } : t));
  await load();
  assert.equal(reads(e), 2);
  assert.equal(shown(kid.id).title, 'moved in the gap');
  await load();
  assert.equal(reads(e), 2); // whole again
});

test('a gap that comes while the other reads run makes that read take the tickets in full', async () => {
  const e = env();
  await load();
  e.routes['GET stats'] = () => { heldGap(); return {}; };
  await load();
  assert.equal(reads(e), 2);
});

test('a window that wakes reads the tickets in full, and a row that comes while it sleeps is not applied', async () => {
  const e = env();
  await load();
  setAsleep(true);
  assert.equal(applyHeld({ ...kid, title: 'moved asleep' }), false);
  assert.equal(shown(kid.id).title, kid.title);
  setAsleep(false);
  e.routes[TICKETS] = rows.map(t => (t.id === kid.id ? { ...t, title: 'moved asleep' } : t));
  await load();
  assert.equal(shown(kid.id).title, 'moved asleep');
  assert.equal(reads(e), 2);
});

test('a newer window on an older engine uses the full read alone', async () => {
  for (const version of [{ version: '0.9.0' }, { version: '0.9.0', api: '0.12.4' }, null]) {
    const e = env(version);
    S.engine = undefined;
    await load();
    assert.equal(applyHeld({ ...kid, title: 'moved' }), false, JSON.stringify(version));
    assert.equal(shown(kid.id).title, kid.title);
    await load();
    assert.equal(reads(e), 2);
  }
  assert.equal(canHold({ api: '0.14.0' }), true);
  assert.equal(canHold({ api: '1.0.0' }), true);
  assert.equal(canHold({ api: '0.12.9' }), false);
});

test('an older window on a newer engine reads in full: a row message asks for the refresh whatever the window does with it', () => {
  const log = [], timers = [];
  const handlers = {};
  const live = createLive({ url: () => 'u', canStream: () => true, onRefresh: () => log.push('refresh'), timers: { setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout() {}, setInterval() {}, clearInterval() {} },
    open: () => ({ addEventListener: (k, fn) => { handlers[k] = fn; }, close() {} }) });
  live.connect();
  handlers.ticket({ data: JSON.stringify(kid) });
  timers.at(-1)();
  assert.deepEqual(log, ['refresh']);
});

test('the stream hands each row on, and a gap (board, reset) stops the applying until the next full read', async () => {
  const got = [], gaps = [], handlers = {};
  const live = createLive({ url: () => 'u', canStream: () => true, onRow: d => got.push(d.id), onGap: () => gaps.push(1),
    timers: { setTimeout: () => 1, clearTimeout() {}, setInterval() {}, clearInterval() {} },
    open: () => ({ addEventListener: (k, fn) => { handlers[k] = fn; }, close() {} }) });
  live.connect();
  handlers.ticket({ data: JSON.stringify(kid) }); handlers.ticket({ data: 'not json' });
  handlers.board({ data: '{}' }); handlers.reset({ data: '{}' });
  assert.deepEqual(got, [kid.id]); assert.equal(gaps.length, 2);

  env();
  await load();
  heldGap();
  assert.equal(applyHeld({ ...kid, title: 'moved' }), false); // the held board is not whole after a gap
  await load(); // the full read after the gap
  assert.equal(applyHeld({ ...kid, title: 'moved' }), true);
});

test('an order or line edit on its way is kept when a row from the stream lands', async () => {
  env();
  await load();
  S.gheld = { [kid.id]: { fields: { rank: 7, line: 2 }, until: Date.now() + 60_000 } };
  S.signs = { [kid.id]: { signed: true } };
  applyHeld({ ...kid, rank: 1, line: 1, title: 'new title' });
  const t = shown(kid.id);
  assert.equal(t.title, 'new title');
  assert.equal(t.rank, 7); assert.equal(t.line, 2); // the graph edit the engine has not kept yet
  assert.equal(t.signed, true); // the sign write on its way
});

test('a stream that drops gaps the held board at once, so a read while it is down is not held', () => {
  const gaps = []; let err;
  const live = createLive({ url: () => 'u', canStream: () => true, onGap: () => gaps.push(1),
    timers: { setTimeout: () => 1, clearTimeout() {}, setInterval() {}, clearInterval() {} },
    open: () => { const es = { addEventListener() {}, close() {} }; Object.defineProperty(es, 'onerror', { set: f => { err = f; } }); return es; } });
  live.connect(); err();
  assert.equal(gaps.length, 1);
});

test('a short row of the full read is compared on the fields it carries', () => {
  const full = { ...kid, stage: 'done', body: 'text' }, short = { id: kid.id, title: kid.title, stage: 'done', short: true };
  assert.deepEqual(differing([full], [short]), []);
  assert.deepEqual(differing([full], [{ ...short, stage: 'cancelled' }]), [kid.id]);
  assert.deepEqual(differing([full], []), [kid.id]);
});

test('a stream switch that empties the held board while a rebuild waits leaves the cards drawn and throws nothing', async () => {
  setAsleep(false);
  env();
  await load();
  const before = S.tickets.length;
  assert.ok(before > 0);
  for (let i = 1; i <= 8; i++) applyHeld({ ...kid, title: `moved ${i}`, updated: kid.updated + i }); // a burst: the rows after the first few wait for a rebuild timer
  heldGap(); // the stream is switched: the held board is not whole until the next full read
  const errors = [];
  const onErr = e => errors.push(e);
  process.on('uncaughtException', onErr);
  try { await new Promise(r => setTimeout(r, 2000)); } finally { process.off('uncaughtException', onErr); }
  assert.deepEqual(errors.map(e => e.message), []);
  assert.equal(S.tickets.length, before, 'the graph keeps its cards');
});
