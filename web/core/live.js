// The live connection: the event stream, a poll while it is down, and one calm wait after a burst of events.
// It only calls back (onState, onRefresh, onStep, onConfig); it draws nothing and holds no page state.
//   - one stream at a time: connect() while one is open does nothing (SM6)
//   - after a drop the stream is tried again after 2 s, then 4, 8, 16, up to 30 s, and the page polls meanwhile
//   - a burst of events asks for one refresh, CALM_MS after the last one, and at the latest CALM_MAX_MS after the first one
//   - a row event (ticket, run, outcome, line) and the engine's `board` and `config` events ask for the calm refresh; `config` also
//     goes to onConfig at once (a config reload changes a work stream's outcomes, order or stop signs)
//   - a `ticket` message's row goes to onRow at once (the held board applies it, model/held.js); a `board` or `reset` event goes to
//     onGap at once (the held board is no longer whole: the full read decides), and `reset` asks for the calm refresh too
//   - a `layout` event goes to onLayout at once; a stream that drops calls onGap at once, and one that opens again after a drop calls onBack (events may have been missed)
import { POLL_MS, CALM_MS, CALM_MAX_MS, RETRY_MIN_MS, RETRY_MS } from './timing.js';

// The wait before try number `attempt` (0 is the first): doubling from min, never past max.
export const backoff = (attempt, min = RETRY_MIN_MS, max = RETRY_MS) => Math.min(max, min * 2 ** Math.max(0, attempt));

// opts: url() -> string; onState('live'|'polling'); onRefresh(); onStep(data); onRow(data); onGap(); onLayout(data); onConfig(); onBack(); canStream() -> bool;
//       onThroughput() (the engine's `throughput` message: Home reads its figures again); open(url) -> EventSource-like (tests give a fake); timers { setTimeout, clearTimeout, setInterval, clearInterval }
export function createLive(opts) {
  const { url, onState = () => {}, onRefresh = () => {}, onStep = () => {}, onRow = () => {}, onGap = () => {}, onLayout = () => {}, onConfig = () => {}, onThroughput = () => {}, onBack = () => {}, canStream = () => 'EventSource' in globalThis,
    open = u => new EventSource(u), timers = globalThis } = opts;
  let source = null, pollTimer = null, retryTimer = null, calmTimer = null, burstAt = null, attempt = 0, stopped = false, dropped = false;

  const startPolling = () => { if (!pollTimer) pollTimer = timers.setInterval(onRefresh, POLL_MS); };
  const stopPolling = () => { timers.clearInterval(pollTimer); pollTimer = null; };
  // One calm refresh after a burst of events, so the screen holds still while it is read. Events that never stop cannot starve it:
  // the wait is cut short so the refresh comes at the latest CALM_MAX_MS after the first event of the burst.
  const fire = () => { calmTimer = null; burstAt = null; onRefresh(); };
  const calm = () => { const t = Date.now(); burstAt ??= t; timers.clearTimeout(calmTimer); calmTimer = timers.setTimeout(fire, Math.max(0, Math.min(CALM_MS, burstAt + CALM_MAX_MS - t))); };

  function connect() {
    if (source || stopped) return false;
    if (!canStream()) { startPolling(); return false; }
    let es;
    try { es = open(url()); } catch { startPolling(); return false; }
    source = es;
    es.onopen = () => { attempt = 0; stopPolling(); onState('live'); if (dropped) { dropped = false; onBack(); } };
    for (const ev of ['run', 'outcome', 'line']) es.addEventListener(ev, calm);
    es.addEventListener('ticket', e => { let d = null; try { d = JSON.parse(e.data); } catch { /* not JSON */ } if (d) onRow(d); calm(); });
    for (const ev of ['board', 'reset']) es.addEventListener(ev, () => { onGap(); calm(); });
    es.addEventListener('config', () => { onConfig(); calm(); });
    es.addEventListener('throughput', () => onThroughput()); // the figures of Home changed: it reads them at once, with no calm wait
    // A step event says why a run waits on a check (a rate limit, a merge); the ticket read does not carry it.
    es.addEventListener('step', e => { try { onStep(JSON.parse(e.data)); } catch { /* not JSON */ } calm(); });
    // A work stream's layout changed (the API, another window): the graph reads it again; no full refresh.
    es.addEventListener('layout', e => { let d = {}; try { d = JSON.parse(e.data) ?? {}; } catch { /* not JSON */ } onLayout(d); });
    es.onerror = () => {
      es.close(); if (source === es) source = null; dropped = true; onGap(); // rows sent while it is down never come: the held board is not whole
      onState('polling'); startPolling();
      timers.clearTimeout(retryTimer);
      retryTimer = timers.setTimeout(connect, backoff(attempt++));
    };
    return true;
  }
  function stop() { stopped = true; source?.close(); source = null; stopPolling(); for (const t of [retryTimer, calmTimer]) timers.clearTimeout(t); }
  return { connect, stop, startPolling, stopPolling, calm, connected: () => !!source, attempts: () => attempt };
}
