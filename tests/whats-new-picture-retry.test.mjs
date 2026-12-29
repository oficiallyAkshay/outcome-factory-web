// A What's new picture that fails while the engine is away is asked for again until it loads; a 404 is final; until then the card
// shows the empty dot grid and never the broken-image mark. The card and the large view draw the picture the same way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pageHtml } from '../web/views/whatsnew.js';
import { retryPic, useAsk } from '../web/core/retry-pic.js';
import { whatsNew } from '../web/model/whatsnew.js';
import { makeDom } from './helpers/dom.mjs';
import { configureTimes } from '../web/core/times.js';
import { NOTES_FEED } from '../web/fixtures/notes/feed.js';
import { planNotes } from '../web/model/whatsnew.js';

const pic = () => {
  const { document: d } = makeDom('<div id=r></div>');
  const r = d.getElementById('r'); r.innerHTML = '<img class="wn-pic" src="/notes/a.svg" data-retry="1" alt="">';
  return r.firstElementChild;
};
const answers = list => { const calls = []; useAsk(async () => { calls.push(1); const a = list.shift(); if (a instanceof Error) throw a; return { ok: a < 400, status: a }; }); return calls; };
const quick = () => configureTimes({ pause: async () => {} });

test('the card and the large view both draw the picture as a retried one', () => {
  const plan = whatsNew({ last: '0.11.0', current: '0.20.1', entries: NOTES_FEED });
  const id = planNotes(plan).find(n => n.picture).id;
  const tags = [...pageHtml(plan).match(/<img class="wn-pic"[^>]*>/g), ...pageHtml(plan, { note: id }).match(/<div class="wn-stage big">[^]*?<\/div>/g)];
  assert.ok(tags.length > 2);
  for (const t of tags) assert.match(t, /data-retry="1"/);
});

test('a picture that first meets a 503 or a dropped connection loads by itself once the engine answers', async () => {
  quick(); const calls = answers([503, new Error('dropped'), 200]);
  const img = pic(); const p = retryPic(img);
  assert.equal(img.dataset.state, 'wait', 'hidden while it waits: no broken-image mark');
  await p;
  assert.equal(calls.length, 3);
  assert.equal(img.dataset.state, undefined, 'shown once it loads');
});

test('a 404 is final: the picture is not asked for again and the grid stays empty', async () => {
  quick(); const calls = answers([404, 200]);
  const img = pic(); await retryPic(img);
  assert.equal(calls.length, 1);
  assert.equal(img.dataset.state, 'gone');
});

test('a picture that has not loaded, and one that answered 404, is hidden so the card shows the empty dot grid', async () => {
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync(new URL('../web/whatsnew.css', import.meta.url), 'utf8'), /\.wn-stage \.wn-pic\[data-state\]\s*\{\s*visibility:\s*hidden/);
});
