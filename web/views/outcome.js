// An outcome's page: the head and tabs, the overview (goal, done-when line cards, running rows) and the tickets table.
import { icon } from '../ui/icons.js';
import { forYou, stateWords, STAGE_WORD } from '../model/cells.js';
import { FY } from '../ui/fy.js';
import { trimShared, plural, shortDay } from '../model/words.js';
import { runEndWord } from '../model/runs.js';
import { activity } from '../model/activity.js';
import { openQuestion, options } from '../model/questions.js';
import { FINAL_WAIT, bareTitle, namedTickets, lineOutcome, lineShown, proofNow } from '../model/outcomes.js';
import { cellHtml, cells } from '../ui/cells.js';
import { esc } from '../ui/html.js';
import { unlink } from '../model/text.js';
import { rel, runDur } from '../ui/time.js';
import { outHref, outcomeMarks, stageCell } from './shared.js';
import { deepKids, holdsOutcomes, isMoving, asksOf } from '../model/tree.js';
import { TICKET_GROUPS } from '../model/lists.js';
import { markHtml, guides } from '../ui/marks.js';
import { nestLines, bareDetail } from '../model/card.js';
import { button, chip } from '../ui/parts.js';

// ---- Head -------------------------------------------------------------------------------------------------

const holdDot = asks => `<span class="hd ${asks ? 'w' : ''}"></span>`;
function ongoingLine(o) {
  const word = o.asks.length ? 'Needs you' : 'Holding';
  const state = o.lines.length ? `${o.met} of ${plural(o.lines.length, 'line')} holding` : 'Ongoing';
  return `${holdDot(o.asks.length)}<span><b>${word}</b> · ${state}${o.running.length ? ' · Checking' : ''}</span>`;
}
function doneLine(o, now, byOut, side, ctx) {
  const when = o.reached ? '<b>Reached</b>' : o.finalWait ? `<b>${esc(FINAL_WAIT)}</b>` : o.left != null ? `<b>Done about ${rel(o.left, 'eta')}</b>` : o.n ? '' : '<span>No tickets yet</span>';
  const m = o.n ? outcomeMarks(o, { byOut, ctx }) : null;
  return `${o.n ? `<a class="strip" href="${side ? '#' : outHref(o.id, 'tickets')}" data-act="gstrip:${esc(o.id)}" title="Open the tickets">${cells(m.seg, 30, { ids: m.ids })}</a>` : ''}${when}`;
}
function headTabs(o, tab, runsN, side, byOut) {
  const asks = asksOf(o, { byOut }).length;
  return [['overview', 'Overview'], ...(asks || tab === 'needs' ? [['needs', 'Needs you', asks]] : []), ...(side ? [] : [['plan', 'Plan']]),
    ['tickets', 'Tickets', o.n], ['activity', 'Activity', runsN], ['chat', 'Chat']];
}
const tabLink = (o, side, tab) => ([k, l, n]) => {
  const act = side ? ` data-act="gtab:${k}"` : '';
  return `<a href="${side ? '#' : outHref(o.id, k)}"${act} ${k === tab ? 'aria-current="page"' : ''}>${l}${n ? `<span>${n}</span>` : ''}</a>`;
};
export const closeTools = () => `<div class="gside-tools">${button('sm ghost gside-x', `data-act="gside:close" aria-label="Close"`, `${icon('x', 14)}`)}</div>`;

// side: drawn in the graph's outcome pane, where a tab switches in place (data-act="gtab:…") and Plan is left out,
// because the graph beside it already is the plan. now: the clock for "Done about"; byOut: outcome id to outcome;
// ctx: what the page knows (the answers being read), so the strip draws the same cells as the rail.
export function headHtml(o, tab, runsN, { side = false, now, byOut = {}, ctx = null } = {}) {
  const line = o.ongoing ? ongoingLine(o) : doneLine(o, now, byOut, side, ctx);
  const tabs = headTabs(o, tab, runsN, side, byOut);
  return `<div class="phead">${side ? closeTools() : ''}<span class="id">${esc(o.id)}</span><h1>${esc(o.title)}</h1><div class="pr">${line}</div></div>
    <nav class="ptabs" aria-label="Outcome">${tabs.map(tabLink(o, side, tab)).join('')}</nav>`;
}

// ---- Goal and the lines' tickets --------------------------------------------------------------------------

// The goal in a sentence or two: the body's "Summary:" line, else the first paragraph under "Goal", else its first plain paragraph.
export function goalText(body) {
  const md = String(body ?? '');
  const strip = x => unlink(x).replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
  const sum = md.match(/^\s*summary:\s*(.+)$/im);
  const goal = md.match(/^\s*#+\s*goal\s*\n+([\s\S]*?)(\n\s*\n|\n\s*#|$)/im);
  const first = md.split(/\n\s*\n/).map(x => x.trim()).find(x => x && !/^(#|[-*] |\w[\w ]{0,20}:\s|#*\s*(done|kept true) when\b)/i.test(x));
  return strip(goal?.[1] ?? sum?.[1] ?? first ?? ''); // the whole goal, across the full width
}

// The tickets whose titles share at least two content words with a done-when line: the work toward that line.
const STOP = new Set('with that this from when then they them have each every into only same done true when what which their there about after before shows show test tests text'.split(' '));
const words = x => new Set(String(x ?? '').toLowerCase().match(/[a-z][a-z0-9-]{3,}/g)?.filter(w => !STOP.has(w)) ?? []);
// The tickets a done-when line is about. A line that names child ticket ids ("... are Done (A-23)") is about
// exactly those; otherwise the children whose titles share two or more words with the line.
// A named child that is itself an outcome stands for its own tickets.
export function lineKids(line, o, byOut = {}, n = null) {
  if (n != null && o.kids.some(k => Number.isInteger(k.line))) return o.kids.filter(k => k.line === n && k.stage !== 'cancelled');
  return namedTickets(line, o, byOut) ?? relatedTo(line, o.kids);
}
export function relatedTo(line, kids) {
  const w = words(line);
  const score = k => { const kw = words(k.title); return [k, [...w].filter(x => kw.has(x)).length]; };
  return kids.map(score).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => k);
}

// ---- Needs you, as counts ---------------------------------------------------------------------------------

// How many, of which kind, the oldest wait, and how much work waits behind them (blocked, directly or down a chain).
export function needsSummary(o, detail = {}, now) {
  const kinds = {}; let oldest = now;
  for (const t of o.asks) {
    const q = openQuestion(detail[t.id]?.entries ?? []);
    const k = q ? (options(q).length ? 'Pick one' : 'Answer') : 'Review';
    kinds[k] = (kinds[k] ?? 0) + 1;
    oldest = Math.min(oldest, q?.at ?? t.updated ?? now);
  }
  const held = new Set(), next = [...o.asks.map(t => t.id)];
  while (next.length) {
    const id = next.pop();
    for (const k of o.kids) if (k.stage !== 'done' && !held.has(k.id) && (k.blockers ?? []).includes(id)) { held.add(k.id); next.push(k.id); }
  }
  return { since: oldest, n: o.asks.length, kinds: Object.entries(kinds).sort((a, b) => b[1] - a[1]), wait: now - oldest, blocks: held.size, first: o.asks[0]?.id ?? null };
}
function needsCard(o, detail, now, side = false) {
  const s = needsSummary(o, detail, now);
  const facts = `<dl class="ns-facts"><div><dt>Oldest wait</dt><dd>${rel(s.since, 'dur')}</dd></div><div><dt>Work held back</dt><dd>${s.blocks ? plural(s.blocks, 'ticket') : 'None'}</dd></div></dl>`;
  const go = button('acc sm', `href="${side ? '#' : outHref(o.id, 'needs', s.first)}"${side ? ` data-act="gq:${esc(s.first)}"` : ''}`, 'Start with the oldest <kbd>↩</kbd>', { tag: 'a' });
  return `<section class="needs-sum" aria-label="Needs you"><div class="ns-top"><b>${s.n}</b><span>${s.n === 1 ? 'thing needs' : 'things need'} you</span></div>
    <div class="ns-kinds">${s.kinds.map(([k, n]) => `<span><b>${n}</b> ${esc(k.toLowerCase())}</span>`).join('')}</div>
    ${facts}
    ${go}</section>`;
}

// ---- Done-when line cards ---------------------------------------------------------------------------------

// Done when as a checklist: each line is a card that opens on its evidence (met), its gap (not met) or its progress (watched:
// the engine holds it at wait). Each line shows its date; a watched line also shows its next look, last value and method.
// One look for one thing: the line's mark is the outcome card's (ui/marks.js markHtml, from the
// engine's line state only), lines nest under their parents with the card's guides, and its hover opens the card's line card
// (card/hover.js), so the Proof and After rows never show here.
function lineWord(o, l, rel, rd) {
  if (l.held && !l.met) return 'Needs refiling';
  if (o.ongoing) return l.met ? 'Holding' : 'Slipped';
  return l.met ? 'Met' : l.watch ? 'Watched' : rel.length ? `${rd} of ${rel.length}` : 'Not met';
}
// Only what the count does not already say.
function lineSay(o, l, rel, rd, byOut) {
  if (l.met) return rel.length ? '' : 'Marked met on the outcome.';
  if (l.reasonSay) return l.reasonSay; // the engine's reason nothing of the line runs, in the card's words
  if (l.watch) return '';
  if (rel.length && rd === rel.length) return 'Its tickets are done. The line itself is not checked yet.';
  if (rel.length) return '';
  return holdsOutcomes(o, byOut) ? 'Its child outcomes work toward this line.' : 'No ticket works on this line yet.';
}
const lineDate = l => `<span class="dw-dt" title="The line's date">${l.date != null ? esc(shortDay(l.date)) : ''}</span>`;
function lineWatch(l) {
  if (!l.watch) return '';
  const fact = (k, v) => (v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '');
  return `<dl class="dw-f">${fact('Next look', l.next != null ? rel(l.next, 'when') : '')}${fact('Last value', l.now ? esc(l.now) : '')}${fact('Method', l.method ? esc(l.method) : '')}</dl>`;
}
const lineValue = (l, m) => (l.now ? `<span class="val">${esc(l.now)}${m?.target != null ? ` <span>of ${esc(m.target)}${esc(m.unit ?? '')}</span>` : ''}</span>` : '');
function lineChart(o, m) {
  if (!m?.series?.length) return '';
  return `<div class="chart" data-chart="${esc(JSON.stringify({ ...m, tip: o.live.length ? m.tip : undefined }))}"></div>`;
}
function lineTickets(o, rel) {
  if (!rel.length) return '';
  const short = trimShared(rel.map(k => bareTitle(k.title ?? k.id)));
  const row = (k, j) => `<a href="${outHref(o.id, 'tickets', k.id)}" title="${esc(bareTitle(k.title ?? k.id))}">${stageCell(k)}<span>${esc(short[j])}</span>`
    + `<span class="f">${esc(stateWords(k))}</span></a>`;
  return `<div class="dw-t">${rel.map(row).join('')}</div>`;
}
// A line's detail without a Proof or After row the engine has not taken off yet: the hover card says them in words.
function lineCard(o, l, i, metrics, byOut, tree) {
  const m = metrics?.find(x => x.line === i);
  const rel = lineKids(l.text, o, byOut, i + 1), rd = rel.filter(k => k.stage === 'done').length;
  const state = l.met ? 'met' : l.watch ? 'watch' : 'gap';
  const say = lineSay(o, l, rel, rd, byOut);
  const child = lineOutcome(l.text, o, byOut);
  const label = child ? `<a class="dw-x" href="${outHref(child)}">${esc(lineShown(l.text))}</a>` : `<span class="dw-x">${esc(lineShown(l.text))}</span>`;
  const open = !l.met && i === o.lines.findIndex(x => !x.met) ? 'open' : '';
  const d = bareDetail(l.detail), detail = d ? `<p class="dw-d">${esc(d)}</p>` : '';
  const sayP = say ? `<p><b>${l.met ? 'Evidence' : 'Gap'}.</b> ${esc(say)}</p>` : '';
  const mark = markHtml({ proof: proofNow(l), ok: !!l.met && rel.every(k => k.stage === 'done') });
  return `<details class="dw ${state}${tree ? ' tree' : ''}"${tree ? ` style="--d:${tree.d}"` : ''} ${open}><summary class="dw-r" data-of="${esc(o.id)}" data-line="${i + 1}" data-proof="${esc(o.id)}:${i + 1}">${guides(tree)}${mark}${label}${lineValue(l, m)}${lineDate(l)}<span class="dw-s">${esc(lineWord(o, l, rel, rd))}</span></summary>
      <div class="dw-b">${detail}${lineWatch(l)}${sayP}${lineChart(o, m)}${lineTickets(o, rel)}</div></details>`;
}
const lineCards = (o, metrics, byOut) => {
  const rows = nestLines(o.lines.map((_, i) => ({ i })), o.lines.map((_, i) => i + 1), o.lines);
  return `<div class="dwl">${rows.map(r => lineCard(o, o.lines[r.i], r.i, metrics, byOut, r.tree)).join('')}</div>`;
};

// ---- Running list -----------------------------------------------------------------------------------------

// The running list, after an in-progress rail: one compact row per ticket, led by its square cell (a running ticket's cell
// carries the travelling light; a ticket the tracker marks in progress with no run is the same cell, still), the title, the id under
// it, and the time it has run on the right. Engine runs come first; then tickets that wait on a check or have no run. Used by the
// outcome page and the graph panel, so the two cannot drift. Nothing to list means no rows (the section hides).
function runRow({ href, kind, title, id, job, right }) {
  const text = `<span class="rt"><span class="rn">${esc(title)}</span><span class="k">${esc([id, job].filter(Boolean).join(' · '))}</span></span>`;
  return `<a class="rr ${kind}${right ? '' : ' nt'}" href="${href}">${cellHtml(kind)}${text}${right ? `<span class="rd">${right}</span>` : ''}</a>`;
}
const runRows = (items, max) => items.slice(0, max).map(runRow).join('') + (items.length > max ? `<p class="zero">+${items.length - max} more</p>` : '');
// The outcomes inside an outcome that holds outcomes: one row each, with its state and how much of it is done.
function childRow(c, byOut) {
  const ks = deepKids(c, { byOut }), n = ks.length, d = ks.filter(t => t.stage === 'done').length, q = asksOf(c, { byOut }).length;
  const moving = isMoving(c, { byOut }), failed = ks.some(t => t.stage === 'stopped');
  const kind = c.reached ? 'd' : q ? 'q' : moving ? 'r' : failed ? 'x' : 'n';
  const job = q ? plural(q, 'question') : c.reached ? 'Reached' : moving ? 'Running' : failed ? 'A run failed' : '';
  return runRow({ href: outHref(c.id), kind, title: bareTitle(c.title ?? c.id), id: c.id, job, right: n ? esc(`${d}/${n}`) : '' });
}
function childRows(o, byOut) {
  if (!holdsOutcomes(o, byOut)) return '';
  const rows = o.kids.filter(k => byOut[k.id] && byOut[k.id] !== o).map(k => childRow(byOut[k.id], byOut));
  return rows.length ? `<section class="sec"><div class="lab">Outcomes inside <span>${rows.length}</span></div><div class="runs">${rows.join('')}</div></section>` : '';
}
function runningRows(o, now) {
  const link = t => outHref(o.id, 'tickets', t.id);
  const live = o.live.map(({ t, run }) => ({ href: link(t), kind: 'r', title: bareTitle(t.title ?? t.id), id: t.id, job: run.job, right: rel(run.started, 'dur') }));
  const ids = new Set(o.live.map(l => l.t.id));
  const waits = o.kids.filter(k => k.stage === 'held' && !ids.has(k.id)).map(t => [t, stateWords(t)]);
  const noRun = o.running.filter(k => !ids.has(k.id)).map(t => [t, 'No run']);
  const idle = [...waits, ...noRun].map(([t, w]) => ({ href: link(t), kind: 'p', title: bareTitle(t.title ?? t.id), id: t.id, job: w }));
  return runRows(live, 4) + runRows(idle, 4);
}

// ---- Overview ---------------------------------------------------------------------------------------------

const SINCE_KINDS = ['Shipped', 'Learned', 'Asked', 'Answered', 'Failed'];
const sinceRow = i => `<div class="it2"><span class="k">${esc(i.kind)}</span><span>${esc(i.text)}</span></div>`;
function sinceSection(o, { detail, runs, now, seen }) {
  const openAsks = new Set(o.asks.map(t => unlink(openQuestion(detail[t.id]?.entries ?? [])?.body?.text)).filter(Boolean)); // as the feed words it
  const kidDetail = Object.fromEntries(o.kids.map(k => [k.id, detail[k.id]]));
  const since = activity(kidDetail, runs.filter(x => o.kids.some(k => k.id === x.ticket)), { now })
    .flatMap(d => d.items)
    .filter(i => i.at > seen && SINCE_KINDS.includes(i.kind) && !(i.kind === 'Asked' && openAsks.has(i.text))) // an open question is counted under Needs you already
    .slice(0, 3);
  if (!since.length) return '';
  return `<section class="sec"><div class="lab">Since you looked ${seen ? `<span>${rel(seen, 'ago')}</span>` : ''}</div>${since.map(sinceRow).join('')}</section>`;
}
function doneWhenSection(o, metrics, byOut) {
  if (!o.lines.length) return '';
  const lab = `${o.ongoing ? 'Kept true when' : 'Done when'} <span>${o.met} of ${o.lines.length} ${o.ongoing ? 'holding' : 'met'}</span>`;
  return `<section class="sec"><div class="lab">${lab}</div>${lineCards(o, metrics, byOut)}</section>`;
}
function runningSection(o, now) {
  const running = runningRows(o, now);
  if (!running) return '';
  const lab = `${o.ongoing ? 'Checking' : o.live.length ? 'Running' : 'In progress'} ${o.live.length ? `<span>${o.live.length}</span>` : ''}`;
  return `<section class="sec"><div class="lab">${lab}</div><div class="runs">${running}</div></section>`;
}
export function overviewHtml(o, { detail = {}, metrics = null, runs = [], now, seen = 0, side = false, byOut = {} }) {
  const asks = asksOf(o, { byOut }), o0 = o; o = { ...o, asks };
  const goal = goalText(o.head.body); // the engine's explain text is a status ("running now"), not the goal
  return `<div class="body"><div class="ov"><div class="col">
    ${goal ? `<p class="ogoal">${esc(goal)}</p>` : ''}
    ${doneWhenSection(o, metrics, byOut)}
    ${!goal && !o.lines.length ? '<p class="zero">No goal yet</p>' : ''}
  </div><div class="col side">
    ${o.asks.length ? needsCard(o, detail, now, side) : ''}
    ${childRows(o0, byOut)}
    ${runningSection(o, now)}
    ${sinceSection(o, { detail, runs, now, seen })}
  </div></div></div>`;
}

// ---- Chat ---------------------------------------------------------------------------------------------------
// The Chat tab's box. It is the page's own island (data-own): web/chat.js mounts the AI SDK chat into it after the draw, and the
// patcher never touches what it draws. The id is the outcome's, so another outcome gets a new box and a fresh session.
export const chatHtml = o => `<div class="body chat"><div class="of-chat" id="chat-${esc(o.id)}" data-own data-chat="${esc(o.id)}" data-title="${esc(o.title)}"><p class="chat-wait">Opening the chat</p></div></div>`;

// ---- Tickets table ----------------------------------------------------------------------------------------

const CHIPS = [['all', 'All'], ['needs', STAGE_WORD.waiting], ['running', STAGE_WORD.running], ['next', STAGE_WORD.ready], ['done', STAGE_WORD.done], ['stopped', STAGE_WORD.stopped]];
function filterChips(o, filter) {
  const count = k => o.kids.filter(TICKET_GROUPS[k]).length;
  const one = ([k, l]) => chip(`data-act="tfilter:${k}" aria-pressed="${k === filter}"`, `${l}${k === 'all' ? '' : ` ${count(k)}`}`);
  return CHIPS.filter(([k]) => k === 'all' || count(k)).map(one).join('');
}
function runCell(rs, now) {
  if (!rs.length) return '<span class="f">–</span>';
  const sorted = [...rs].sort((a, b) => b.started - a.started), r = sorted[0];
  return `${rs.length} <span class="f">· ${esc(runEndWord(r))} ${runDur(r)}</span>`;
}
const openBlockers = (t, o, open) => (t.blockers ?? []).filter(x => open.has(x) || !o.kids.some(k => k.id === x));
function ticketRow(t, c) {
  const { o, sel, now, byT, open, liveTk, oneRepo, anyRuns, anyWaits, ctx } = c;
  const b = openBlockers(t, o, open);
  const title = `<span class="tkt" title="${esc(t.title ?? '')}">${esc(bareTitle(t.title ?? t.id))}</span>`;
  // A held ticket's row says the engine's reason it waits, the same words as its cell's hover (model/cells.js).
  const why = t.stage === 'held' && t.why ? ` · <span class="why-t">${esc(stateWords(t))}</span>` : '';
  const nameCell = `<td class="tt">${title}<span class="id">${esc(t.id)}${t.lane ? ` · ${esc(t.lane)}` : ''}${why}${FY(forYou(t, ctx))}</span></td>`;
  const cols = [
    oneRepo ? '' : `<td class="nowrap m">${esc(t.repo ?? '–')}</td>`,
    anyRuns ? `<td class="nowrap m">${runCell(byT[t.id] ?? [], now)}</td>` : '',
    anyWaits ? `<td class="nowrap m">${b.length ? esc(b.join(', ')) : '<span class="f">–</span>'}</td>` : '',
  ].join('');
  const mark = `<td>${stageCell(t, liveTk.has(t.id), ctx)}<span class="sr">${esc(stateWords(t, { reading: ctx?.reading }))}</span></td>`;
  return `<tr class="row" data-ticket="${esc(t.id)}" tabindex="0" aria-selected="${t.id === sel}">${mark}${nameCell}${cols}<td class="nowrap m">${rel(t.updated ?? 0, 'ago')}</td></tr>`;
}
function ticketTable(shown, c) {
  if (!shown.length) return '<p class="zero">No tickets</p>';
  const head = `<th style="width:24px"></th><th>Ticket</th>${c.oneRepo ? '' : '<th>Repository</th>'}${c.anyRuns ? '<th>Runs</th>' : ''}${c.anyWaits ? '<th>Waits on</th>' : ''}<th>Updated</th>`;
  return `<table class="tk"><thead><tr>${head}</tr></thead><tbody>${shown.map(t => ticketRow(t, c)).join('')}</tbody></table>`;
}
export function ticketsHtml(o, { sel, filter = 'all', sheet = '', runs = [], now, ctx }) {
  const shown = o.kids.filter(TICKET_GROUPS[filter] ?? TICKET_GROUPS.all);
  const byT = {};
  for (const r of runs) (byT[r.ticket] ??= []).push(r);
  const open = new Set(o.kids.filter(k => k.stage !== 'done').map(k => k.id));
  const repos = [...new Set(shown.map(t => t.repo).filter(Boolean))], oneRepo = repos.length <= 1; // no repository, or one every row shares (said once, beside the filters)
  const anyRuns = shown.some(t => (byT[t.id] ?? []).length), anyWaits = shown.some(t => openBlockers(t, o, open).length); // a column of dashes is left out
  const liveTk = new Set(runs.filter(r => r.state === 'running').map(r => r.ticket));
  const c = { o, sel, now, byT, open, liveTk, oneRepo, anyRuns, anyWaits, ctx };
  const repoNote = oneRepo ? `<span class="f" style="align-self:center;margin-left:auto">${esc(repos[0])}</span>` : '';
  return `<div class="split${sheet ? '' : ' nosheet'}"><div class="body" style="gap:var(--s4)"><div class="filters">${filterChips(o, filter)}${repoNote}</div>
    ${ticketTable(shown, c)}
  </div>${sheet}</div>`;
}
