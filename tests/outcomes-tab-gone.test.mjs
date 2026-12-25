// There is no Outcomes tab: every old address of that page opens the same thing in the graph's pane.
import test from 'node:test';
import assert from 'node:assert/strict';
import { S } from '../web/core/store.js';
import { applyRoute } from '../web/ctl/nav.js';
import { load } from '../web/ctl/load.js';
import { tabsHtml } from '../web/views/status.js';
import { makeEnv, engineRoutes, T } from './fe-env.mjs';

const tickets = [T('P', null, 'running'), T('P-1', 'P', 'ready')];

test('the bar holds Home, Graph and Learning, and Needs you sits under Graph', () => {
  const labels = [...tabsHtml('home', 0, {}).matchAll(/>([A-Za-z]+)<\/a>/g)].map(m => m[1]);
  assert.deepEqual(labels, ['Home', 'Graph', 'Learning']);
  assert.match(tabsHtml('needs', 1, {}), /aria-current="page">Graph</);
});

test('an old Outcomes address opens the pane on the graph, before and after the first read', async () => {
  const env = makeEnv(engineRoutes({ tickets }));
  env.loc.hash = '#/outcomes/P'; applyRoute();
  assert.equal(env.loc.hash, '#/graph/~/P', 'at once, with nothing read yet');
  await load();
  for (const [from, to, tab] of [['#/outcomes/P/activity', '#/graph/~/P', 'activity'], ['#/outcomes/P/tickets/P-1', '#/graph/~/P-1', 'tickets'], ['#/outcomes', '#/graph', null], ['#/ticket/P-1', '#/graph/~/P-1', 'tickets']]) {
    env.loc.hash = from; applyRoute();
    assert.equal(env.loc.hash, to, from);
    assert.equal(S.r.view, 'graph', from);
    if (tab) assert.equal(S.gtab, tab, from);
  }
});
