// The Home page: a greeting, four figures, then one panel with two views, the Timeline (when each workstream runs dry) and the Slots
// (what each busy slot works on), and the factory's slots in a bar of their own. Pure: data in (model/home-data.js), markup out.
// The page's reads and writes are in ctl/home.js. Every number is derived from the streams and the places, so parts always sum to the whole.
import { esc } from '../ui/html.js';
import { rel } from '../ui/time.js';
import { icon, signSvg, shareIcon } from '../ui/icons.js';
import { cellHtml } from '../ui/cells.js';
import { pauseIconBtn } from '../ui/pause.js';
import { slotCellsHtml } from './slots.js';
import { plural, duration } from '../model/words.js';
import { makeHash } from '../model/route.js';
import { laneHtml, hotChip } from './urgent.js';
import { fixesWord, ticketsWord } from '../model/urgent.js';
import { view } from '../ui/timescale.js';
import { refillLabels, UNITS_PER_HOUR } from '../model/usage-plan.js';
import { atSlots } from '../model/pace.js';
import { button, toolButton } from '../ui/parts.js';

const H = 36e5;
// The options of the draw in hand: demo (sample data: its buttons change the sample in place), pending (writes on their way), moving (the
// row being dragged), movable (the owner's order can be set), busy and slotErr (the machines' slot writes).
let ctx = { when: null, urgent: null, demo: false, pending: {}, moving: null, movable: false, busy: false, slotErr: null, width: 1280 };

// When the work runs out, to the half hour: the queue's times are estimates. The figure at the top and the line on the timeline read the same.
const at = (h, now) => new Date(Math.round((now + h * H) / 18e5) * 18e5).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const pauseBtn = s => pauseIconBtn({ act: ctx.demo ? '' : `ws:${s.paused ? 'resume' : 'pause'}:${s.id}`, busy: !!ctx.pending[`ws:${s.id}`], off: !!s.paused, label: `${s.paused ? 'Resume' : 'Pause'} ${s.name}`, title: s.paused ? 'Resume' : 'Pause' });
const state = s => (s.paused ? 'paused' : s.asks ? 'needs' : 'running');
const num = h => (h > 0 && h < 1 ? '<1' : String(Math.round(h)));
const hrs = h => duration(h * 36e5, 'hours'); // the page counts agent work in hours
const ghosts = (n, one) => Array.from({ length: Math.max(0, n) }, () => one).join('');
// A workstream's own slots: the live page sends the app's `lslot` (ctl/lanes.js), the sample data changes in place (`dslot`).
const wsStep = s => { const b = (n, sign, label, ok) => `<button type="button" class="hx-wstep" data-act="${ctx.demo ? 'dslot' : 'lslot'}:${esc(s.id)}:${n}" aria-label="${label} for ${esc(s.name)}" title="${label}"${ok && !ctx.pending[`slot:${s.id}`] ? '' : ' disabled'}>${sign}</button>`;
  return `<span class="hx-wsteps">${b(s.slots - 1, '−', 'One fewer slot', s.slots > 0)}${b(s.slots + 1, '+', 'One more slot', s.slots < (s.max ?? 40))}</span>`; };
// Ghost cells fill a short row to the longest one, so the column reads as a block. They are fainter than a free slot and say nothing.
// A workstream whose own tickets wait on each other draws the slots it cannot fill as the dashed wells of a held slot, and says why.
const slotCells = (s, longest) => `<span class="hx-cells${s.chain ? ' chain' : ''}">${slotCellsHtml({ slots: s.slots, used: s.used, can: s.chain ? s.peak : s.slots }, 'lcells', `${s.used} of ${s.slots} slots in use${s.chain ? `; its own tickets wait on each other, so it fills ${s.peak} at once` : ''}`)}${ghosts(longest - s.slots, '<i class="hx-ghost" aria-hidden="true"></i>')}</span>`;
const href = s => (ctx.demo ? '#/graph' : makeHash({ view: 'graph', ws: s.id }));
const name = s => `<a class="hname" href="${esc(href(s))}"${s.desc ? ` title="${esc(s.desc)}"` : ''}>${esc(s.name)}</a>`;
// Beside a name: each stop sign that holds work (one press removes it) and the ideas that have no tickets yet.
const SIGNS = 2; // more signs than this show as one with their count, so the name keeps its room
const marks = s => ((s.signs?.length ?? 0) > SIGNS ? `<a class="hx-sign" href="${esc(href(s))}" title="${esc(`${s.signs.length} signs hold work:\n${s.signs.map(x => `${x.id} · ${x.title}`).join('\n')}`)}" aria-label="${s.signs.length} signs hold work in ${esc(s.name)}">${signSvg()}${s.signs.length}</a>` : (s.signs ?? []).map(x => `<button type="button" class="hx-sign" data-act="opause:${esc(x.id)}:off" aria-label="Remove the sign on ${esc(x.id)}" title="${esc(`Sign holds work: ${x.id} · ${x.title}. Remove sign`)}">${signSvg()}</button>`).join(''))
  + (s.room ? `<a class="hx-room" href="#/new" title="Room for work: ${esc(s.name)} ${s.n < s.slots ? 'has slots it cannot fill' : 'runs dry well before the factory'}. Add an outcome" aria-label="Add an outcome to ${esc(s.name)}">${icon('plus', 12)}<span>Add work</span></a>` : '')
  + (s.ideas ? `<a class="hx-idea" href="${esc(href(s))}" title="${plural(s.ideas, 'idea')}" aria-label="${plural(s.ideas, 'idea')}">${icon('lightbulb', 12)}${s.ideas}</a>` : '');
// The grip that moves a row: drag it up or down, or focus it and press the up or down arrow. The order is kept
// in the engine (PUT /api/lanes/order, ctl/lanes.js) and the graph's workstream picker lists the streams in it too.
const grip = s => `<button type="button" class="hgrip" id="hgrip-${esc(s.id)}" data-act="hmove" data-id="${esc(s.id)}" aria-label="Move ${esc(s.name)}: drag, or press the up or down arrow" title="Drag to reorder">${shareIcon('grip', 16)}</button>`;
const title = () => `<h1 class="htitle">${rel(0, 'greet')}</h1>`;
const glow = () => `<div class="hbg" aria-hidden="true">${['a', 'b', 'c', 'd'].map(k => `<div class="hglow hg-${k}"></div>`).join('')}</div>`;
// The factory's slots: a bar of its own under the panel, the machines one below the other, one square for each slot, with − and +.
const step = (p, n, sign, label, ok) => `${toolButton('slstep', `data-act="mslot:${p.id}:${n}" aria-label="${label} on ${esc(p.name)}" title="${label}"${ok && !ctx.busy ? '' : ' disabled'}`, `${sign}`)}`;
// A slot is null (free), 'wait' (added, the engine has not confirmed it: the grey hourglass square) or a running slot [workstream, minutes, title]
// (a fourth item 'leaving' marks the one that goes when its run ends). A machine may also carry note (a line about it), away (the engine does not answer) and err (why a save was refused).
const slotCell = (x, nameOf, away) => {
  if (x === 'wait') return `${cellHtml('p', { cls: 'wait', attrs: 'title="Waiting to start"' })}<em class="hx-wtag${away ? ' away' : ''}">${away ? 'No answer' : 'Waiting'}</em>`;
  if (!x) return cellHtml('n', { attrs: 'title="Free"' });
  const leaving = x[3] === 'leaving';
  return `${cellHtml('r', { cls: leaving ? 'leave' : '', attrs: `title="${esc(`${nameOf(x[0])} • ${x[2]}${leaving ? ' • goes when its run ends' : ''}`)}"` })}${leaving ? '<em class="hx-wtag">Leaving</em>' : ''}`;
};
// One status line at the foot of the strip, always there with its height kept, so a note, a refusal or an away line never moves a row.
const slotStatus = D => { const p = D.places.find(x => x.err) ?? D.places.find(x => x.note); return p?.err ? `<p class="hx-err" role="alert">${esc(p.err)}</p>` : `<p class="hx-note${p?.note ? (p.away ? ' away' : '') : ' idle'}" role="status">${esc(p?.note ?? 'Every slot shown is confirmed.')}</p>`; };
const capacity = (D, nameOf) => {
  const used = D.places.reduce((n, p) => n + p.slots.filter(x => x && x !== 'wait').length, 0), all = D.places.reduce((n, p) => n + p.slots.length, 0), waiting = D.places.reduce((n, p) => n + p.slots.filter(x => x === 'wait').length, 0);
  return `<section class="hx-cap" aria-label="Slots by machine" data-region="capacity"><p class="hx-busy"><b>${used} of ${all}</b><span>${plural(all, 'slot').replace(/^\d+ /, '')} busy</span><small>on the ${D.places.length} machines below</small>${waiting ? `<small class="hx-waiting">${waiting} waiting to start</small>` : '<small class="hx-waiting" aria-hidden="true">&nbsp;</small>'}</p><div class="hx-places">${D.places.map(p => `<div role="group" aria-label="${esc(p.name)}" data-group="machines" data-id="${esc(p.id)}"><span class="hx-pname">${esc(p.name)}${p.away ? '<i class="hx-awaydot" role="img" aria-label="Not answering" title="Outcome Factory does not answer"></i>' : ''}</span><span class="cells">${p.slots.map(x => slotCell(x, nameOf, p.away)).join('')}</span>${step(p, p.slots.length - 1, '−', 'One fewer slot', p.slots.length > (p.id === 'local' ? 1 : 0))}${step(p, p.slots.length + 1, '+', 'One more slot', p.slots.length < (p.max ?? 40))}</div>`).join('')}${slotStatus(D)}</div>${ctx.slotErr ? `<p class="hx-err" role="alert">${esc(ctx.slotErr)}</p>` : ''}</section>`;
};
// The Slots view: one card for each slot, on its machine.
const slotCard = (x, nameOf) => (x ? `<div class="hx-slot" data-state="running" data-ws="${esc(x[0])}" title="${esc(`${x[2]} (${nameOf(x[0])})`)}">${cellHtml('r')}<span><b>${esc(x[2])}</b><em>${esc(nameOf(x[0]))}${x[1] == null ? '' : ` • ${duration(x[1] * 6e4)}`}</em></span></div>` : `<div class="hx-slot free" data-state="free">${cellHtml('n')}<span><b>Free</b></span></div>`);
const floor = (D, nameOf) => D.places.filter(p => p.slots.length).map(p => `<div class="hx-mach" data-group="slot-machines"><h3>${esc(p.name)}</h3><div>${p.slots.map(x => slotCard(x, nameOf)).join('')}${ghosts((4 - p.slots.length % 4) % 4, '<div class="hx-slot ghost" aria-hidden="true"></div>')}</div></div>`).join('');
// What is parked, once: work held by questions, in a paused workstream, or held by something stopped. With the figure of work that
// runs without you, these add up to all open work. The line is left out when nothing is parked.
const parkedLine = by => {
  if (!by || !Number.isFinite(by.all)) return ''; // an engine that does not split what is parked yet
  const parts = [[by.asks, 'held by questions'], [by.paused, 'in paused workstreams'], [by.stopped, 'held by something stopped']].filter(([h]) => h > 0);
  return parts.length ? `<p class="hx-parked" title="${esc(`${hrs(by.running)} runs without you`)}">Parked, of ${hrs(by.all)} open work: ${parts.map(([h, t]) => `<b>${hrs(h)}</b> ${t}`).join(' • ')}${by.problems?.length ? ` • ${esc([...new Set(by.problems.map(x => x.cause))].join('; '))}` : ''}</p>` : '';
};
const fig = (n, label, cls = '', to = null, more = '') => `<${to ? `a href="${to}"` : 'div'} class="hx-figure ${cls}"><b>${n}</b><span>${label}</span>${more}</${to ? 'a' : 'div'}>`;

// − and + at the top right zoom around the middle, Show all goes back (ctl/home.js: hxzoom).
const zoomBtns = () => { const btn = (f, sign, label, ok) => `${toolButton('slstep', `data-act="hxzoom:${f}" aria-label="${label}" title="${label}"${ok ? '' : ' disabled'}`, `${sign}`)}`; return `<div class="hx-zoom" role="group" aria-label="Time line zoom">${view.z > 1.001 ? toolButton('', 'data-act="hxzoom:0"', 'Show all') : ''}${btn(.5, '−', 'Zoom out', view.z > 1.001)}${btn(2, '+', 'Zoom in', true)}</div>`; };

// a. The time line: one track for each workstream, from now to when it runs dry; what your answers add is the dashed part.
// The work nobody has filed yet (model/expected-extra.js), rounded and marked ~: it is an estimate. On the time line it is the fainter end of each stretch.
const about = h => `~${hrs(h)}`;
const extraTip = s => esc(`${about(s.extra.hours)} more expected: ${plural(s.extra.lines, 'open Done-when line')}, at the later tickets each line brought in the last 7 days`);
// Why a workstream pauses, when no other workstream holds it.
const PAUSE = { later: 'Waits for its next try', slot: 'Waits for a free slot', work: 'Waits for earlier work' };
function timeline(D, now) {
  const { streams } = D, name1 = new Map(streams.map(s => [s.id, s.name])), longest = Math.min(10, Math.max(...streams.map(s => s.slots)));
  const ends = Math.max(6, ...streams.map(s => Math.max(s.hours, ...s.waits.map(w => w.to)) + s.held.reduce((n, a) => n + a.hours, 0))), refill = D.unitsPlan?.refills[0]?.at ?? 0;
  const span = Math.max(ends, refill <= ends * 2.5 ? refill * 1.06 : 0) * 1.08, // the hours reach the next refill of the units, unless that would squeeze the work
    seen = span / view.z, // the hours in view
    every = [[60, 24], [30, 12], [14, 6], [7, 3]].find(([h]) => seen > h)?.[1] ?? 1, days = every === 24 ? Math.ceil(seen / 24 / 7) : 1, pct = h => `${(h / span * 100).toFixed(3)}%`, ticks = [], nights = [];
  const day = (k, hr) => { const t = new Date(now); t.setDate(t.getDate() + k); t.setHours(hr, 0, 0, 0); return (t - now) / H; };
  for (let k = 0; k <= span / 24 + 1; k++) {
    for (let hr = 0; hr < 24; hr += every) { const h = day(k, hr), t = new Date(now + h * H), wd = t.toLocaleDateString('en-US', { weekday: 'short' }); if (h > seen * .09 && h < span - seen * .04 && k % days === 0) ticks.push([h, every === 24 ? `${wd} ${t.getDate()}` : `${wd} ${hr === 12 ? 'noon' : `${hr % 12 || 12} ${hr < 12 ? 'AM' : 'PM'}`}`]); }
    const a = Math.max(0, day(k - 1, 22)), b = Math.min(span, day(k, 7)); if (b > a && seen <= 60) nights.push([a, b]);
  }
  // The end of the furthest bar: a line down the page, its time on the axis in place of any tick too near it.
  const last = D.hours > 0 ? D.hours : null, axisPx = Math.max(200, ctx.width <= 760 ? ctx.width - 232 : Math.min(ctx.width, 1600) - 924), clear = ticks.filter(([h]) => h / seen * axisPx > 100 && (last == null || Math.abs(h - last) > seen * Math.max(.13, 150 / axisPx))); // 924 px of the window is not the axis (the left columns, the work column and the margins); 150 px: half the end label and half the widest tick beside it; 100 px from Now: its 25 px label, half the widest tick and a gap
  const pos = (x, y) => `left:${pct(x)};width:calc(${pct(y - x)} - 2px)`, idx = id => streams.findIndex(s => s.id === id);
  const Q = icon('message-circle-question-mark', 14), wide = h => h / seen > .075, len = h => (h < 47.5 ? `${hrs(h)}` : duration(Math.round(h / 24) * 24 * 36e5, 'days'));
  const when = h => new Date(now + h * H).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric' });
  // Proofs of one lane can run at the same time. They share one band: each is drawn, named and pointed at from where the one before it ends.
  const begins = new Map();
  for (const s of streams) {
    const mine = streams.flatMap(o => o.waits.filter(w => w.proof?.lane === s.id).map(w => ({ k: `${w.proof.id}@${w.to}`, from: o.id === s.id ? w.from : w.proof.built ?? 0, to: w.to }))).sort((a, b) => a.to - b.to || a.from - b.from);
    for (const [i, w] of mine.entries()) if (!begins.has(w.k)) begins.set(w.k, Math.min(w.to, Math.max(w.from, ...mine.slice(0, i).map(v => v.to).filter(t => t < w.to - 1e-6), ...[...s.run, ...(s.soon ?? [])].map(q => q[1]).filter(t => t < w.to - 1e-6))));
  }
  const begin = w => begins.get(`${w.proof.id}@${w.to}`) ?? w.from;
  const track = s => {
    // Each stretch is solid for its filed work, then fainter for the work expected in it. The hour stands at the end of the last one.
    const soon = s.soon ?? [], worked = Math.max(0, ...[...s.run, ...soon].map(q => q[1])), end = worked && Math.max(worked, ...s.waits.filter(w => w.proof?.lane === s.id).map(w => w.to)), lastRun = s.run.at(-1), inBar = !!lastRun && lastRun[1] >= end - 1e-6 && wide(lastRun[1] - lastRun[0]);
    // A bar is reached by the keyboard too: it takes focus, says its card in its label, and the card shows on focus as on hover.
    const lab = (small, b, ...more) => ` tabindex="0" role="img" aria-label="${esc([small, b, ...more].filter(Boolean).join('. '))}"`;
    const tip = (small, b, ...more) => `<span class="hx-tip"><small>${esc(small)}</small><b>${esc(b)}</b>${more.filter(Boolean).map(m => `<small>${esc(m)}</small>`).join('')}</span>`;
    const times = (x, y) => (s.paused ? 'Paused: this is how long it would take' : `${x < .02 ? 'Now' : when(x)} to ${when(y)}`);
    const run = s.run.map(([x, y, n, h], i) => (() => { const a = ['Filed work', n ? `${plural(n, 'ticket')}, ${hrs(h)} of agent work` : `${hrs(s.work)} of agent work`, times(x, y)]; return `<span class="hx-bar" style="${pos(x, y)}"${lab(...a)}>${inBar && i === s.run.length - 1 ? `<em>${len(y)}</em>` : ''}</span>${tip(...a)}`; })()).join('')
      + soon.map(([x, y, h]) => { const a = ['Expected, not filed yet', `${about(h ?? s.extra.hours)} of agent work`, times(x, y), 'From its open Done-when lines, at the later tickets each line brought in the last 7 days']; return `<span class="hx-soon" style="${pos(x, y)}"${lab(...a)}></span>${tip(...a)}`; }).join('') + (end && !inBar && !s.held.length ? `<span class="hx-end" style="left:${pct(end)}">${len(end)}</span>` : '');
    // A proof is one line in the lane of the workstream that proves it, as long as it takes at the earliest, with a fingerprint at its middle.
    // When it holds work of another workstream the same line bends into that lane, to where the work can start (bends, below).
    const card = (w, from, more) => `<span class="hx-tip"><small>${esc(`Proof in ${s.name}, ${len(w.to - from)}`)}</small><b>${esc(w.proof.line ?? 'Proof')}</b><span>${esc(String(w.proof.title ?? '').replace(/^Parent: /, ''))}</span><small>Done ${esc(when(w.to))} at the earliest</small>${more ? `<small>${esc(more)}</small>` : ''}</span>`;
    const holds = w => { const l = streams.filter(o => o.id !== s.id && o.waits.some(v => v.proof?.id === w.proof.id && v.to === w.to)).map(o => { const v = o.waits.find(v => v.proof?.id === w.proof.id && v.to === w.to).proof; return `${o.name}${v.n ? ` (${plural(v.n, 'ticket')}, ${hrs(v.work)}, that also wait for an answer from you)` : ''}`; }); return l.length ? `Holds work in ${l.join(' and ')}` : ''; };
    const line = (w, from, bent = '') => `<a class="hx-proof${bent}" href="${esc(href(s))}" style="${pos(begin(w), w.to)}" aria-label="${esc(`Proof in ${s.name}: ${w.proof.line ?? 'proof'}, ${when(w.to)} at the earliest`)}">${w.to - begin(w) > seen * .065 ? `<i class="hx-print">${icon('fingerprint', 14)}</i>` : ''}${card(w, from, holds(w))}</a>`;
    const proof = w => (w.proof.lane === s.id ? line(w, w.from) : '');
    const lent = [...new Map(streams.flatMap(o => (o.id === s.id ? [] : o.waits.filter(w => w.proof?.lane === s.id && !s.waits.some(v => v.proof?.id === w.proof.id && v.to === w.to)).map(w => [`${w.proof.id}@${w.to}`, w])))).values()].map(w => line(w, w.proof.built ?? 0, ' bent')).join('');
    const gap = s.waits.map(w => { if (w.proof) return proof(w); const a = ['Pause', w.after ? `Waits for ${name1.get(w.after)}` : PAUSE[w.why] ?? PAUSE.slot, w.on ? `${w.on.id} · ${w.on.title}` : w.why === 'slot' ? 'Every slot is on work that goes first' : '', `Until ${when(w.to)}`]; return `<span class="hx-gap${w.after ? '' : ' slot'}" style="${pos(w.from, w.to)}"${lab(...a)}></span>${tip(...a)}`; }).join('');
    // One question chip on a row: its own count, or the workstream whose question holds it. As long as all the work the answers free.
    const others = s.held.filter(a => a.from !== s.id), freed = s.held.reduce((n, a) => n + a.hours, 0), x = Math.max(s.hours, ...s.waits.map(w => w.to)), to = x + Math.max(freed, seen * .07);
    const label = [s.asks ? plural(s.asks, 'question') : '', ...others.map(a => `Held by a question in ${name1.get(a.from)}`)].filter(Boolean).join('\n') + (freed ? `\n+${hrs(freed)}` : '');
    const held = s.held.length ? `<a class="hx-more" data-ask="${esc(s.asks || !others.length ? s.id : others[0].from)}" href="#/needs" style="${pos(x, to)}" aria-label="${esc(label)}">${Q}${s.asks || (others.length === 1 && to - x > seen * .18 ? `<span>${esc(name1.get(others[0].from))}</span>` : '')}${wide(s.asks ? (to - x) * .6 : to - x) ? `<em>+${hrs(freed)}</em>` : ''}</a>${tip('Waits for your answer', s.asks ? plural(s.asks, 'question') : `Held by ${others.map(a => name1.get(a.from)).join(' and ')}`, s.asks && others.length ? `Also held by a question in ${others.map(a => name1.get(a.from)).join(' and ')}` : '', freed ? `Your answer frees about ${hrs(freed)} more` : '')}` : '';
    // A question that holds no work still waits for its answer.
    const alone = s.asks && !s.held.length ? `<a class="hx-ask" href="#/needs" style="left:calc(${pct(x)} + ${end && !inBar ? 44 : 8}px)" title="${plural(s.asks, 'question')}">${Q}${s.asks}</a>` : '';
  const holdMarks = s => heldLines.filter(h => h.to === s.id).map(h => { const [a, ...more] = holdWords(h), b = more.pop(); return `<span class="hx-hold${h.at == null ? ' undated' : ''}" style="left:${pct(holdAt(h))}"${lab(a, ...more, b)}></span>${tip('Held by another workstream', a, ...more, b)}`; }).join('');
    return lent + gap + run + held + alone + holdMarks(s);
  };
  // A line from the end of the work waited for to the start of the work that waits, at the hour both share. Rows are 56 px, bars 28.
  const joins = streams.flatMap((s, i) => s.waits.filter(w => w.after).map(w => { const j = idx(w.after), up = j < i, mid = i * 56 + 28, edge = j * 56 + (up ? 42 : 14); return `<b class="${up ? 'up' : ''}" style="left:${pct(w.to)};top:${Math.min(mid, edge)}px;height:${Math.abs(edge - mid)}px"></b>`; })).join('');
  // An outcome that holds up another work stream's outcomes: one line from the row of the blocking outcome to the row it holds, at the hour the
  // blocking outcome ends (with no date yet: at the end of that row's work, drawn dashed). Rows are 56 px.
  const heldLines = (D.holds ?? []).filter(h => idx(h.from) >= 0 && idx(h.to) >= 0), holdAt = h => h.at ?? Math.max(0, streams[idx(h.from)].hours);
  const holdJoins = heldLines.map(h => { const i = idx(h.to), j = idx(h.from), up = j < i, mid = i * 56 + 28, edge = j * 56 + (up ? 42 : 14); return `<b class="hold${up ? ' up' : ''}${h.at == null ? ' undated' : ''}" style="left:${pct(holdAt(h))};top:${Math.min(mid, edge)}px;height:${Math.abs(edge - mid)}px"></b>`; }).join('');
  const holdWords = h => { const n = h.held.length; return [`${(h.blocker.title ?? h.blocker.id).replace(/^Parent: /, '')} holds ${plural(n, 'outcome')} in ${name1.get(h.to)}`, ...h.held.map(x => String(x.title).replace(/^Parent: /, '')), h.at == null ? 'No date yet: a question or a stopped ticket holds it' : `They can start ${when(h.at)} at the earliest`]; };
  // The bend of a proof's line into the lane it holds: round one corner, along, and round the other to where the held work starts. Rows are 56 px.
  const bends = streams.flatMap((s, i) => s.waits.filter(w => w.proof && w.proof.lane !== s.id).map(w => { const j = idx(w.proof.lane); if (j < 0) return ''; const up = j > i ? ' up' : '', top = Math.min(i, j) * 56 + 28, half = Math.abs(i - j) * 28; return `<span class="hx-bend${up}" style="left:calc(${pct(w.to)} - 22px);top:${top + (up ? half - 2 : 0)}px;height:${half + 2}px"></span><span class="hx-bend in${up}" style="left:calc(${pct(w.to)} - 11.5px);top:${top + (up ? 0 : half - 2)}px;height:${half + 2}px"></span>`; })).join('');
  // With an urgent fix running: a stream that holds one says how many; every other stream dims. When they resume is said once, in the Urgent tab.
  const U = ctx.urgent, hot = s => !!U && U.streams.includes(s.id), wait = s => !!U && !hot(s);
  const row = s => `<div class="hx-row ${state(s)}${hot(s) ? ' ug-hot' : ''}${wait(s) ? ' ug-wait' : ''}${s.signs?.length ? ' signs' : ''}${ctx.moving === s.id ? ' moving' : ''}" data-ws="${esc(s.id)}" data-id="${esc(s.id)}" data-state="${state(s)}" data-group="streams">${ctx.movable ? grip(s) : ''}${pauseBtn(s)}<span class="hx-name"><span class="hx-nm">${name(s)}${marks(s)}${hot(s) ? hotChip(U, s.id) : ''}</span>${slotCells(s, longest)}${wsStep(s)}</span><span class="hx-track"><span class="hx-pan">${track(s)}</span></span><span class="hx-work">${s.work ? `${hrs(s.work)}` : ''}${s.extra?.hours ? `<em title="${extraTip(s)}">${about(s.extra.hours)} more</em>` : ''}</span></div>`;
  const off = D.paused || streams.every(s => s.paused);
  return `<div class="hx-row hx-axis">${pauseIconBtn({ act: ctx.demo ? '' : `ws:all:${off ? 'resume' : 'pause'}`, busy: !!ctx.pending?.pause, off, label: off ? 'Resume all' : 'Pause all', title: off ? 'Resume all' : 'Pause all' })}<span class="hx-all">All workstreams</span><span class="hx-track"><span class="hx-pan"><i>Now</i>${clear.map(([h, t]) => `<i style="left:${pct(h)}">${t}</i>`).join('')}${last == null ? '' : `<strong style="left:${pct(last)}" title="All the work that needs no answer from you is done here at the earliest">${D.paused ? len(last) : last > 144 ? when(last) : at(last, now)}</strong>`}</span></span><span class="hx-work">Agent-hours</span></div>
    <div class="hx-rows"><div class="hx-row hx-grid" aria-hidden="true"><span></span><span></span><span class="hx-track"><span class="hx-pan">${nights.map(([a, b]) => `<u style="left:${pct(a)};width:${pct(b - a)}"></u>`).join('')}${ticks.map(([h]) => `<s style="left:${pct(h)}"></s>`).join('')}${last == null ? '' : `<s class="end" style="left:${pct(last)}"></s>`}${joins}${holdJoins}${bends}</span><span class="hx-when" data-own data-now="${now}" data-span="${span}"><em></em></span></span><span></span></div>${streams.map(row).join('')}${usageRows(D, now, span)}</div>`;
}

// ---- When the figures were read, and when they are read next (the engine's times; model/home-data.js whenOf) ------------------------------
// Both are durations that count by themselves (ui/time.js). A figure that changes with the board has no time: it updates on the next change.
const timesHtml = (at, next) => `${rel(at, 'age')}, ${next == null ? 'updates on the next change' : rel(next, 'next')}`;
// The page's line: quiet, one line. While the stream is down the figures stand and their age keeps counting, and it says so.
const whenLine = (when, live) => (when ? `<p class="hx-when">${timesHtml(when.at, when.next)}${live === 'polling' || live === 'offline' ? '<span class="hx-off"> · not live, reading again when the connection returns</span>' : ''}</p>` : '');
// A source's own times, beside its figure, only where they differ from the page's line.
const sourceWhen = id => { const s = ctx.when?.sources.find(x => x.id === id); return s ? `<small class="hx-when" data-source="${esc(id)}">${timesHtml(s.at, s.next)}</small>` : ''; };

// ---- What is left ahead: a chart for the usage units and a thin line for the API credit ----------------------------------------------
const at0 = (points, h) => { let v = points[0][1]; for (const p of points) { if (p[0] > h + 1e-6) break; v = p[1]; } return v; };
// A line over `hours` from now, scaled to what it does in them. A step up is a refill, a step down credit that expires. One account's
// refill is a plain step; more at once show a tiny dot on it for each one past the first. Pointing at the line reads that hour.
function lineHtml(plan, { hours, say }) {
  const seen = [...plan.points.filter(p => p[0] <= hours), [hours, at0(plan.points, hours)]], v = seen.map(p => p[1]), least = Math.min(...v), most = Math.max(...v), room = Math.max(most - least, most * .1, 1);
  const X = h => h / hours * 100, Y = x => 50 - (x - (least + most) / 2) / room * 90;
  const groups = []; for (const r of plan.refills.filter(r => r.at <= hours)) { const g = groups.at(-1); if (g && X(r.at - g.at) < .5) { g.n++; g.add += r.add; } else groups.push({ at: r.at, n: 1, add: r.add }); }
  const dots = groups.flatMap(g => { const top = at0(plan.points, g.at); return Array.from({ length: g.n - 1 }, (_, i) => `<u style="left:${X(g.at).toFixed(2)}%;top:${Y(top - g.add * (i + 1) / g.n).toFixed(2)}%"></u>`); }).join('');
  const n = Math.min(560, Math.round(56 * view.z)), w = 100 / n;
  const hits = Array.from({ length: n }, (_, i) => { const h = (i + .5) * hours / n; return `<i class="hx-hit${(i / n * view.z - view.x) > .5 ? ' left' : ''}" style="left:${(i * w).toFixed(2)}%;width:${w.toFixed(2)}%" data-v="${esc(say(h))}"></i>`; }).join('');
  return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="line" d="${seen.map(([h, x], i) => `${i ? 'L' : 'M'}${X(h).toFixed(2)} ${Y(x).toFixed(2)}`).join('')}"/></svg>${dots}${hits}`;
}
const n0 = v => String(Math.round(v)), usd = v => `$${Math.round(v)}`;
// The usage units as a chart from none to all of them, on the hours of the time line (inside its track, so it moves with it). The aim is to use them
// all: each refill names what it wipes unused, and the row says how much more work would use it. The faint dashed line is what the slots gave when the
// page opened; it shows once a count has changed and goes when the counts are back.
function unitsRow(D, now, hours, hour) {
  const u = D.unitsPlan, was = D.unitsWas, total = D.units.total, X = h => h / hours * 100, Y = v => 100 - Math.min(1, Math.max(0, v / total)) * 100;
  const path = pl => [...pl.points.filter(p => p[0] <= hours), [hours, at0(pl.points, hours)]].map(([h, v], i) => `${i ? 'L' : 'M'}${X(h).toFixed(3)} ${Y(v).toFixed(2)}`).join('');
  const px = ctx.width <= 760 ? ctx.width - 232 : Math.min(ctx.width, 1600) - 520;
  const marks = !Number.isFinite(u.unused) ? '' : refillLabels(u.refills, hours, Math.max(120, px)).map(g => `<em class="hx-lost${g.left ? ' left' : ''}" style="left:${X(g.at).toFixed(3)}%" title="${esc(`Refill ${hour(g.at)}: +${n0(g.add)}, ${n0(g.lost)} wiped unused`)}">${g.text}</em>`).join('');
  const n = Math.min(560, Math.round(56 * view.z)), w = 100 / n, hits = Array.from({ length: n }, (_, i) => `<i class="hx-hit${(i / n * view.z - view.x) > .5 ? ' left' : ''}" style="left:${(i * w).toFixed(3)}%;width:${w.toFixed(3)}%" data-v="${esc(`${hour((i + .5) * hours / n)} • ${n0(at0(u.points, (i + .5) * hours / n))} units left`)}"></i>`).join('');
  const told = Number.isFinite(u.unused), line = path(u), diff = was ? Math.round(u.unused - was.unused) : 0, by = new Date(now + u.by * H).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const third = !told ? '' : was ? (diff ? `${n0(Math.abs(diff))} ${diff < 0 ? 'fewer' : 'more'} go unused than before your change` : 'Same as before your change') : `Room for ${n0(u.unused / UNITS_PER_HOUR)} more agent-hours`;
  return `<div class="hx-row hx-units hx-use"><span></span><span class="hx-name"><span class="hx-uname">Usage units</span><span class="hx-uleft"><b>${n0(D.units.left)}</b> of ${total} left${sourceWhen('units')}</span>${told ? `<strong title="What is left on each account just before its next refill, after the planned work">${n0(u.unused)} will go unused by ${by}</strong>` : ''}<span class="hx-uleft hx-third">${third}</span></span><span class="hx-track hx-plot" data-top="${total}" role="img" aria-label="${esc(`${n0(D.units.left)} of ${total} usage units left${told ? `, ${n0(u.unused)} will go unused by ${by}` : ''}`)}"><span class="hx-pan"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="area" d="${line}L100 100L0 100Z"/>${was ? `<path class="was" d="${path(was)}"/>` : ''}<path class="line" d="${line}"/></svg>${marks}${hits}</span></span><span class="hx-work hx-scale" aria-hidden="true"><i>${total}</i><i>0</i></span></div>`;
}
// The last rows of the time line, on its hours. What comes after its end (credit moves by the month) is named at the right, all of it on hover.
function usageRows(D, now, hours) {
  const hour = h => new Date(now + h * H).toLocaleString('en-US', { weekday: 'short', hour: 'numeric' }), date = h => new Date(now + h * H).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const row = (id, name, left, plan, unit, when, gone = []) => {
    const all = [...plan.refills.map(r => [r.at, `+${unit(r.add)}`]), ...gone.map(r => [r.at, `−${unit(r.lost)} expires`])].sort((a, b) => a[0] - b[0]), next = all.find(([h]) => h > hours);
    const list = all.map(([h, t]) => `${t} ${when(h)}`).join(' • ');
    return `<div class="hx-row hx-units"><span></span><span class="hx-name"><span class="hx-uname">${name}</span><span class="hx-uleft">${left}${sourceWhen(id)}</span></span><span class="hx-track hx-plot" role="img" aria-label="${esc(`${name}: ${list}`)}"><span class="hx-pan">${lineHtml(plan, { hours, say: h => `${hour(h)} • ${unit(at0(plan.points, h))}` })}</span></span><span class="hx-work" title="${esc(list)}">${next ? `${next[1].replace(' expires', '')}<em>${when(next[0])}</em>` : ''}</span></div>`;
  };
  const u = D.unitsPlan, c = D.creditPlan;
  return (u && D.units ? unitsRow(D, now, hours, hour) : '') + (c && D.credit ? row('credit', 'API credit', `<b>${usd(D.credit.usd)}</b>`, c, usd, date, c.expires) : '');
}

// Home before the first read: the same layout as a skeleton, so nothing moves when it fills.
export const homeLoadingHtml = () => `<div class="wshome hx" aria-busy="true" data-state="loading">${glow()}<section class="hhero live">${title()}</section><section class="hx-panel"><div class="skel"></div></section></div>`;

// The pace: work added each hour against what the slots can finish each hour (model/pace.js), over the last 7 days. Under it, a row to try another slot count.
// The count tried lives in the page's state (ctl/home.js `ptry`), so a redraw keeps it; it changes this figure only.
const hoursWord = h => duration(h * 36e5, 'tenths'), slotsWord = n => `${n} ${n === 1 ? 'slot' : 'slots'}`;
function paceFig(p, tryN) {
  if (!p) return '';
  if (!Number.isFinite(p.cells)) return p.ratio == null ? '' : fig(`${p.ratio.toFixed(p.ratio < 10 ? 2 : 0)}×`, 'work added vs capacity', 'pace', null, `<small><b>${hoursWord(p.added)}</b> added • <b>${hoursWord(p.done)}</b> done per hour</small>`); // the engine gave no cells: its own ratio, nothing to try
  const n = tryN ?? p.slots, q = atSlots(p, n); if (q.ratio == null) return '';
  const days = Math.round(p.hours / 24), x = q.ratio.toFixed(q.ratio < 10 ? 2 : 0), moved = n !== p.slots;
  const tip = `Over the last ${duration(days * 864e5, 'days')}: ${hoursWord(p.done)} done each hour with ${p.cells.toFixed(1)} cells running on average. At that rate, ${slotsWord(n)} do ${hoursWord(q.capacity)} each hour.`;
  const row = `<span class="hx-try${moved ? ' moved' : ''}">${toolButton('slstep', `data-act="ptry:${n - 1}" aria-label="Try one fewer slot" title="Try one fewer slot"${n > 1 ? '' : ' disabled'}`, '−')}<button type="button" class="hx-tryn" data-act="ptry:now" title="${moved ? 'Back to the slots on now' : 'The slots on now'}">${moved ? `if ${slotsWord(n)} <i>${p.slots} now</i>` : `${slotsWord(n)} now`}</button>${toolButton('slstep', `data-act="ptry:${n + 1}" aria-label="Try one more slot" title="Try one more slot"`, `+`)}</span>`;
  return fig(`${x}×`, 'work added vs capacity', 'pace', null, `<small title="${esc(tip)}"><b>${hoursWord(p.added)}</b> added • <b>${hoursWord(q.capacity)}</b> capacity per hour</small>${row}`);
}

// The work the factory filed itself while judging (model/self-filed.js), over the last 7 days: the figure is the two parts added, the reviews of
// Done-when lines and the proof checks. The hover gives the tickets and what is still open. Nothing shows when it filed none.
function selfFig(f) {
  if (!f?.n) return '';
  const days = Math.round(f.hours / 24);
  return fig(hrs(f.review + f.proof), 'agent-hours filed while judging', 'self', null, `<small title="${esc(`Over the last ${duration(days * 864e5, 'days')}: ${plural(f.n, 'fix ticket')} from reviews of Done-when lines and from proof checks. ${hoursWord(f.open)} of it is still open.`)}"><b>${hoursWord(f.review)}</b> Done-when • <b>${hoursWord(f.proof)}</b> proofs</small><small>last ${duration(days * 864e5, 'days')}</small>`);
}

// opts: { now, tab ('timeline', 'slots' or 'urgent': that one is there only while an urgent fix is, and falls back to the timeline), pending, msg, moving, busy, slotErr, urgent, when (model/home-data.js whenOf), live (the stream's state), tryN, width (the window's, for the refill labels) }.
export function homeHtml(D, { now, tab = 'timeline', pending = {}, msg = null, moving = null, busy = false, slotErr = null, urgent = null, when = null, live = 'live', tryN = null, width = 1280 } = {}) {
  ctx = { when, urgent, demo: !!D.demo, pending, moving, busy, slotErr, width, movable: !D.demo && D.streams.length > 1 };
  if (tab === 'urgent' && !urgent) tab = 'timeline';
  const frame = body => `<div class="wshome hx" data-state="${D.empty ? "empty" : D.paused ? "paused" : "ready"}" style="--hx-slots:${Math.min(10, Math.max(4, ...D.streams.map(s => s.slots)))}">${glow()}${body}</div>`;
  // With no outcome at all there is nothing to run or pause: the one next step is a first outcome.
  if (D.empty) return frame(`<section class="hhero">${title()}<div class="hsub"><span class="hl">No outcomes yet.</span></div><div class="hcta">${button('acc lg', `href="#/new"`, `New outcome <kbd>c</kbd>`, { tag: 'a' })}</div></section>`);
  const names = new Map(D.streams.map(s => [s.id, s.name])), nameOf = id => names.get(id) ?? 'No workstream';
  const units = D.unitsPlan ? `<small>about <b>${Math.round(D.unitsPlan.uses)}</b> usage units</small>` : '';
  // A headline with expected work in it: the figure is both parts added, and the line under it gives each.
  const parts = (filed, more, tip = '') => `<small${tip ? ` title="${esc(tip)}"` : ''}><b>${hrs(filed)}</b> filed • <b>${about(more)}</b> expected</small>`;
  return frame(`
    <section class="hhero live" data-region="figures" data-state="${live}">${title()}<div class="hx-figures">${fig(hrs(D.dry ?? D.hours), D.paused ? 'without you, once you resume' : `without you, until ${at(D.dry ?? D.hours, now)}`, 'lead', null, (D.hours > (D.dry ?? D.hours) + 1 ? `<small title="The soonest every proof in the way can be met">all done <b>${new Date(now + D.hours * H).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</b> at the earliest</small>` : '') + (urgent ? `<small>${esc(`${fixesWord(urgent.count)} ${urgent.count === 1 ? 'runs' : 'run'} first.${urgent.pushedBack ? ` ${ticketsWord(urgent.pushedBack)} ${urgent.pushedBack === 1 ? 'waits' : 'wait'}.` : ''}`)}</small>` : ''))}${fig(hrs(D.work + (D.extra?.hours ?? 0)), 'agent-hours queued', '', null, (D.extra?.hours ? parts(D.work, D.extra.hours, `Each open Done-when line brings ${D.extra.perLine.toFixed(1)} later tickets, as in the ${D.extra.outcomes} outcomes finished in the last 7 days`) : '') + units)}${fig(`+${hrs((D.freed ?? D.add) + (D.freedMore ?? 0))}`, `agent-hours if you answer ${plural(D.asks, 'question')}`, 'ask', '#/needs', (D.asks && Number.isFinite(D.add) ? `<small title="The clock hours the factory runs without you once every question is answered, against ${hrs(D.dry ?? D.hours)} now"><b>${hrs((D.dry ?? D.hours) + D.add)}</b> without you${D.paused ? '' : `, until ${at((D.dry ?? D.hours) + D.add, now)}`}</small>` : '') + (D.freedMore ? parts(D.freed, D.freedMore) : ''))}${selfFig(D.self)}${paceFig(D.pace, tryN)}</div>${parkedLine(D.by)}${whenLine(when, live)}${msg ? `<p class="hx-err" role="alert">${esc(msg)}</p>` : ''}</section>
    <section class="hx-panel" aria-label="Factory" data-region="factory" data-tab="${tab}"><header><div class="tabs" role="tablist">${[['timeline', 'Timeline'], ['slots', 'Slots'], ...(urgent ? [['urgent', `Urgent <span class="ug-n">${urgent.count}</span>`]] : [])].map(([k, t]) => `<button type="button" role="tab" data-act="hxtab:${k}" aria-selected="${tab === k}">${t}</button>`).join('')}</div>${tab === 'timeline' ? zoomBtns() : ''}</header>${tab === 'slots' ? floor(D, nameOf) : tab === 'urgent' ? laneHtml(urgent) : timeline(D, now)}</section>${capacity(D, nameOf)}`);
}
