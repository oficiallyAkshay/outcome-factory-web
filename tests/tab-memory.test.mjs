import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rememberRoute, tabRoute, topTab, parseHash } from '../web/model/route.js';
import { loadTabRoutes, saveTabRoutes } from '../web/core/persist.js';
import { tabsHtml } from '../web/views/status.js';

const hrefOf = (html, label) => html.match(new RegExp(`<a href="([^"]*)"[^>]*>${label}</a>`))?.[1];
const store = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test('Graph with the open-source workstream, then Learning, then Graph lands back in open-source', () => {
  let map = {};
  map = rememberRoute(map, '#/graph/@open-source/OSS-1');
  map = rememberRoute(map, '#/learning');
  const bar = tabsHtml('learning', 0, map);
  assert.equal(hrefOf(bar, 'Graph'), '#/graph/@open-source/OSS-1', 'the Graph tab goes back to the workstream and the picked outcome');
  assert.equal(hrefOf(bar, 'Outcomes'), undefined, 'there is no Outcomes tab');
  assert.equal(parseHash(hrefOf(bar, 'Graph')).ws, 'open-source');
});

test('each top tab keeps its own last page; a tab never seen goes to its default', () => {
  assert.equal(hrefOf(tabsHtml('home', 0, {}), 'Graph'), '#/graph');
  assert.equal(hrefOf(tabsHtml('home', 0, {}), 'Learning'), '#/learning');
  assert.equal(topTab('needs'), 'outcomes', 'the Needs page belongs to the Outcomes tab');
  assert.equal(topTab('setup'), null);
  assert.deepEqual(rememberRoute({ graph: '#/graph' }, '#/setup'), { graph: '#/graph' }, 'Settings is no tab: nothing changes');
  assert.equal(tabRoute({ graph: '#/learning' }, 'graph', '#/graph'), '#/graph', 'an address of another tab is not kept for this one');
});

test('a fresh start restores every tab page, from session storage or local storage', () => {
  const ss = store(), ls = store();
  saveTabRoutes({ graph: '#/graph/@open-source/OSS-1', learning: '#/learning' }, [ls]);
  assert.equal(loadTabRoutes([ss, ls]).graph, '#/graph/@open-source/OSS-1', 'the webview kept only local storage');
  saveTabRoutes({ graph: '#/graph/@x' }, [ss]);
  assert.equal(loadTabRoutes([ss, ls]).graph, '#/graph/@x', 'session storage is newer');
  assert.equal(loadTabRoutes([ss, ls]).learning, '#/learning');
  // The page remembers each tab's route when the address changes and passes them to the tab bar: ctl-nav.test.mjs.
});
