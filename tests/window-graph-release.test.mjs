// A page that is not the graph holds nothing of it: the glide a level last aimed (`flown.aim`) closes over the whole draw, with every card
// node of the canvas, so it is dropped when the canvas leaves the page. On a 6,400-ticket board that kept about 60,000 detached nodes
// for every page visited after the graph, for as long as the window stayed open.
import test from 'node:test';
import assert from 'node:assert/strict';
import { graphState, releaseGraph } from '../web/graph/camera.js';

const aimed = () => [...graphState.scopes.values()].filter(st => st.flown).length;

test('a canvas that left the page frees the camera and every level\'s aimed glide', () => {
  graphState.scopes.set('all:a', { view: { x: 0, y: 0, k: 1 }, flown: { aim: () => null } });
  graphState.scopes.set('plan:b', { view: null, flown: { aim: () => null } });
  graphState.cam = { box: { isConnected: false } };
  releaseGraph();
  assert.equal(graphState.cam, null);
  assert.equal(aimed(), 0);
  assert.deepEqual(graphState.scopes.get('all:a').view, { x: 0, y: 0, k: 1 }, 'the view of a level is kept');
});

test('a canvas still on the page keeps its glide', () => {
  graphState.scopes.clear();
  graphState.scopes.set('all:a', { view: null, flown: { aim: () => null } });
  graphState.cam = { box: { isConnected: true } };
  releaseGraph();
  assert.ok(graphState.cam);
  assert.equal(aimed(), 1);
  graphState.cam = null; graphState.scopes.clear();
});
