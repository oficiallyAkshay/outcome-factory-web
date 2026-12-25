// The outcome Activity tab's markup: pure functions from data to HTML. The clock comes in as options.now. The data functions are in ./runs-model.js.
import { plural, DAY, shortDay } from '../model/words.js';
import { makeHash } from '../model/route.js';
import { liveTotal } from '../ui/time.js';
import { esc } from '../ui/html.js';
import { SPAN, burndown, outcomeFlow } from '../model/runs.js';

// ---- Outcome activity: the view ------------------------------------------------------------------------

const W = 1000, PH = 140; // the plot's own units; it stretches to the pane, strokes stay one pixel

function burndownSvg(b) {
  const span = Math.max(b.to - b.from, 1), top = Math.max(b.max, 1);
  const x = at => ((at - b.from) / span * W).toFixed(1), y = n => (6 + (1 - n / top) * (PH - 12)).toFixed(1);
  let d = `M0 ${y(b.start)}`;
  for (const s of b.steps.slice(1)) d += ` H${x(s.at)} V${y(s.left)}`;
  const area = `${d} V${PH} H0 Z`;
  const rug = (list, cls) => `<svg class="rn-bd-rug ${cls}" viewBox="0 0 ${W} 10" preserveAspectRatio="none" aria-hidden="true">${list.map(at => `<line x1="${x(at)}" x2="${x(at)}" y1="0" y2="10"/>`).join('')}</svg>`;
  const days = Math.max(Math.round(span / DAY), 1);
  const label = `Tickets left went from ${b.start} to ${b.left} over ${plural(days, 'day')}: ${b.added.length} added, ${b.finished.length} finished`;
  return `<figure class="rn-bd" role="img" aria-label="${esc(label)}">
    <div class="rn-bd-y" aria-hidden="true"><span>${esc(top)}</span><span>0</span></div>
    <svg class="rn-bd-plot" viewBox="0 0 ${W} ${PH}" preserveAspectRatio="none" aria-hidden="true"><line class="rn-bd-base" x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}"/><path class="rn-bd-area" d="${area}"/><path class="rn-bd-line" d="${d}"/></svg>
    <span class="rn-bd-rl">Added <b>${esc(b.added.length)}</b></span>${rug(b.added, 'add')}
    <span class="rn-bd-rl">Finished <b>${esc(b.finished.length)}</b></span>${rug(b.finished, 'fin')}
    <span></span><div class="rn-bd-x" aria-hidden="true"><span>${esc(shortDay(b.from))}</span><span>Now</span></div></figure>`;
}

const fact = (n, label, say, tone = '') => `<div class="${tone}"><b>${n}</b><span>${esc(label)}</span><p>${esc(say)}</p></div>`;

// One line on what to do next: stopped tickets first, then questions, else nothing.
function nextHtml(o, f) {
  const href = makeHash({ view: 'outcomes', id: o?.id ?? '', tab: 'tickets' });
  if (f.stopped) return `<p class="rn-next bad"><a href="${href}" data-act="tfilter:stopped">${esc(`${plural(f.stopped, 'failed ticket')} need${f.stopped === 1 ? 's' : ''} a retry`)}</a></p>`;
  if (f.asks) return `<p class="rn-next ask"><a href="${href}" data-act="tfilter:needs">${esc(`${plural(f.asks, 'ticket')} wait${f.asks === 1 ? 's' : ''} on your answer`)}</a></p>`;
  return `<p class="rn-next">Nothing stuck</p>`;
}

// The outcome's Activity tab: progress in aggregate. The per-ticket history lives inside each ticket.
export function outcomeActivityHtml(o, { details = {}, runs = [], now, byId = null } = {}) {
  const kids = o?.kids ?? [];
  if (!kids.length) return `<div class="body rn-pg"><p class="zero">No tickets yet</p></div>`;
  const b = burndown(o, { details, runs, now }), f = outcomeFlow(o, { details, runs, now, byId });
  const days = Math.max(Math.round((now - b.from) / DAY), 1);
  const over = b.from === now - SPAN ? 'Last 14 days' : `Since ${shortDay(b.from)}`;
  const head = `<div class="rn-bd-h"><b>${esc(b.left)}</b><span>Tickets left of ${esc(kids.length)}</span></div>`;
  const facts = `<div class="rn-fh">${[
    fact(f.finished24, 'Done, last 24 hours', f.finished24 ? 'Tickets that reached done since this time yesterday.' : 'No ticket reached done since this time yesterday.', f.finished24 ? 'good' : ''),
    fact(f.stops, 'Failed runs', f.stops ? `Runs that failed in ${plural(days, 'day')}; ${f.retries} retried.` : `No run failed in ${plural(days, 'day')}.`, f.stops > f.retries ? 'bad' : ''),
    fact(f.waitMs ? liveTotal(f.waitBase, f.waitLive) : '0', 'Needs you', `Time tickets sat paused for your answer${f.asks ? `; ${f.asks} asking now` : ''}.`),
    fact(f.blocked, 'Waits on a ticket', f.blocked ? 'Open tickets that wait on an unfinished ticket.' : 'No open ticket waits on another.'),
  ].join('')}</div>`;
  return `<div class="body rn-pg">${nextHtml(o, f)}<section class="sec"><div class="lab">Progress <span>${esc(over)}</span></div>${head}${burndownSvg(b)}</section><section class="sec"><div class="lab">Flow <span>${esc(over)}</span></div>${facts}</section></div>`;
}
