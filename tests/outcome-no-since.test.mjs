// An outcome's page has no "Since you looked" section and its Activity tab carries no count; the Activity tab still lists finished and failed work.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { outcomes } from '../web/model/outcomes.js';
import { headHtml, overviewHtml } from '../web/views/outcome.js';
import { outcomeActivityHtml } from '../web/views/runs.js';

const now = new Date(2026, 5, 15, 12, 0, 0).getTime(), H = 36e5, M = 6e4;
const R = (id, state, ago, took) => ({ id, ticket: 'P-1', job: 'build', lane: 'a', state, started: now - ago, ended: now - ago + took, owner: null });
const rows = [{ id: 'P', title: 'Outcome', stage: 'ready', body: 'Done when\n- a\n', updated: 1 }, { id: 'P-1', parent: 'P', stage: 'done', title: 'One', body: '', updated: 1 }];
const runs = [R('P-1#1', 'done', 2 * H, 10 * M), R('P-1#2', 'failed', H, 4 * M), R('P-1#3', 'done', 3 * H, 5 * M)];
const [o] = outcomes(rows, { now, runs }).filter(x => x.id === 'P');
const detail = { 'P-1': { entries: [{ kind: 'note', at: now - H, body: { text: 'Shipped the thing' } }] } };

test('the Overview tab has no Since you looked section, in the full page and in the graph pane, with events newer than any visit', () => {
  for (const side of [false, true]) {
    const h = overviewHtml(o, { detail, runs, now, side, byOut: { P: o } });
    assert.doesNotMatch(h, /Since you looked/);
    assert.doesNotMatch(h, /class="it2"/);
  }
});

test('the Activity tab shows no number, with runs behind it, in the full page and in the graph pane', () => {
  for (const side of [false, true]) {
    const h = headHtml(o, 'activity', { side, now, byOut: { P: o } });
    assert.match(h, /Activity<\/a>/, 'the tab stays');
    assert.doesNotMatch(h, /Activity<span>/);
  }
});

test('the Activity tab still lists finished and failed work', () => {
  const kid = { id: 'P-1', title: 'One', stage: 'done' };
  const h = outcomeActivityHtml({ id: 'P', title: 'Outcome', kids: [kid] }, { details: detail, runs, now, byId: { 'P-1': kid } });
  assert.match(h, /Done, last 24 hours/);
  assert.match(h, /Failed runs/);
});

test('no code or doc keeps the saved visit times', () => {
  for (const f of ['../web/core/persist.js', '../web/core/store.js', '../web/ctl/nav.js', '../web/app.js', '../web/views/outcome.js', '../docs/reference.md']) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /seenAt|markSeen|pruneSeen|SINCE_KINDS|sinceSection|Since you looked|of\.seen/i, f);
  }
});
