// The trial of the sleeping window: the window is hidden and shown 20 times with a draft open. Each cycle checks that a hidden window
// makes no read of the board, that the return shows the board as it is now (a row changed while it slept), and that the page, its
// draft and its open box are as they were. The result is { checks, mismatches, first, memory }, the shape the guard keeps.
//
//   node scripts/window-sleep-trial.mjs [--cycles N] [--record|--switch]     exit 0 the same, 1 a difference
import { S, asleep } from '../web/core/store.js';
import { load } from '../web/ctl/load.js';
import { freshen } from '../web/ctl/fresh.js';
import { setHidden } from '../web/ctl/sleep.js';
import { makeEnv, engineRoutes, T } from '../tests/fe-env.mjs';
import { isMain } from './is-main.mjs';

export async function sleepTrial({ cycles = 20 } = {}) {
  const tickets = [T('P', null, 'running'), T('P-1', 'P', 'ready')];
  const details = { P: { id: 'P', entries: [] }, 'P-1': { id: 'P-1', entries: [] } };
  const env = makeEnv(engineRoutes({ tickets, details }));
  env.setRoute({ view: 'outcomes', id: 'P', tab: 'tickets', ticket: 'P-1' }, '#/outcomes/P/tickets/P-1');
  await load(); env.frame();
  S.draft['P-1'] = 'a typed answer'; S.noteOpen['P-1'] = true;
  const route = JSON.stringify(S.r), rss = () => process.memoryUsage().rss, before = rss();
  let checks = 0, mismatches = 0, first = null;
  const check = (ok, what, cycle) => { checks++; if (!ok) { mismatches++; first ??= `cycle ${cycle}: ${what}`; } };
  for (let i = 1; i <= cycles; i++) {
    setHidden(true);
    tickets[1] = T('P-1', 'P', 'ready', { title: `changed ${i}`, updated: 1 + i }); // the board moves while the window sleeps
    env.calls.length = 0;
    await load(); await freshen(['P-1'], { force: true });
    check(asleep() && env.sent('GET', /./).length === 0, 'the hidden window read the board', i);
    await setHidden(false); env.frame();
    check(!asleep() && env.sent('GET', /^tickets\?/).length === 1, 'the return did not read the board once', i);
    check(S.tickets?.find(t => t.id === 'P-1')?.title === `changed ${i}`, 'the return did not show the current board', i);
    check(S.draft['P-1'] === 'a typed answer' && S.noteOpen['P-1'] === true, 'the draft or the open box changed', i);
    check(JSON.stringify(S.r) === route, 'the page changed', i);
  }
  return { checks, mismatches, first, memory: { before, after: rss() } };
}

if (isMain(import.meta.url)) {
  const a = process.argv.slice(2), n = a.includes('--cycles') ? Number(a[a.indexOf('--cycles') + 1]) : 20;
  const r = await sleepTrial({ cycles: n });
  console.log(JSON.stringify(r));
  if (a.includes('--record') || a.includes('--switch')) { const g = (await import('./window-guard.mjs')).windowGuard(); console.log(`sleeps record: ${(a.includes('--switch') ? g.recordAndSwitch('sleeps', r) : g.record('sleeps', r)).result}`); }
  process.exit(r.mismatches ? 1 : 0);
}
