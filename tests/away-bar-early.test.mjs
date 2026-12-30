import test from 'node:test';
import assert from 'node:assert/strict';
import { setAway } from '../web/core/awayflag.js';
import { onDraw, flush } from '../web/core/store.js';
import '../web/ctl/load.js';

test('an engine that is away is named in the bar at once, before the page has started its live stream', () => {
  const draws = []; onDraw(w => draws.push(w));
  setAway(true); flush();
  assert.ok(draws.includes('bar') || draws.includes('all'), 'the bar is drawn on the first refused read, with no startLive call');
  setAway(false);
});

test('the age of the data sits in its own part of the line, so a phone can drop it and keep the state', async () => {
  const { liveHtml } = await import('../web/views/status.js');
  const h = liveHtml('offline', Date.now() - 180000);
  assert.match(h, /Not answering<span class="live-age"> · data from /);
  assert.match((await import('node:fs')).readFileSync(new URL('../web/app.css', import.meta.url), 'utf8'), /#live \.live-age \{ display:none \}/);
});
