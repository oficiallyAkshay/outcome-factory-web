// Closed tickets read as short rows when the light switch is on; one that is opened shows its full text. Off, nothing changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, T, engineRoutes } from './fe-env.mjs';
import { S } from '../web/core/store.js';
import { load, withFullText, readFound, loadDetails, fillShort } from '../web/ctl/load.js';

const full = { ...T('T-1', 'O-9', 'done'), body: 'the whole text', lines: [{ line: 1, title: 'a line', met: true }], pr: 'https://example.test/pull/1' };
const short = { id: 'T-1', title: full.title, stage: 'done', parent: 'O-9', short: true };

test('the switch is off by default and the full read asks for every row whole', async () => {
  const env = makeEnv(engineRoutes({ tickets: [] }));
  env.routes['GET tickets?limit=500&offset=0'] = [full];
  env.routes['GET tickets?limit=500&offset=0&closed=short'] = [short];
  S.tickets = null;
  await load();
  assert.equal(S.lightRows, false);
  // a start with no saved board reads light first and the history in full after the draw (graph-opens-real.test.mjs); the switch stays off
  await new Promise(r => setTimeout(r, 30));
  assert.ok(env.calls.some(c => c.path === 'tickets?limit=500&offset=0'), 'the history is read whole');
  assert.equal(S.lightRows, false);
});

test('with the switch on, closed rows come short and an opened ticket is read in full again', async () => {
  const env = makeEnv(engineRoutes({ tickets: [] }));
  S.lightRows = true;
  env.routes['GET tickets?limit=500&offset=0&closed=short'] = [short];
  env.routes['GET tickets/T-1'] = full;
  await load();
  assert.equal(S.tickets[0].short, true);
  assert.equal(S.tickets[0].body, undefined);
  env.setRoute({ view: 'graph', ticket: 'T-1' }); // opened
  await loadDetails();
  assert.equal(S.tickets[0].short, undefined);
  assert.equal(S.tickets[0].body, 'the whole text');
  assert.equal(S.tickets[0].lines.length, 1); // Done-when lines and the pull request show again
  assert.equal(S.tickets[0].pr, full.pr);
});

test('a short row whose read failed stays short; a whole row is untouched', () => {
  assert.deepEqual(withFullText([short], { 'T-1': { id: 'T-1', error: 'x' } }), [short]);
  assert.deepEqual(withFullText([full], { 'T-1': { ...full, body: 'other' } }), [full]);
  Object.assign(S, { tickets: [short], detail: { 'T-1': { id: 'T-1', error: 'x' } } });
  assert.equal(fillShort(), false); // nothing to redraw
});

test('a short row read whole keeps the list form of its lines: no reason, parents or lock', () => {
  const read = { ...full, lines: [{ line: 1, text: 'a', state: 'open', reason: { code: 'not-filed' }, parents: [], locked: true, waitsFor: 0, nextCheck: 5 }] };
  assert.deepEqual(withFullText([short], { 'T-1': read })[0].lines, [{ line: 1, text: 'a', state: 'open' }]);
});

// A kid of an outcome: a closed ticket no run works on, with a picture and a pull request in its text.
const pic = { ...T('T-2', 'O-1', 'done'), body: 'Done.\n![shot](https://example.test/a.png)\nhttps://github.com/acme/web/pull/7', lane: 'main', repo: 'web' };
const outcome = { ...T('O-1', null, 'done', { intent: 'outcome' }), body: 'Done when\n- [x] It holds\n' };
const shortOf = t => ({ id: t.id, title: t.title, stage: t.stage, intent: t.intent, parent: t.parent, updated: t.updated, short: true });

test('an opened closed ticket is read whole, and the page works from the whole ticket at once', async () => {
  const env = makeEnv(engineRoutes({ details: { 'T-2': pic, 'O-1': outcome } }));
  env.routes['GET tickets?limit=500&offset=0'] = [shortOf(outcome), shortOf(pic)];
  await load();
  env.setRoute({ view: 'graph', ticket: 'T-2' });
  await loadDetails();
  const t = S.tv.find(x => x.id === 'T-2');
  assert.equal(t.short, undefined);
  assert.equal(t.body, pic.body); // its picture and pull request are in the text the page draws from
  assert.equal(t.lane, 'main');
});

test('a closed outcome sent short is read whole, so its Done-when lines still show', async () => {
  const env = makeEnv(engineRoutes({ details: { 'O-1': outcome } }));
  env.routes['GET tickets?limit=500&offset=0'] = [shortOf(outcome)];
  await load();
  const o = S.outs.find(x => x.id === 'O-1');
  assert.equal(o.lines.length, 1);
  assert.equal(o.met, 1);
});

test('searching reads the short rows that match whole; others stay short', async () => {
  const other = T('T-3', 'O-1', 'done', { title: 'Something else' });
  const env = makeEnv(engineRoutes({ details: { 'T-2': pic, 'T-3': other, 'O-1': outcome } }));
  env.routes['GET tickets?limit=500&offset=0'] = [shortOf(outcome), shortOf(pic), shortOf(other)];
  await load();
  await readFound(''); await readFound('nothing like it');
  assert.ok(!env.calls.some(c => /^tickets\/T-/.test(c.path)), 'an empty or unmatched search reads nothing');
  await readFound('t-2');
  assert.equal(S.tv.find(x => x.id === 'T-2').body, pic.body);
  assert.equal(S.tv.find(x => x.id === 'T-3').short, true);
  assert.ok(!env.calls.some(c => c.path === 'tickets/T-3'));
});

// A board with many closed outcomes: none is left short, so each card keeps its Done-when lines and its met count.
test('every closed outcome sent short is read whole, past 100 of them, and a closed ticket that heads others too', async () => {
  const heads = Array.from({ length: 130 }, (_, i) => ({ ...T(`O-${i}`, null, 'done'), body: 'Done when\n- [x] It holds\n- [ ] And more\n' }));
  const nested = { ...T('N-1', 'O-0', 'done'), body: 'Done when\n- [x] A\n- [x] B\n' };
  const kid = T('N-2', 'N-1', 'done');
  const env = makeEnv(engineRoutes({ details: Object.fromEntries([...heads, nested, kid].map(t => [t.id, t])) }));
  env.routes['GET tickets?limit=500&offset=0'] = [...heads, nested, kid].map(shortOf);
  await load();
  await loadDetails();
  assert.ok(!S.tickets.some(t => t.id.startsWith('O-') && t.short), 'no closed outcome is left short');
  assert.equal(S.outs.find(o => o.id === 'O-129').lines.length, 2);
  assert.equal(S.outs.find(o => o.id === 'N-1').met, 2, 'a closed ticket with tickets under it keeps its lines');
});

// An outcome with more than 40 closed tickets: each is read whole, so its lines and its reason show the same as in the full window.
test('every short ticket of the outcome in view is read whole, past the first 40', async () => {
  const outcome2 = { ...T('O-1', null, 'ready', { intent: 'outcome' }), body: 'Done when\n- [ ] It holds\n' };
  const kids = Array.from({ length: 60 }, (_, i) => ({ ...T(`K-${i}`, 'O-1', 'done'), body: `text ${i}`, explain: `reason ${i}`, lines: [{ line: 1, met: true, title: 'a line' }] }));
  const env = makeEnv(engineRoutes({ details: Object.fromEntries([outcome2, ...kids].map(t => [t.id, t])) }));
  env.routes['GET tickets?limit=500&offset=0'] = [outcome2, ...kids.map(shortOf)];
  await load();
  env.setRoute({ view: 'outcomes', id: 'O-1' });
  await loadDetails();
  assert.ok(!S.tickets.some(t => t.short), 'none of the 60 is left short');
  assert.equal(S.tickets.find(t => t.id === 'K-59').explain, 'reason 59');
  assert.equal(S.tickets.find(t => t.id === 'K-59').lines.length, 1);
});

// The burndown counts a ticket in from its first history entry, so an outcome of more than 40 tickets reads every ticket's history in both windows.
test('the outcome in view reads the history of every ticket, whole rows too, past the first 40', async () => {
  const outcome3 = { ...T('O-1', null, 'ready', { intent: 'outcome' }), body: 'Done when\n- [ ] It holds\n' };
  const kids = Array.from({ length: 60 }, (_, i) => T(`K-${i}`, 'O-1', 'done'));
  const env = makeEnv(engineRoutes({ details: Object.fromEntries([outcome3, ...kids].map(t => [t.id, t])) }));
  S.lightRows = false;
  env.routes['GET tickets?limit=500&offset=0'] = [outcome3, ...kids];
  await load();
  env.setRoute({ view: 'outcomes', id: 'O-1' });
  await loadDetails();
  for (const k of kids) assert.ok(S.detail[k.id], `${k.id} was read`);
});

// The strip of an outcome draws the tickets of the outcomes under it too, in plan order (rank, waits), which a short row does not hold.
test('the outcome in view reads the tickets of the outcomes under it', async () => {
  const head = { ...T('O-1', null, 'ready', { intent: 'outcome' }), body: 'Done when\n- [ ] It holds\n' };
  const mid = { ...T('O-2', 'O-1', 'done', { intent: 'outcome' }), body: 'Done when\n- [x] It holds\n' };
  const kids = Array.from({ length: 3 }, (_, i) => T(`K-${i}`, 'O-2', 'done'));
  const all = [head, mid, ...kids];
  const env = makeEnv(engineRoutes({ details: Object.fromEntries(all.map(t => [t.id, t])) }));
  S.lightRows = false;
  env.routes['GET tickets?limit=500&offset=0'] = all;
  await load();
  env.setRoute({ view: 'outcomes', id: 'O-1' });
  await loadDetails();
  for (const k of kids) assert.ok(S.detail[k.id], `${k.id} was read`);
});

test('a line the list sends with its typed proof takes its reason from the ticket read, whichever came first', async () => {
  const { withLineReads } = await import('../web/model/tickets.js');
  const proof = { target: 1 }, row = { ...T('O-1', null, 'open'), lines: [{ line: 1, text: 'a', typedProof: { proof } }] };
  const read = { id: 'O-1', lines: [{ line: 1, text: 'a', typedProof: { proof }, reason: { code: 'not-filed' } }] };
  assert.equal(withLineReads([row], { 'O-1': read })[0].lines[0].reason.code, 'not-filed');
  assert.equal(withLineReads([row], {})[0].lines[0].reason, undefined);
});

// The window keeps the newest 300 ticket reads. A closed outcome filled from its own read is no longer short, so it was not among the wanted ones
// and its read was dropped past 300: the next load found it short and read it again (live 2026-12-30: 1,256 reads of 785 tickets in 55 seconds).
test('a board of more closed outcomes than the window keeps reads reads each of them once', async () => {
  const heads = Array.from({ length: 420 }, (_, i) => ({ ...T(`O-${i}`, null, 'done', { intent: 'outcome' }), body: 'Done when\n- [x] It holds\n', lane: 'main', rank: i }));
  const env = makeEnv(engineRoutes({ details: Object.fromEntries(heads.map(t => [t.id, { ...t, entries: [] }])) }));
  const rows = heads.map(shortOf);
  env.routes['GET tickets?limit=500&offset=0'] = rows; env.routes['GET tickets?limit=500&offset=0&closed=short'] = rows;
  Object.assign(S, { tickets: null, detail: {}, detailAt: {}, lightRows: true });
  const reads = () => env.calls.filter(c => /^tickets\/[^/?]+$/.test(c.path)).length;
  await load();
  assert.equal(reads(), 420, 'each closed outcome is read once');
  await loadDetails(); await load(); await loadDetails(); await load();
  assert.equal(reads(), 420, 'and none again');
  assert.ok(!S.tickets.some(t => t.short), 'every card keeps its lines');
  env.routes['GET tickets?limit=500&offset=0&closed=short'] = rows.map(t => (t.id === 'O-1' ? { ...t, updated: (t.updated ?? 0) + 1 } : t));
  await load();
  assert.equal(reads(), 421, 'a row that changed is read again');
  S.lightRows = false;
});
