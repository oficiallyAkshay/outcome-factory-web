// The workstream graph counts open outcomes, as the workstream picker does. The graph header shows no line on what runs (its header holds only the picker and the pause).
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitStreams } from '../web/model/graph-data.js';
import { graphHtml } from '../web/views/graph-chrome.js';

const lanes = { key: 'repo', lanes: [{ id: 'of', values: ['of'], slots: 3 }, { id: 'web', values: ['web'], slots: 1 }] };
const node = (id, stage) => ({ id: `o:${id}`, key: id, kind: 'outcome', title: id, stage, lane: 'of', asks: stage === 'waiting' ? 1 : 0, live: [] });
const nodes = [node('A', 'running'), node('B', 'running'), node('C', 'open'), node('D', 'done'), node('E', 'open')];
const links = [{ source: 'o:B', target: 'o:C', kind: 'blocks' }, { source: 'o:D', target: 'o:E', kind: 'blocks' }];

test('three queued, two running, one waiting on another: the count agrees with Home, and the header shows no line', () => {
  const data = splitStreams(nodes, links, lanes, 'of');
  const s = data.streams.find(x => x.id === 'of');
  assert.deepEqual({ open: s.open, running: s.running, waits: s.waits }, { open: 4, running: 2, waits: 1 }, 'a wait on a finished outcome is no wait');
  const h = graphHtml({ ...data, streams: [...data.streams, { id: 'web', n: 1, open: 1 }] }, { ws: 'of' });
  assert.doesNotMatch(h, /class="wn"/, 'the workstream list counts questions, not outcomes');
  assert.doesNotMatch(h, /gflow|outcomes running|waits on another/);
});

test('a question on a scheduled audit\'s ticket counts in its workstream row, as on its card, and leaves once answered', async () => {
  const { graphData } = await import('../web/model/graph-data.js');
  const { outcomes } = await import('../web/model/outcomes.js');
  const { splitWaits } = await import('../web/model/questions.js');
  // The scheduled audit (an outcome) holds this week's audit (an outcome folded into it), whose findings ticket asks you.
  const tickets = (stage, asking) => splitWaits([
    { id: 'S', title: 'The engine is audited on a schedule', stage: 'ready', lane: 'audits', job: 'review' },
    { id: 'W', title: 'Engine: audit and fix, week of 7 December', parent: 'S', stage: 'ready', lane: 'audits', job: 'review' },
    { id: 'W-1', title: 'Pick the findings', parent: 'W', stage, lane: 'audits', roles: ['audit-pick'] },
    { id: 'W-2', title: 'Fix', parent: 'W', stage: 'ready', lane: 'audits' },
  ], {}, asking);
  const lanes = { key: 'repo', lanes: [{ id: 'audits', values: [] }, { id: 'of', values: ['of'] }] };
  const row = (stage, asking) => {
    const g = graphData(outcomes(tickets(stage, asking)), { lanes, ws: 'audits', ctx: { asking, reading: new Map(), paused: false } });
    const cards = g.nodes.filter(n => n.kind === 'outcome').reduce((a, n) => a + n.card.asks, 0);
    return { list: g.streams.find(x => x.id === 'audits').questions, cards };
  };
  assert.deepEqual(row('waiting', new Set(['W-1'])), { list: 1, cards: 1 }, 'the row shows the question its card shows');
  assert.deepEqual(row('running', new Set()), { list: 0, cards: 0 }, 'answered: no number');
});
