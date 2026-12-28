// The plan page's markup: pure functions from data to HTML. The clock comes in as options.now. The data functions are in ./plan-model.js.
import { duration, plural, clock, weekdayDay, DAY } from '../model/words.js';
import { makeHash } from '../model/route.js';
import { cellOf, holderOf, STAGE_WORD } from '../model/cells.js';
import { rel } from '../ui/time.js';
import { esc } from '../ui/html.js';
import { cellHtml } from '../ui/cells.js';
import { swimlanes, forecast } from '../model/plan.js';
import { arrangeHtml } from './graph-chrome.js';
import { button } from '../ui/parts.js';


// The rail's square cells (.c in app.css): done filled, running outlined with one travelling light, needs you ember, failed red,
// not started an empty well. A ticket the tracker marks in progress with no engine run is the outline without the light.
export const ticketCell = (t, live = new Set()) => { const c = cellOf(t ?? {}, { live }); return cellHtml(c, { holder: holderOf(t, c) }); };

// ---- Drawing ---------------------------------------------------------------------------------------------


// The words under a ticket's title. The cell says done, running, needs you, failed and not started, so only what it cannot say
// is written: how long a run has gone, a wait on a check, and what a ticket waits on.
const runStart = (t, runs = []) => runs.find(x => x.ticket === t.id && x.ended == null && x.state === 'running')?.started ?? 0;
function word(t, { runs = [], now, byId = {} }) {
  if (t.stage === 'held') return STAGE_WORD.held;
  if (['waiting', 'done', 'stopped'].includes(t.stage)) return '';
  if (t.stage === 'running') {
    const r = runs.find(x => x.ticket === t.id && x.ended == null && x.state === 'running');
    return r ? 'Running' : '';
  }
  const open = (t.blockers ?? []).filter(b => byId[b]?.stage !== 'done');
  if (open.length) return `After ${open[0]}${open.length > 1 ? ` +${open.length - 1}` : ''}`;
  return '';
}

const curve = (a, b) => {
  const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x - 2, y2 = b.y + b.h / 2;
  const c = Math.min(140, Math.max(28, (x2 - x1) * .5));
  return `M${x1} ${y1} C${x1 + c} ${y1} ${x2 - c} ${y2} ${x2} ${y2}`;
};

function graphHtml(o, lay, ctx) {
  const at = new Map([...lay.nodes.map(n => [n.t.id, n]), ...lay.stubs.map(s => [s.id, s])]);
  const stageOf = id => (at.get(id)?.t ?? ctx.byId[id])?.stage;
  const edges = lay.edges.map(e => {
    const a = at.get(e.from), b = at.get(e.to);
    if (!a || !b) return '';
    const cls = [stageOf(e.from) === 'waiting' || stageOf(e.to) === 'waiting' ? 'ask' : stageOf(e.from) === 'done' ? 'done' : ''].filter(Boolean).join(' ');
    return `<path class="pl-e ${cls}" data-from="${esc(e.from)}" data-to="${esc(e.to)}" d="${curve(a, b)}" marker-end="url(#pl-ar${cls ? `-${cls}` : ''})"/>`;
  }).join('');
  const defs = ['', 'ask', 'done'].map(c => `<marker id="pl-ar${c ? `-${c}` : ''}" class="pl-ar ${c}" viewBox="0 0 7 7" refX="6" refY="3.5" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0.5 L6.5 3.5 L0 6.5 z"/></marker>`).join('');
  const heads = lay.groups.map(g => `<div class="pl-h ${g.kind}" style="left:${g.x}px;top:${g.y}px">${esc(g.label)}</div>`).join('');
  const node = n => {
    const t = n.t, w = word(t, ctx), after = (t.blockers ?? []).join(' ');
    const full = `${t.title ?? t.id} (${t.id})${w ? `: ${w}` : ''}`;
    return `<a class="pl-n s-${esc(t.stage)}" data-id="${esc(t.id)}" data-after="${esc(after)}" href="${makeHash({ view: 'outcomes', id: o.id, tab: 'tickets', ticket: t.id })}" style="left:${n.x}px;top:${n.y}px;width:${n.w}px;height:${n.h}px" title="${esc(full)}">${ticketCell(t, ctx.live)}<span class="pl-t">${esc(t.title ?? t.id)}</span><span class="pl-m"><span class="id">${esc(t.id)}</span>${w ? `<span class="pl-w">${esc(w)}${t.stage === 'running' && w === 'Running' ? ` ${rel(runStart(t, ctx.runs), 'duration')}` : ''}</span>` : ''}</span></a>`;
  };
  const stub = s => {
    if (s.id === '__more') return `<div class="pl-n pl-x" data-id="__more" style="left:${s.x}px;top:${s.y}px;width:${s.w}px;height:${s.h}px"><span class="pl-t">${plural(s.more, 'more ticket')} outside this outcome</span></div>`;
    const t = s.t, parent = t?.parent ?? t?.outcome;
    const inner = `${t ? ticketCell(t) : cellHtml('n')}<span class="pl-t">${esc(t?.title ?? s.id)}</span><span class="pl-m">${t ? `<span class="id">${esc(s.id)}</span>` : ''}<span class="pl-w">In another outcome</span></span>`;
    const att = `class="pl-n pl-x s-${esc(t?.stage ?? 'new')}" data-id="${esc(s.id)}" data-after="" style="left:${s.x}px;top:${s.y}px;width:${s.w}px;height:${s.h}px" title="${esc(`${t?.title ?? s.id} (${s.id}): in another outcome`)}"`;
    return parent ? `<a ${att} href="${makeHash({ view: 'outcomes', id: parent, tab: 'tickets', ticket: s.id })}">${inner}</a>` : `<div ${att}>${inner}</div>`;
  };
  return `<div class="pl-scroll" tabindex="-1"><div class="pl-canvas" style="width:${lay.width}px;height:${lay.height}px">
    <svg class="pl-lines" width="${lay.width}" height="${lay.height}" aria-hidden="true"><defs>${defs}</defs>${edges}</svg>${heads}${lay.stubs.map(stub).join('')}${lay.nodes.map(node).join('')}</div></div>`;
}

const pct = f => `${(f * 100).toFixed(3)}%`;
const barClass = r => r.running ? 'r' : r.state === 'done' ? 'd' : r.state === 'failed' ? 'x' : 'o';

function calendarHtml(o, kids, runs, { now, lanes }) {
  const days = 7, from = now - days * DAY, span = days * DAY;
  const rows = swimlanes(kids, runs, { now, days, lanes });
  const lanesOnly = rows.filter(r => r.kind === 'lane');
  if (!lanesOnly.length) {
    return `<p class="zero">No runs</p>${rows.length ? `<div class="pl-cal">${rowHtml(rows[0], from, span, now, o)}</div>` : ''}`;
  }
  const start = new Date(from); start.setHours(24, 0, 0, 0);
  const ticks = []; for (let t = start.getTime(); t < now; t += DAY) { const d = new Date(t); d.setHours(0, 0, 0, 0); ticks.push(d.getTime()); }
  const grid = ticks.map(t => `<i class="pl-gl" style="left:${pct((t - from) / span)}"></i>`).join('');
  const labels = ticks.filter(t => (t - from) / span < .94).map(t => `<span style="left:${pct((t - from) / span)}">${esc(weekdayDay(t))}</span>`).join('');
  return `<div class="pl-cal" style="--sub:18px">
    <div class="pl-row pl-axis"><span class="pl-ln"></span><div class="pl-tr pl-ax">${labels}<span class="pl-nowl">Now</span></div></div>
    ${rows.map(r => rowHtml(r, from, span, now, o, grid)).join('')}</div>`;
}

function rowHtml(r, from, span, now, o, grid = '') {
  const h = r.kind === 'asks' ? 24 : r.subrows * 18 + 8;
  const body = r.kind === 'asks'
    ? r.asks.map(a => `<a class="pl-ask" href="${makeHash({ view: 'outcomes', id: o.id, tab: 'tickets', ticket: a.t.id })}" style="left:${pct(a.left)};width:${pct(1 - a.left)}" title="${esc(a.title)}"><b></b></a>`).join('')
    : r.bars.map(b => `<a class="pl-b ${barClass(b)}" href="${makeHash({ view: 'outcomes', id: o.id, tab: 'tickets', ticket: b.t?.id ?? b.run.ticket })}" style="left:${pct(b.left)};width:${pct(b.width)};top:${4 + b.sub * 18}px" title="${esc(b.title)}"></a>`).join('');
  const label = r.kind === 'asks' ? `<span class="pl-ln"><span class="need">Needs you</span><small>${plural(r.count, 'ticket')}</small></span>`
    : `<span class="pl-ln" title="${esc(r.lane)}"><span>${esc(r.lane)}</span><small>${plural(r.count, 'run')}</small></span>`;
  return `<div class="pl-row ${r.kind}">${label}<div class="pl-tr" style="height:${h}px">${grid}${body}<i class="pl-now"></i></div></div>`;
}

// Colour alone says which wires touch a question, so that one wire gets a quiet key under the graph.
const LEGEND = `<p class="pl-legend"><svg width="26" height="8" aria-hidden="true"><path d="M1 4 H21" class="pl-lg ask"/><path d="M20 .8 L25 4 L20 7.2 z" class="pl-lga ask"/></svg>Touches a question</p>`;

const LATE = { 'after-you': 'After your answer', 'after-stop': 'After a retry', outside: 'Waits on another outcome', stopped: 'Failed: needs a retry' };
function forecastHtml(o, f) {
  const span = f.to - f.from, at = x => `${(((x - f.from) / span) * 100).toFixed(2)}%`;
  const step = span <= 3 * 3600e3 ? 1800e3 : span <= 12 * 3600e3 ? 3600e3 : span <= 48 * 3600e3 ? 4 * 3600e3 : 864e5;
  const ticks = []; for (let t = Math.ceil(f.from / step) * step; t < f.to; t += step) ticks.push(t);
  const asks = f.rows.filter(r => r.kind === 'ask' || r.kind === 'will-ask').length, held = f.rows.filter(r => r.kind === 'after-you').length;
  const head = f.finish ? `Done about <b>${rel(f.finish - f.from, 'eta')}</b>${f.finish - f.from > 864e5 ? ` <span>(${esc(duration(f.finish - f.from))})</span>` : ''}` : `<b>${plural(asks, 'answer')}</b> from you ${asks === 1 ? 'decides' : 'decide'} when this ends${held ? ` <span>· ${plural(held, 'ticket')} wait behind ${asks === 1 ? 'it' : 'them'}</span>` : ''}`;
  const bar = r => {
    if (r.kind === 'ask') return `<span class="fc-m ask" style="left:0" title="Waits for you now"><b>Needs you now</b></span>`;
    if (r.kind === 'will-ask') return `<span class="fc-m will" style="left:${at(r.a)}" title="Comes to you about ${esc(clock(r.a))}"><b>Comes to you ${esc(clock(r.a))}</b></span>`;
    if (r.a == null) return `<span class="fc-late ${r.kind}">${esc(LATE[r.kind])}${r.by ? ` <i>${esc(r.by)}</i>` : ''}</span>`;
    return `<span class="fc-b ${r.kind}" style="left:${at(r.a)};width:${at(r.b - r.a + f.from)}" title="${esc(`${clock(r.a)} to ${clock(r.b)}`)}"></span>`;
  };
  return `<div class="fc"><p class="fc-h">${head}</p>
    <div class="fc-row fc-axis"><span></span><div class="fc-tr">${ticks.map(t => `<span style="left:${at(t)}">${esc(clock(t))}</span>`).join('')}<span class="now" style="left:0">Now</span></div></div>
    ${f.done ? `<div class="fc-row fc-done"><span>${cellHtml('d')}${plural(f.done, 'ticket')} done</span><div class="fc-tr"></div></div>` : ''}
    ${f.rows.map(r => `<a class="fc-row k-${r.kind}" href="${makeHash({ view: 'outcomes', id: o.id, tab: 'tickets', ticket: r.t.id })}"><span class="fc-n"><span class="id">${esc(r.t.id)}</span><span class="fc-t">${esc(r.t.title ?? r.t.id)}</span></span><div class="fc-tr">${ticks.map(t => `<i class="gl" style="left:${at(t)}"></i>`).join('')}${bar(r)}</div></a>`).join('')}
  </div>`;
}

// o = { id, title, kids, live }. The graph is the home graph's own component (graph.js draws into #graph-canvas), so the two
// look and move alike; the forecast under it says when the rest happens.
export function planTabHtml(o, { runs = [], now, avg, slots = 2, sheet = '', arrange = null } = {}) {
  const kids = o.kids ?? [];
  if (!kids.length) return `<div class="body"><p class="zero">No tickets yet</p></div>`;
  const live = new Set(runs.filter(r => r.ended == null && r.state === 'running').map(r => r.ticket));
  const f = forecast(kids, { now, avg, slots, live, runs });
  return `<div class="body pl">
    <section class="pl-g${sheet ? ' with' : ''}"><div class="gbody"><div class="gcanvas plan" id="graph-canvas" data-own aria-label="Tickets of this outcome by what waits on what"></div>
      <div class="gfloat gcam">${button('sm ghost', `data-act="gfit"`, `Fit <kbd>0</kbd>`)}${arrange ? `<span class="garr">${arrangeHtml(arrange)}</span>` : ''}</div></div>${sheet}</section>
    <section class="sec"><div class="lab">When the rest happens <span>forecast from the last 5 tickets' pace</span></div>${forecastHtml(o, f)}</section></div>`;
}

