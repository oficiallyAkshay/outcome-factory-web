import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveRoute, go, replace, here, still, onRoute, keepRoute, restore, settleRoute } from '../web/core/router.js';
import { S } from '../web/core/store.js';
import { outcomes } from '../web/model/outcomes.js';
import { parseHash, makeHash } from '../web/model/route.js';
import { saveRoute, loadRoute, getJson, KEYS } from '../web/core/persist.js';
import { makeEnv, keepOutcomesPage, T } from './fe-env.mjs';

keepOutcomesPage(); // these cover the Outcomes page itself, which only the tour still shows

const outs = outcomes([T('P', null, 'running'), T('P-1', 'P', 'ready'), T('P-2', 'P', 'done'), T('Q', null, 'done'), T('Q-1', 'Q', 'done')], { now: 5 });
const route = hash => parseHash(hash);

test('outcomes with none open goes to the first outcome not yet reached, else the first', () => {
  assert.equal(makeHash(resolveRoute(route('#/outcomes'), { outs })), '#/outcomes/P');
  const reached = outs.map(o => ({ ...o, reached: true }));
  assert.equal(makeHash(resolveRoute(route('#/outcomes'), { outs: reached })), '#/outcomes/P');
  const lateFirst = [outs[1], outs[0]].map((o, i) => ({ ...o, reached: i === 0 }));
  assert.equal(makeHash(resolveRoute(route('#/outcomes'), { outs: lateFirst })), `#/outcomes/${lateFirst[1].id}`);
  assert.equal(makeHash(resolveRoute(route('#/outcomes/Q/tickets'), { outs })), '#/outcomes/Q/tickets', 'an open outcome stays');
  assert.equal(makeHash(resolveRoute(route('#/outcomes'), { outs: [] })), '#/outcomes', 'nothing to open yet');
  assert.equal(makeHash(resolveRoute(route('#/outcomes'), { outs: null })), '#/outcomes', 'not loaded yet');
});

test('a ticket that belongs to an outcome opens on that outcome\'s Tickets tab; one with none keeps its own page', () => {
  assert.equal(makeHash(resolveRoute(route('#/ticket/P-1'), { outs })), '#/outcomes/P/tickets/P-1');
  assert.equal(makeHash(resolveRoute(route('#/ticket/LOOSE-1'), { outs })), '#/ticket/LOOSE-1');
  assert.equal(makeHash(resolveRoute(route('#/ticket/P-1'), { outs: null })), '#/ticket/P-1');
});

test('needs with no ticket goes to the oldest question; with none it stays', () => {
  const asks = [{ t: { id: 'P-1' } }, { t: { id: 'Q-1' } }];
  assert.equal(makeHash(resolveRoute(route('#/needs'), { outs, asks })), '#/needs/P-1');
  assert.equal(makeHash(resolveRoute(route('#/needs'), { outs, asks: () => asks })), '#/needs/P-1', 'a function is called only when needed');
  assert.equal(makeHash(resolveRoute(route('#/needs'), { outs, asks: [] })), '#/needs');
  assert.equal(makeHash(resolveRoute(route('#/needs/Q-1'), { outs, asks })), '#/needs/Q-1');
  let called = 0;
  resolveRoute(route('#/graph'), { outs, asks: () => { called++; return []; } });
  assert.equal(called, 0);
});

test('every redirect is settled in one call, and resolving again changes nothing', () => {
  const r = resolveRoute(route('#/outcomes'), { outs });
  assert.equal(resolveRoute(r, { outs }), r);
  for (const h of ['#/', '#/graph/@ws/P/P-1', '#/learning', '#/setup', '#/new']) assert.equal(resolveRoute(route(h), { outs }).view, route(h).view);
});

test('go pushes a new entry only when the address changes, then tells the one listener; replace swaps the entry', () => {
  const env = makeEnv(); env.setRoute({ view: 'outcomes', id: 'P', tab: 'overview' }, '#/outcomes/P');
  let told = 0; onRoute(() => told++);
  go({ tab: 'tickets', ticket: 'P-1' });
  assert.deepEqual(env.hist.pushed, ['#/outcomes/P/tickets/P-1']);
  assert.equal(told, 1);
  go({ tab: 'tickets', ticket: 'P-1' });
  assert.equal(env.hist.pushed.length, 1, 'the same address is not pushed twice');
  assert.equal(told, 2, 'but the listener still hears it');
  S.r = parseHash(env.loc.hash);
  replace({ ticket: 'P-2' });
  assert.deepEqual(env.hist.replaced, ['#/outcomes/P/tickets/P-2']);
  assert.equal(env.hist.pushed.length, 1);
});

test('a request that finishes after you moved on can tell: here() before, still() after', () => {
  const env = makeEnv(); env.setRoute({ view: 'needs', ticket: 'A' }, '#/needs/A'); S.r = parseHash('#/needs/A');
  const at = here();
  assert.equal(still(at), true);
  S.r = parseHash('#/needs/B');
  assert.equal(still(at), false);
  void env;
});

test('settleRoute writes a redirect the loaded outcomes make possible and tells the listener once', () => {
  const env = makeEnv(); env.loc.hash = '#/ticket/P-1'; S.outs = null;
  let told = 0; onRoute(() => told++);
  assert.equal(settleRoute(), false, 'nothing loaded: nothing to settle');
  S.outs = outs;
  assert.equal(settleRoute(), true);
  assert.equal(env.loc.hash, '#/outcomes/P/tickets/P-1');
  assert.equal(told, 1);
  assert.equal(settleRoute(), false);
});

test('the page you were on is kept in both stores, and restored on a start with no address', () => {
  const store = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), key: () => null, length: 0 }; };
  const env = makeEnv();
  globalThis.localStorage = store(); globalThis.sessionStorage = store();
  keepRoute(parseHash('#/graph/@web/P'));
  assert.equal(globalThis.localStorage.getItem(KEYS.route), '#/graph/@web/P', 'local storage holds it');
  assert.equal(globalThis.sessionStorage.getItem(KEYS.route), '#/graph/@web/P', 'and so does session storage');
  assert.deepEqual(getJson(KEYS.tabRoutes, null, globalThis.localStorage), { graph: '#/graph/@web/P' });
  keepRoute(parseHash('#/'));
  assert.equal(globalThis.localStorage.getItem(KEYS.route), null, 'home is the default and is not kept');
  assert.equal(globalThis.sessionStorage.getItem(KEYS.route), null);
  saveRoute('#/learning', [globalThis.localStorage]);
  env.loc.hash = '';
  restore();
  assert.equal(env.loc.hash, '#/learning');
  env.loc.hash = '#/graph';
  saveRoute('#/setup', [globalThis.localStorage]);
  restore();
  assert.equal(env.loc.hash, '#/graph', 'an address that is there stands');
  assert.equal(loadRoute([globalThis.localStorage]), '#/setup');
  delete globalThis.localStorage; delete globalThis.sessionStorage;
});
