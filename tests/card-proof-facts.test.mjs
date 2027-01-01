process.env.TZ = 'America/New_York'; // the reader's own zone in these tests
// The step panel says how often a proof is checked, what it needs, since when it is good and when it is met if it stays good, the next
// check, and when the count started again and why. Times are Eastern, the one zone of the panel.
// Live shape: tests/fixtures/typed-proof-live.json (typedView of GET /api/tickets/:id). The engine's own answer drives every time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stepPanelHtml } from '../web/card/step-panel.js';
import { notes, text } from './helpers/panel.mjs';

const LIVE = JSON.parse(readFileSync(new URL('./fixtures/typed-proof-live.json', import.meta.url), 'utf8'));
const W = LIVE.waiting, hours = { count: 2, unit: 'hours' };
const panel = (spec, tp = W, extra = {}, proof = 'waiting') => stepPanelHtml({ text: 'x', proof, cells: [], card: { spec, checkIns: tp.checkIns, edits: tp.edits, reason: tp.reason, next: null, waitsFor: 0, needs: [], unlocks: [], what: '', ...extra } }, { tab: 'proof' });

test('a repeating proof says every 5 minutes, must hold 2 hours, good since, met at, and the next check', () => {
  const sp = { ...W.proof, trigger: { type: 'clock', every: 5, unit: 'minutes' }, window: hours }, at = Date.UTC(2026, 11, 19, 15, 3);
  const h = panel(sp, { ...W, reason: 'held since 2026-12-19 14:58', checkIns: [], edits: [] }, { next: { kind: 'clock', at } });
  assert.match(text(h), /Every 5m/);
  assert.deepEqual(notes(h).filter(n => !n.startsWith('Waits')), ['Must hold for 2 hours', 'Good since Dec 19, 9:58 AM', 'Met if it stays good • Dec 19, 11:58 AM']);
  assert.ok(h.includes(`data-since="${at}" data-mode="soon"`), 'the next check counts down to the engine time');
});

test('a daily proof says once a day at the engine UTC time in Eastern; an event proof says when', () => {
  const daily = panel({ ...W.proof, window: null, trigger: { type: 'clock', at: '13:00' } }, W, { next: { kind: 'daily', at: Date.UTC(2026, 11, 20, 13) } });
  assert.match(text(daily), /Daily at 8:00 AM/);
  assert.match(daily, /data-mode="soon"/);
  const ev = panel({ ...W.proof, window: null, trigger: { type: 'event', event: 'pr-merged' } }, W, { next: { kind: 'event', event: 'pr-merged' } });
  assert.match(text(ev), /When a pull request merges/);
  assert.doesNotMatch(ev, /data-mode="soon"/);
});

test('a met proof says nothing of a next check; a changed proof and a restarted count say so and why', () => {
  const met = panel(LIVE.met.proof, LIVE.met, {}, 'met');
  assert.doesNotMatch(text(met), /Good since|Must hold|Next in|Count started/);
  const ed = { by: 'owner', at: Date.UTC(2026, 11, 19, 14), changes: [{ field: 'window', from: null, to: hours }] };
  const h = panel({ ...W.proof, window: hours }, { ...W, checkIns: [], edits: [ed], reason: null });
  assert.ok(notes(h).includes('Count started again: the proof was changed • Dec 19, 9:00 AM'), notes(h).join('|'));
  assert.ok(notes(panel(W.proof, { ...W, edits: [], reason: 'restarted: the source was unlocked' })).includes('Count started again: restarted: the source was unlocked'));
  assert.match(text(panel({ ...W.proof, trigger: { type: 'event', event: 'run-ended' }, window: null })), /When a run ends/);
});

test('a locked step carries none of the check facts', () => {
  const h = panel(W.proof, W, { waitsFor: 2 }, 'locked');
  assert.doesNotMatch(text(h), /Checked|Daily|Next in|Good since/);
});

test('the next check reads as its exact time, not a countdown', async () => {
  const { timeText } = await import('../web/ui/time.js');
  const now = new Date(2027, 0, 1, 16, 10).getTime(), at = new Date(2027, 0, 1, 22, 10).getTime();
  assert.match(timeText(at, 'soon', now), /^Next check 10:10\sPM$/);
  assert.equal(timeText(now - 1, 'soon', now), 'Due now');
});
