import test from 'node:test';
import assert from 'node:assert/strict';
import { backoff, createLive } from '../web/core/live.js';
import { RETRY_MIN_MS, RETRY_MS, POLL_MS, CALM_MS } from '../web/core/timing.js';

// A fake clock and a fake EventSource, so the waits can be read exactly.
function rig(extra = {}) {
  const timers = [], sources = [], log = [];
  let next = 1;
  const clock = {
    setTimeout: (fn, ms) => { const t = { id: next++, fn, ms, kind: 'timeout', live: true }; timers.push(t); return t.id; },
    setInterval: (fn, ms) => { const t = { id: next++, fn, ms, kind: 'interval', live: true }; timers.push(t); return t.id; },
    clearTimeout: id => { const t = timers.find(x => x.id === id); if (t) t.live = false; },
    clearInterval: id => { const t = timers.find(x => x.id === id); if (t) t.live = false; },
  };
  class FakeSource {
    constructor(url) { this.url = url; this.handlers = {}; this.closed = false; sources.push(this); }
    addEventListener(type, fn) { (this.handlers[type] ??= []).push(fn); }
    close() { this.closed = true; }
    emit(type, data) { for (const fn of this.handlers[type] ?? []) fn({ data }); }
  }
  const live = createLive({ url: () => 'stream-url', open: u => new FakeSource(u), onState: s => log.push(['state', s]), onRefresh: () => log.push(['refresh']), onStep: d => log.push(['step', d]), canStream: () => true, timers: clock, ...extra });
  return { live, timers, sources, log, active: kind => timers.filter(t => t.live && t.kind === kind) };
}

test('the wait before the stream is tried again doubles from 2 s and never passes the cap', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 20].map(n => backoff(n)), [2000, 4000, 8000, 16000, 30000, 30000, 30000, 30000]);
  assert.equal(RETRY_MIN_MS, 2000); assert.equal(RETRY_MS, 30000);
  assert.equal(backoff(-1), 2000);
  assert.equal(backoff(1, 100, 1000), 200);
});

test('only one stream is open at a time: connect while one is open does nothing', () => {
  const r = rig();
  assert.equal(r.live.connect(), true);
  assert.equal(r.live.connect(), false);
  assert.equal(r.sources.length, 1);
  assert.equal(r.live.connected(), true);
});

test('an error drops the stream, polls, and tries again after 2, 4, 8 s; an open resets the wait and ends the poll', () => {
  const r = rig();
  r.live.connect();
  r.sources[0].onopen();
  assert.deepEqual(r.log.at(-1), ['state', 'live']);
  assert.equal(r.active('interval').length, 0);
  r.sources[0].onerror();
  assert.equal(r.sources[0].closed, true);
  assert.equal(r.live.connected(), false);
  assert.deepEqual(r.log.at(-1), ['state', 'polling']);
  assert.equal(r.active('interval')[0].ms, POLL_MS, 'the poll runs while it is down');
  const retry = () => r.active('timeout').filter(t => t.fn.name === 'connect').at(-1);
  assert.equal(retry().ms, 2000);
  retry().fn();                       // the retry fires: a new stream
  assert.equal(r.sources.length, 2);
  r.sources[1].onerror();             // and fails before it opens
  assert.equal(retry().ms, 4000);
  retry().fn(); r.sources[2].onerror();
  assert.equal(retry().ms, 8000);
  retry().fn(); r.sources[3].onopen();
  assert.equal(r.active('interval').length, 0, 'open stops the poll');
  assert.equal(r.live.attempts(), 0, 'and resets the wait');
  r.sources[3].onerror();
  assert.equal(retry().ms, 2000);
});

test('a second error before the retry fires does not stack a second retry or a second poll', () => {
  const r = rig();
  r.live.connect();
  r.sources[0].onerror(); r.sources[0].onerror();
  assert.equal(r.active('interval').length, 1);
  assert.equal(r.active('timeout').length, 1, 'one pending retry');
});

test('a burst of events asks for one refresh, CALM_MS after the last; a step event is passed on first', () => {
  const r = rig();
  r.live.connect();
  r.sources[0].emit('ticket'); r.sources[0].emit('run'); r.sources[0].emit('step', JSON.stringify({ run: 'A#1', state: 'waiting' }));
  assert.deepEqual(r.log.filter(l => l[0] === 'step'), [['step', { run: 'A#1', state: 'waiting' }]]);
  const calm = r.active('timeout');
  assert.equal(calm.length, 1);
  assert.equal(calm[0].ms, CALM_MS);
  assert.equal(r.log.filter(l => l[0] === 'refresh').length, 0, 'nothing is read until the burst ends');
  calm[0].fn();
  assert.equal(r.log.filter(l => l[0] === 'refresh').length, 1);
});

test('a step event that is not JSON is ignored but still starts the calm wait', () => {
  const r = rig();
  r.live.connect(); r.sources[0].emit('step', 'not json');
  assert.equal(r.log.filter(l => l[0] === 'step').length, 0);
  assert.equal(r.active('timeout').length, 1);
});

test('with no event stream in the browser, or a stream that cannot be made, the page polls', () => {
  const none = rig({ canStream: () => false });
  assert.equal(none.live.connect(), false);
  assert.equal(none.sources.length, 0);
  assert.equal(none.active('interval').length, 1);
  const broken = rig({ open: () => { throw new Error('no'); } });
  broken.live.connect();
  assert.equal(broken.active('interval').length, 1);
});

test('stop closes everything and nothing starts again', () => {
  const r = rig();
  r.live.connect(); r.sources[0].onerror(); r.live.stop();
  assert.equal(r.active('interval').length + r.active('timeout').length, 0);
  assert.equal(r.live.connect(), false);
});

test('a layout event names its work stream to onLayout; a stream that comes back after a drop calls onBack, the first open does not', () => {
  const layouts = [], backs = [];
  const r = rig({ onLayout: d => layouts.push(d), onBack: () => backs.push(1) });
  r.live.connect(); r.sources[0].onopen();
  assert.equal(backs.length, 0, 'the first open is no return');
  r.sources[0].emit('layout', JSON.stringify({ stream: 'w1', change: 7 }));
  r.sources[0].emit('layout', 'not json');
  assert.deepEqual(layouts, [{ stream: 'w1', change: 7 }, {}]);
  r.sources[0].onerror();
  r.timers.filter(t => t.live && t.kind === 'timeout').at(-1).fn();
  r.sources[1].onopen();
  assert.equal(backs.length, 1, 'the stream back after a drop reads the layouts again');
});

test('a config, board, outcome or line event asks for the calm refresh; a config event also goes to onConfig first', () => {
  const configs = [];
  const r = rig({ onConfig: () => configs.push(1) });
  r.live.connect();
  for (const ev of ['config', 'board', 'outcome', 'line']) {
    r.sources[0].emit(ev, JSON.stringify({ change: 9 }));
    const calm = r.active('timeout');
    assert.equal(calm.length, 1, `${ev} starts the calm wait`);
    assert.equal(calm[0].ms, CALM_MS);
    calm[0].fn(); r.timers.forEach(t => { t.live = false; });
  }
  assert.equal(configs.length, 1, 'only the config event reads the config again');
  assert.equal(r.log.filter(l => l[0] === 'refresh').length, 4);
});

test('events that never stop still get a refresh at least every CALM_MAX_MS, over 10 minutes', async () => {
  const { CALM_MAX_MS } = await import('../web/core/timing.js');
  let now = 0, id = 1; const pending = new Map(), refreshes = [];
  const clock = { setTimeout: (fn, ms) => { pending.set(id, { fn, at: now + ms }); return id++; }, clearTimeout: i => pending.delete(i), setInterval: () => 0, clearInterval: () => {} };
  let src; const live = createLive({ url: () => 'u', open: () => (src = { handlers: {}, addEventListener(t, f) { this.handlers[t] = f; }, close() {} }), canStream: () => true, timers: clock, onRefresh: () => refreshes.push(now) });
  const realNow = Date.now; Date.now = () => now; // the page's own wall clock follows the fake one
  live.connect();
  const advance = to => { for (;;) { const due = [...pending].filter(([, t]) => t.at <= to).sort((a, b) => a[1].at - b[1].at)[0]; if (!due) break; pending.delete(due[0]); now = due[1].at; due[1].fn(); } now = to; };
  for (let s = 1; s <= 600; s++) { advance(s * 1000); src.handlers.run({ data: '{}' }); }
  Date.now = realNow;
  assert.ok(refreshes.length > 0, 'a refresh came');
  const points = [0, ...refreshes, 600000]; let worst = 0;
  for (let i = 1; i < points.length; i++) worst = Math.max(worst, points[i] - points[i - 1]);
  assert.ok(worst <= CALM_MAX_MS + 1000, `longest stretch with no refresh was ${worst} ms`);
});
