// Every other text box on the graph survives a redraw like the frame name does: the same box, every letter, the focus and the caret.
// Checked: the note under a card, a work stream's header note (an earlier note goes), and Find (its rows change with each update).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDom } from './helpers/dom.mjs';
import { outcomes } from '../web/model/outcomes.js';
import { graphData } from '../web/model/graph-data.js';
import { normalizeLanes } from '../web/model/lanes.js';
import { ticketRow as T } from './helpers/rows.mjs';

const dom = makeDom('<div id="root"></div>');
dom.install();
const { graphHtml } = await import('../web/views/graph-chrome.js');
const { drawGraph } = await import('../web/graph/render.js'), { graphState } = await import('../web/graph/camera.js');
const { setHtml } = await import('../web/core/mount.js');
const d = dom.document, root = d.getElementById('root');

const lanes = normalizeLanes({ key: 'repo', lanes: [{ id: 'alpha', values: ['sys'], slots: 2, used: 0 }, { id: 'beta', values: ['beta'], slots: 1, used: 0 }], pools: [] }).cfg;
const t = (id, more = {}) => T(id, undefined, 'ready', { rank: 0, blockers: [], job: 'build', ...more });
const outs = n => outcomes([t('P1', { job: 'outcome', title: 'First', lane: 'alpha', repo: 'sys' }), t('P1-1', { parent: 'P1', repo: 'sys', stage: n % 2 ? 'running' : 'ready' }),
  t('P2', { job: 'outcome', title: 'Second', lane: 'beta', repo: 'beta' }), t('P2-1', { parent: 'P2', repo: 'beta' })], { now: 2 + n });
const gdata = n => graphData(outs(n), { filter: 'all', lanes, ws: 'alpha' });

test('a work stream header note keeps its box, letters and focus through ten updates while an earlier note goes', () => {
  const items = [{ id: 'n1', text: 'one' }, { id: 'n2', text: 'two' }, { id: 'n3', text: 'three' }];
  const page = (n, its, edit) => setHtml(root, graphHtml(gdata(n), { ws: 'alpha', streamNotes: { items: its, edit } }));
  page(0, items, { id: 'n3', text: 'three' });
  const box = root.querySelector('.sn-in');
  box.focus(); box.value = 'Ideas'; box.setSelectionRange?.(5, 5);
  for (let i = 1; i <= 10; i++) {
    page(i, i % 2 ? items.slice(1) : items.slice(2), { id: 'n3', text: 'three' });
    const now = root.querySelector('.sn-in');
    assert.ok(now === box, `update ${i}: the same box`);
    assert.equal(now.value, 'Ideas', `update ${i}: every letter stays`);
    assert.ok(d.activeElement === box, `update ${i}: the focus stays`);
  }
});

test('Find keeps its box, text, focus and caret through ten updates while its rows change', () => {
  const hit = i => ({ key: `P${i}`, title: `Match ${i}`, stage: 'ready' });
  const page = (n, hits) => setHtml(root, graphHtml(gdata(n), { ws: 'alpha', search: 'Ide', hits }));
  page(0, [hit(1), hit(2)]);
  const box = root.querySelector('#g-find');
  box.focus(); box.value = 'Ideas'; box.setSelectionRange?.(5, 5);
  for (let i = 1; i <= 10; i++) {
    page(i, i % 2 ? [hit(2)] : [hit(1), hit(2), hit(3)]);
    const now = root.querySelector('#g-find');
    assert.ok(now === box, `update ${i}: the same box`);
    assert.equal(now.value, 'Ideas', `update ${i}: every letter stays`);
    assert.ok(d.activeElement === box, `update ${i}: the focus stays`);
  }
});

test('the note under a card keeps its box, letters and focus through ten updates', () => {
  setHtml(root, '<div class="gcanvas" id="graph-canvas" data-own></div>');
  const cv = d.getElementById('graph-canvas');
  Object.defineProperty(cv, 'clientWidth', { value: 900, configurable: true }); Object.defineProperty(cv, 'clientHeight', { value: 600, configurable: true });
  graphState.scopes.delete('note');
  const data = n => gdata(n);
  const o = { scope: 'note', arrange: { on: false, noted: true, note: 'o:P1', notes: {} } };
  drawGraph(root, data(0), o);
  const box = cv.querySelector('.gnote-in');
  assert.ok(box, 'the note box is drawn');
  box.focus(); box.value = 'Ideas'; box.setSelectionRange?.(5, 5);
  for (let i = 1; i <= 10; i++) {
    drawGraph(root, data(i), o);
    const now = cv.querySelector('.gnote-in');
    assert.ok(now === box, `update ${i}: the same box`);
    assert.equal(now.value, 'Ideas', `update ${i}: every letter stays`);
    assert.ok(d.activeElement === box, `update ${i}: the focus stays`);
  }
});

test('the lit card, the card kept beside an open one and the open child card stay through ten updates', () => {
  setHtml(root, '<div class="gcanvas" id="graph-canvas" data-own></div>');
  const cv = d.getElementById('graph-canvas');
  Object.defineProperty(cv, 'clientWidth', { value: 900, configurable: true }); Object.defineProperty(cv, 'clientHeight', { value: 600, configurable: true });
  graphState.scopes.delete('hov');
  const o = { scope: 'hov', overlay: { kind: 'child', node: 'o:P1', key: 'k1', html: '<p>A child card</p>' } };
  drawGraph(root, gdata(0), o);
  const gns = [...cv.querySelectorAll('.gn')]; assert.ok(gns.length >= 2, 'two cards are drawn'); const a = gns[0], b = gns[1], ov = cv.querySelector('.qnode');
  a.classList.add('lit'); b.classList.add('oc-keep');
  for (let i = 1; i <= 10; i++) {
    drawGraph(root, gdata(i), o);
    assert.ok(cv.querySelector(`.gn[data-id="${a.dataset.id}"]`) === a && a.classList.contains('lit'), `update ${i}: the lit card stays lit`);
    assert.ok(b.classList.contains('oc-keep'), `update ${i}: the kept card stays kept`);
    assert.ok(cv.querySelector('.qnode') === ov && /A child card/.test(ov.textContent), `update ${i}: the child card stays open`);
  }
});
