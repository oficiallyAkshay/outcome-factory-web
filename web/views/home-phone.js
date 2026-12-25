// Home on a phone (a window under 760 px wide): the same data, address and parts as the desk page (views/home.js), laid out for a thumb.
// In order: can I walk away (the hours and until when), what needs me, the workstreams, the machines' slots, then units and credit.
// A workstream is one row with a bar long enough to read, all on one scale, so the row that runs dry first is the shortest bar. A tap on a row
// opens its sheet (waits, questions, controls); the sheet closes by a swipe down, the close button or Esc (ctl/home-phone.js).
// Pure: data in, markup out. Nothing here depends on hover. Every control is 44 px or more (home-phone.css).
import { esc } from '../ui/html.js';
import { rel } from '../ui/time.js';
import { icon, signSvg } from '../ui/icons.js';
import { cellHtml } from '../ui/cells.js';
import { plural } from '../model/words.js';
import { makeHash } from '../model/route.js';
import { fixesWord, ticketsWord } from '../model/urgent.js';

export const PHONE = 760; // a window narrower than this draws the phone's Home
const H = 36e5;
const at = (h, now) => new Date(Math.round((now + h * H) / 18e5) * 18e5).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const day = (h, now) => new Date(now + h * H).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const dur = h => (h < 59.5 / 60 ? `${Math.round(h * 60)} min` : h < 47.5 ? `${Math.round(h)} h` : `${Math.round(h / 24)} days`);
const n0 = v => String(Math.round(v)), usd = v => `$${Math.round(v)}`;
const state = s => (s.paused ? 'paused' : s.asks ? 'needs' : 'running');
const STATE = { paused: 'Paused', needs: 'Needs you', running: 'Running' };

// The running workstream that runs dry first (the shortest bar), when two or more run.
const firstDry = streams => { const on = streams.filter(s => !s.paused && s.hours > 0); return on.length > 1 ? on.reduce((a, b) => (b.hours < a.hours ? b : a)).id : null; };

// One bar on the shared scale: the stretches it works (solid), a wait for other work or a slot (a thin line), what its questions hold (dashed blue).
function bar(s, span, dry) {
  const pct = h => `${(Math.min(h, span) / span * 100).toFixed(2)}%`, w = (x, y) => `left:${pct(x)};width:${Math.max(0.6, (Math.min(y, span) - Math.min(x, span)) / span * 100).toFixed(2)}%`;
  const run = s.run.map(([x, y]) => `<i class="pg-run" style="${w(x, y)}"></i>`).join('');
  const gaps = s.waits.map(g => `<i class="pg-gap" style="${w(g.from, g.to)}"></i>`).join('');
  const freed = s.held.reduce((n, a) => n + a.hours, 0), x = Math.max(s.hours, ...s.waits.map(g => g.to)), held = freed > 0 ? `<i class="pg-held" style="${w(x, x + freed)}"></i>` : '';
  return `<span class="pg-bar" aria-hidden="true">${gaps}${run}${held}${dry == null ? '' : `<i class="pg-dry" style="left:${pct(dry)}"></i>`}</span>`;
}

const sentence = (s, now, first) => (s.paused ? 'Paused' : s.hours > 0 ? `Runs dry ${at(s.hours, now)} · ${dur(s.hours)}${first ? ' · first' : ''}` : 'Nothing queued');

// A row: name, state, slots and when it runs dry, over its bar. The whole row is the button that opens the sheet.
function row(s, ctx, span, first) {
  const st = state(s);
  return `<button type="button" class="pg-row ${st}${first ? ' first' : ''}" data-act="psheet:${esc(s.id)}" aria-haspopup="dialog" aria-label="${esc(`${s.name}: ${STATE[st]}, ${s.used} of ${s.slots} slots in use. ${sentence(s, ctx.now, first)}. Open`)}">
    <span class="pg-top"><span class="pg-name">${esc(s.name)}</span><span class="pg-st ${st}">${STATE[st]}</span></span>
    <span class="pg-meta"><span>${s.used} of ${s.slots} slots</span>${s.asks ? `<span class="pg-q">${icon('message-circle-question-mark', 14)}${plural(s.asks, 'question')}</span>` : ''}</span>
    ${bar(s, span, ctx.dry)}
    <span class="pg-when">${esc(sentence(s, ctx.now, first))}</span></button>`;
}

// The sheet of one workstream: its waits, its questions and its controls, in the lower half of the screen where a thumb is.
function sheet(s, ctx, nameOf) {
  const demo = ctx.demo, id = esc(s.id), href = demo ? '#/graph' : makeHash({ view: 'graph', ws: s.id }), st = state(s);
  const busy = !!ctx.pending[`ws:${s.id}`], slotBusy = !!ctx.pending[`slot:${s.id}`], act = demo ? '' : `ws:${s.paused ? 'resume' : 'pause'}:${s.id}`;
  const waits = s.waits.map(g => `<li>${esc(g.proof ? `Waits for a proof: ${g.proof.line ?? 'proof'}` : g.after ? `Waits for ${nameOf(g.after)}` : 'Waits for a free slot')}<small>${esc(`from ${dur(g.from)} to ${dur(g.to)} from now`)}</small></li>`).join('');
  const heldBy = s.held.filter(a => a.from !== s.id).map(a => `<li>${esc(`Held by a question in ${nameOf(a.from)}`)}<small>${esc(`${dur(a.hours)} of work`)}</small></li>`).join('');
  const own = s.asks ? `<li>${esc(plural(s.asks, 'question'))} ${s.asks === 1 ? 'waits' : 'wait'} for you<small>${esc(`${dur(s.held.filter(a => a.from === s.id).reduce((n, a) => n + a.hours, 0))} of work waits on them`)}</small></li>` : '';
  const step = (n, sign, label, ok) => `<button type="button" class="pg-btn pg-step" data-act="${demo ? 'dslot' : 'lslot'}:${id}:${n}" aria-label="${label} for ${esc(s.name)}"${ok && !slotBusy ? '' : ' disabled'}>${sign}</button>`;
  const signs = (s.signs ?? []).map(x => `<button type="button" class="pg-btn wide" data-act="opause:${esc(x.id)}:off">${signSvg()}<span>Remove the sign on ${esc(x.id)}</span></button>`).join('');
  return `<div class="pg-scrim" data-act="psheet:"></div>
  <div class="pg-sheet" role="dialog" aria-modal="true" aria-labelledby="pg-sh-t" id="pg-sheet" tabindex="-1">
    <div class="pg-grab" data-grab><i></i></div>
    <header data-grab><div><h2 id="pg-sh-t">${esc(s.name)}</h2><p class="pg-st ${st}">${STATE[st]} · ${esc(sentence(s, ctx.now, false))}</p></div><button type="button" class="pg-btn pg-x" data-act="psheet:" aria-label="Close">${icon('x', 18)}</button></header>
    <div class="pg-body">
      <section aria-label="Controls"><button type="button" class="pg-btn wide big${s.paused ? ' acc' : ''}" data-act="${esc(act)}"${busy || demo ? ' disabled' : ''} aria-pressed="${!!s.paused}">${s.paused ? 'Resume' : 'Pause'} ${esc(s.name)}</button>
        <div class="pg-slots"><span>Slots<small>${s.used} in use of ${s.slots}</small></span>${step(s.slots - 1, '−', 'One fewer slot', s.slots > 0)}<b aria-live="polite">${s.slots}</b>${step(s.slots + 1, '+', 'One more slot', s.slots < (s.max ?? 40))}</div>${signs}</section>
      ${own ? `<section aria-label="Questions"><h3>Questions</h3><ul>${own}</ul><a class="pg-btn wide acc" href="#/needs">Answer ${plural(s.asks, 'question')}</a></section>` : ''}
      ${waits || heldBy ? `<section aria-label="Waits"><h3>Waits</h3><ul>${waits}${heldBy}</ul></section>` : ''}
      <section class="pg-links"><a class="pg-btn wide" href="${esc(href)}">Open the graph</a>${s.room ? '<a class="pg-btn wide" href="#/new">Add work here</a>' : ''}</section>
    </div></div>`;
}

const fig = (b, label, cls = '', small = '') => `<div class="pg-fig ${cls}"><b>${b}</b><span>${label}</span>${small}</div>`;

// The factory's slots, machine by machine, with − and + a thumb can press.
function machines(D, nameOf, ctx) {
  const used = D.places.reduce((n, p) => n + p.slots.filter(Boolean).length, 0), all = D.places.reduce((n, p) => n + p.slots.length, 0);
  const step = (p, n, sign, label, ok) => `<button type="button" class="pg-btn pg-step" data-act="mslot:${p.id}:${n}" aria-label="${label} on ${esc(p.name)}"${ok && !ctx.busy ? '' : ' disabled'}>${sign}</button>`;
  return `<section class="pg-sec" aria-labelledby="pg-h-m"><h2 id="pg-h-m">Machines <small>${used} of ${all} slots busy</small></h2><div class="pg-card">${D.places.map(p => `<div class="pg-mach" role="group" aria-label="${esc(p.name)}"><span class="pg-mn"><b>${esc(p.name)}</b><small>${p.slots.filter(Boolean).length} of ${p.slots.length} busy</small></span>${step(p, p.slots.length - 1, '−', 'One fewer slot', p.slots.length > (p.id === 'local' ? 1 : 0))}${step(p, p.slots.length + 1, '+', 'One more slot', p.slots.length < (p.max ?? 40))}<span class="cells pg-mc" role="img" aria-label="${esc(p.slots.map(x => (x ? `${nameOf(x[0])}: ${x[2]}` : 'free')).join('; ') || 'no slots')}">${p.slots.map(x => cellHtml(x ? 'r' : 'n')).join('')}</span></div>`).join('')}${ctx.slotErr ? `<p class="pg-err" role="alert">${esc(ctx.slotErr)}</p>` : ''}</div></section>`;
}

// Units and credit: what is left, and what will go unused.
function usage(D, now) {
  const u = D.unitsPlan && D.units ? D.units : null, c = D.credit;
  if (!u && !c) return '';
  const next = D.creditPlan?.refills?.[0];
  return `<section class="pg-sec" aria-labelledby="pg-h-u"><h2 id="pg-h-u">Units and credit</h2><div class="pg-card pg-use">${u ? `<div class="pg-u"><span>Usage units</span><b>${n0(u.left)}<small> of ${u.total} left</small></b><meter min="0" max="${u.total}" value="${Math.max(0, Math.min(u.total, u.left))}" aria-label="Usage units left"></meter><small>${n0(D.unitsPlan.unused)} will go unused by ${esc(day(D.unitsPlan.by, now))}</small></div>` : ''}${c ? `<div class="pg-u"><span>API credit</span><b>${usd(c.usd)}</b>${next ? `<small>Next refill +${usd(next.add)} ${esc(day(next.at, now))}</small>` : ''}</div>` : ''}</div></section>`;
}

// ctx: { now, demo, pending, msg, busy, slotErr, urgent, when, live, sheet (the id of the open sheet) }.
export function phoneHtml(D, ctx) {
  const { now } = ctx;
  const names = new Map(D.streams.map(s => [s.id, s.name])), nameOf = id => names.get(id) ?? 'No workstream';
  const open = ctx.sheet ? D.streams.find(s => s.id === ctx.sheet) : null;
  const wrap = body => `<div class="wshome hx hxp${open ? ' sheeted' : ''}">${body}</div>`;
  if (D.empty) return wrap(`<section class="pg-hero"><h1>${rel(0, 'greet')}</h1><p class="pg-sub">No outcomes yet.</p><a class="pg-btn wide acc" href="#/new">New outcome</a></section>`);
  const lead = D.dry ?? D.hours, ends = Math.max(6, ...D.streams.map(s => Math.max(s.hours, ...s.waits.map(g => g.to)) + s.held.reduce((n, a) => n + a.hours, 0))), span = ends * 1.04;
  const first = firstDry(D.streams), U = ctx.urgent, c = { ...ctx, dry: lead > 0 ? lead : null };
  const asks = D.asks > 0
    ? `<a class="pg-need" href="#/needs"><span class="pg-need-n">${D.asks}</span><span class="pg-need-t"><b>${D.asks === 1 ? 'Question needs' : 'Questions need'} you</b><small>+${dur(D.freed ?? D.add)} of agent-hours if you answer</small></span><span class="pg-chev" aria-hidden="true">›</span></a>`
    : '<p class="pg-clear">Nothing needs you now.</p>';
  const parts = D.by ? [[D.by.asks, 'held by questions'], [D.by.paused, 'in paused workstreams'], [D.by.stopped, 'held by something stopped']].filter(([h]) => h > 0) : [];
  return wrap(`
    <section class="pg-hero live" aria-label="Can you walk away"><h1>${rel(0, 'greet')}</h1>
      ${fig(dur(lead), D.paused ? 'without you, once you resume' : `without you, until ${at(lead, now)}`, 'lead', (D.hours > lead + 1 ? `<small>all done ${esc(day(D.hours, now))} at the earliest</small>` : '') + (U ? `<small>${esc(`${fixesWord(U.count)} ${U.count === 1 ? 'runs' : 'run'} first.${U.pushedBack ? ` ${ticketsWord(U.pushedBack)} ${U.pushedBack === 1 ? 'waits' : 'wait'}.` : ''}`)}</small>` : ''))}
      <p class="pg-sub">${n0(D.work)} agent-hours queued${D.unitsPlan ? `, about ${n0(D.unitsPlan.uses)} usage units` : ''}</p>
      ${parts.length ? `<p class="pg-sub">Parked: ${parts.map(([h, t]) => `<b>${dur(h)}</b> ${t}`).join(' · ')}</p>` : ''}
      ${ctx.msg ? `<p class="pg-err" role="alert">${esc(ctx.msg)}</p>` : ''}</section>
    <section class="pg-sec" aria-label="What needs you">${asks}</section>
    <section class="pg-sec" aria-labelledby="pg-h-w"><h2 id="pg-h-w">Workstreams <small>one scale, the shortest bar runs dry first</small></h2>
      <div class="pg-scale" aria-hidden="true"><span>Now</span><span>${dur(span)}</span></div>
      <div class="pg-rows">${D.streams.map(s => row(s, c, span, s.id === first)).join('')}</div></section>
    ${machines(D, nameOf, ctx)}${usage(D, now)}
    ${D.pace && Number.isFinite(D.pace.ratio) ? `<p class="pg-foot">Work added vs capacity: <b>${D.pace.ratio.toFixed(D.pace.ratio < 10 ? 2 : 0)}×</b></p>` : ''}
    ${ctx.when ? `<p class="pg-foot">${rel(ctx.when.at, 'age')}${ctx.live === 'polling' || ctx.live === 'offline' ? ' · not live, reading again when the connection returns' : ''}</p>` : ''}
    ${open ? sheet(open, ctx, nameOf) : ''}`);
}
