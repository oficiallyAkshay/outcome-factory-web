// The turning light on a proof line's mark shows while the engine reads that line, whatever the line's state: the engine reads met
// and not met lines on their own clock too. A locked line shows none; only a waiting line shows its turn in line (the grey ring).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ringOf, markHtml } from '../web/ui/marks.js';
import { panelModel } from '../web/model/step-panel.js';

const T = Date.UTC(2026, 11, 20, 14);
const RUN = { kind: 'running', at: T, phase: 'running', started: T + 9000 };
const QUEUED = { kind: 'running', at: T, phase: 'queued' };
const HELD = { kind: 'running', at: T, phase: 'held', holds: 'waits: no free slot' };
const CLOCK = { kind: 'clock', at: T + 36e5 };
const spec = { target: { comparison: '=', number: 0, unit: 'count' }, window: null, trigger: { type: 'clock', every: 5, unit: 'minutes' }, source: { type: 'web-page', url: 'https://example.com/n.json' }, readOn: 'anywhere' };
const line = (proof, next) => ({ text: 'No file uses the old name', proof, met: proof === 'met', cells: [], card: { spec, next, checkIns: [], edits: [] } });

test('the card list mark turns while a read runs, in every state but locked', () => {
  for (const s of ['met', 'not met', 'waiting', 'unread']) assert.equal(ringOf(line(s, RUN)), 'run', s);
  assert.equal(ringOf(line('locked', RUN)), null);
  assert.match(markHtml(line('met', RUN)), /class="oc-fp run fp-ok".*lx-ring/);
  assert.doesNotMatch(markHtml(line('locked', RUN)), /lx-ring/);
});

test('queued and held keep their look: the grey ring on a waiting line only', () => {
  assert.deepEqual([ringOf(line('waiting', QUEUED)), ringOf(line('waiting', HELD))], ['queue', 'queue']);
  for (const s of ['met', 'not met', 'locked']) assert.deepEqual([ringOf(line(s, QUEUED)), ringOf(line(s, HELD))], [null, null], s);
  for (const s of ['met', 'not met', 'waiting', 'locked']) assert.equal(ringOf(line(s, CLOCK)), null, s);
});

test('the step panel mark turns while a read runs on a met line, and its words stay', () => {
  const met = panelModel(line('met', RUN));
  assert.deepEqual([met.mark, met.ring, met.act.mode], ['met', 'run', 'none']);
  assert.equal(panelModel(line('not met', RUN)).ring, 'run');
  assert.equal(panelModel(line('waiting', RUN)).ring, 'run');
  assert.equal(panelModel(line('locked', RUN)).ring, null);
  assert.deepEqual([panelModel(line('met', QUEUED)).ring, panelModel(line('met', HELD)).ring, panelModel(line('met', CLOCK)).ring], [null, null, null]);
  assert.equal(panelModel(line('waiting', QUEUED)).ring, 'queue');
});
