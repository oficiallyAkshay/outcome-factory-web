// The replay of a day against the held board (scripts/window-replay.mjs): over 5,000 changes with a dropped link, a restart and an update
// in it, no read differs; a change the stream never sent (a planted one) is caught.
import test from 'node:test';
import assert from 'node:assert/strict';
import { replay } from '../scripts/window-replay.mjs';
import board from './fixtures/window-board.json' with { type: 'json' };

const start = board.tickets;
// A seeded day: each change moves one row; a read comes every 7 changes; the link drops, the engine restarts and the window updates at set points.
function day(n) {
  let s = 7; const rnd = k => { s = (s * 1103515245 + 12345) % 2147483648; return s % k; };
  const events = [], rows = new Map(start.map(t => [t.id, t]));
  const stages = ['todo', 'running', 'review', 'done'];
  const move = () => { const t = start[rnd(start.length)]; const row = { ...rows.get(t.id), stage: stages[rnd(4)], updated: (rows.get(t.id).updated ?? 0) + 1 }; rows.set(t.id, row); return row; };
  let down = false;
  for (let i = 1; i <= n; i++) {
    const row = move();
    events.push({ type: down ? 'lost' : 'row', row });
    if (i === 1000) { down = true; events.push({ type: 'down' }); }
    if (i === 1200) { down = false; events.push({ type: 'up' }); }
    if (i === 2500) events.push({ type: 'restart' });
    if (i === 3500) events.push({ type: 'update' });
    if (i % 7 === 0) events.push({ type: 'read', during: i % 21 === 0 ? [move()] : [] });
    if (i % 7 === 1) events.push({ type: 'read' });
  }
  return events;
}

test('a day of 5,000 changes with a dropped link, a restart and an update has no difference', () => {
  const r = replay({ start, events: day(6500) });
  assert.ok(r.changes >= 5000, `changes ${r.changes}`);
  assert.ok(r.checks > 100);
  assert.equal(r.differences, 0, JSON.stringify(r.first));
});

test('a change the stream never sent, with no gap after, is counted and named', () => {
  const events = day(300); events.splice(50, 0, { type: 'lost', row: { ...start[0], title: 'moved quietly' } }, { type: 'read' });
  const r = replay({ start, events });
  assert.ok(r.differences > 0);
  assert.deepEqual(r.first.ids, [start[0].id]);
});
