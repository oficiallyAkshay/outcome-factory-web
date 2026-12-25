// One scheduler for the card's page work: a single interval (1 s) drives every periodic task, each on its own multiple of it.
// add(fn, everyMs) registers a task (rounded up to whole ticks); start() is idempotent. The timer functions are injectable for tests.
// need(): whether anything on the page wants the ticks now. wake() starts the interval only when it says so, and a tick
// that finds nothing needs it any more stops it (a page with no timed text, rotating step, pop or review canvas runs no timer).
export function createTicker({ ms = 1000, setInt = (f, n) => setInterval(f, n), clearInt = id => clearInterval(id), need = null } = {}) {
  const tasks = []; let id = null, n = 0;
  const run = () => { n++; for (const t of tasks) if (n % t.every === 0) { try { t.fn(n); } catch {} } if (t0.need && !t0.need()) t0.stop(); };
  const t0 = {
    need,
    wake() { if (t0.need?.()) t0.start(); }, // with no need() set yet, nothing asks for it: start() is the explicit way
    add(fn, everyMs = ms) { tasks.push({ fn, every: Math.max(1, Math.round(everyMs / ms)) }); },
    start() { if (id === null) id = setInt(run, ms); },
    stop() { if (id !== null) { clearInt(id); id = null; } },
    get running() { return id !== null; },
    run,
  };
  return t0;
}
export const ticker = createTicker();
