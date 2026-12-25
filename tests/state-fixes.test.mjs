// Three small state fixes: the planner's live message has its own field, the lane save result is drawn, and a card's
// HTML does not change on its own (the page skips a redraw when the HTML is the same).
import test from 'node:test';
import assert from 'node:assert/strict';
import { same } from './helpers/same.mjs';
import { makeDom } from './helpers/dom.mjs';
import { rotateSteps, flipCheck } from '../web/card/steps.js';
import { cardHtml } from '../web/card/view.js';
import { setupHtml } from '../web/views/setup.js';
import { lanesMsg } from '../web/model/setup.js';


// The planner message is S.chatLive and S.live stays the connection state: ctl-new.test.mjs streams a chat and drops the connection in the middle.

test('a lane save result is written where the setup page reads it, and drawn', () => {
  const stats = { slots: { used: 1, total: 4 } }, config = { slots: 4 };
  const laneCfg = { key: 'repo', lanes: [{ id: 'web', values: ['web'], slots: 4, used: 1 }], pools: [] };
  const ctx = { page: 'streams', stats, config, laneCfg, roles: [], pending: {} }; // the save result sits with the editor, on Work streams
  const ok = setupHtml({ ...ctx, msg: { id: 'lanes', ...lanesMsg(null) } });
  assert.match(ok, /st-res ok[^>]*>Saved\./);
  const bad = setupHtml({ ...ctx, msg: { id: 'lanes', ...lanesMsg(Object.assign(new Error('web is in lane A and lane B'), { status: 400 })) } });
  assert.match(bad, /st-res err[^>]*>Could not save: web is in lane A and lane B\./);
  assert.doesNotMatch(setupHtml(ctx), /st-res/);
});

test('a card draws the first step; the rotation happens in the page, so the HTML never changes by itself', () => {
  const m = { id: 'OF-1', title: 'A', kids: 0, lines: [], reviews: [{ id: 'OF-1', title: 'A', c: 'r', steps: ['Reading', 'Checking', 'Filing'], since: 1 }], review: 'Reading', running: 1 };
  const a = cardHtml(m);
  assert.match(a, /<span data-all="[^"]*">Reading<\/span>/);
  // The page's rotation bumps the counter; a markup that read it would now differ.
  const realNow = Date.now; Date.now = () => realNow() + 8000;
  try { same(cardHtml(m), a); } finally { Date.now = realNow; }
  // The page's rotation moves the step text in the page: on the review badge and on a cell's tip alike, and the card HTML stays.
  const { document: d } = makeDom('<div id="r"><div class="gn" data-id="o:P"><div class="oc-badge rev"><span data-all="[&quot;Reading&quot;,&quot;Checking&quot;,&quot;Filing&quot;]">Reading</span></div></div>'
    + '<a class="oc-tk" data-tk="t"><span class="oc-tip"><span class="m r"><span data-all="[&quot;Build&quot;,&quot;Test&quot;]">Build</span></span></span></a></div>');
  const root = d.getElementById('r'), badge = root.querySelector('.oc-badge span'), tip = root.querySelector('.m.r > span');
  flipCheck(root); rotateSteps(root);
  assert.notEqual(badge.textContent, 'Reading', 'the badge text rotates'); assert.notEqual(tip.textContent, 'Build', 'the cell step rotates');
  assert.ok(badge.classList.contains('flip') && tip.classList.contains('flip'), 'a changed step flips in');
  same(cardHtml(m), a, 'the card HTML is the same after the rotation');
});
