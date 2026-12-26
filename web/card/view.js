// The card's HTML, pure: cardHtml(card model) -> string. Nothing here reads the page, the clock or a module variable
// (a time is an empty span the page's ticker fills).
import { makeHash } from '../model/route.js';
import { headWord, CELL_WORD, STAGE_WORD } from '../model/cells.js';
import { esc } from '../ui/html.js';
import { cellHtml } from '../ui/cells.js';
import { rel } from '../ui/time.js';
import { plural } from '../model/words.js';
import { shareIcon, signSvg } from '../ui/icons.js';
import { loosens } from '../model/proof-edit.js';
import { factsHtml } from './proof-facts.js';
import { urgentMarkHtml } from '../ui/urgent-mark.js';

// What a cell's hover says last: the next thing you can do, or what the ticket waits on.
const HINT = { a: 'Back to work once it reads it', q: 'Click to answer', g: 'Waits on a merge or a check', x: 'Click to see why it stopped', d: 'Click to open the ticket' };
// A time for a cell's hover: running counts up from the start (m:ss), a waiting or stopped ticket says how long ago (ui/time.js).
const dayAt = t => { const d = new Date(t); return `${d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase()}`; };
import { CHECK, guides, markHtml } from '../ui/marks.js';
export { CHECK, guides, markHtml };

import { FY, fyWord } from '../ui/fy.js';
export { FY, fyWord };

// A cell's hover: its ID and state, its time (running: so far; needs you or stopped: how long ago; to do: place in line; done: day and time),
// its title, then what matters now. Only a running cell flips the agent's latest step.
function tip(c, now) {
  const timed = c.since != null && c.c !== 'd', mode = c.c === 'r' ? 'for' : 'ago';
  const time = timed ? rel(c.since, mode, `t live ${c.c}`)
    : `<span class="t">${c.c === 'd' && c.at ? esc(dayAt(c.at)) : c.c === 'n' ? (c.place ? `#${c.place} in line` : c.after ? 'Not yet' : 'Waiting its turn') : ''}</span>`;
  // A held cell says the engine's own reason it waits (model/cells.js), never a guess.
  const step = c.why ? `<span class="m ${c.c}">${esc(c.why[0].toUpperCase() + c.why.slice(1))}</span>` : c.c === 'p' ? `<span class="m p">${esc(c.wait ?? 'No job runs it now')}</span>` : c.c === 'r' ? (c.steps?.length ? `<span class="m r"><span data-all="${esc(JSON.stringify(c.steps))}">${esc(c.steps[0])}</span></span>` : '')
    : `<span class="m ${c.c}">${esc(c.c === 'n' ? (c.after ? startsWhen(c) : 'Click to open the ticket') : HINT[c.c] ?? '')}</span>`;
  // The agent's own status line (what it does this moment), under the step it is on.
  const act = c.c === 'r' && c.act ? `<span class="act">${esc(c.act)}</span>` : '';
  return `<span class="oc-tip"><span class="h"><span>${esc(c.id)} <b class="w ${c.c}">${c.c === 'p' && c.wait && !c.why ? 'Waiting for a slot' : headWord(c.c, c.why)}</b>${FY(c.fy)}</span>${time}</span><span class="n">${esc(c.title)}</span>${step}${waitsTip(c)}${act}</span>`;
}
// The one line that says when a held cell can start: every blocker it waits on, by number.
const startsWhen = c => { const ids = c.waits?.length ? c.waits.map(w => w.id) : [c.after]; return `Starts when ${ids.length > 1 ? `${ids.slice(0, -1).join(', ')} and ${ids.at(-1)} are` : `${ids[0]} is`} done`; };
// What a held cell waits on, one line a blocker: its number, its title and its stage. A hold that comes from the outcome says so.
export const waitsTip = c => (c.waits?.length ? `<span class="wts">${c.waits.map(w => `<span class="wt">${w.via ? 'Its outcome waits on ' : 'Waits on '}<b>${esc(w.id)}</b>${w.title ? ` ${esc(w.title)}` : ''}${w.stage ? `<i> · ${esc(CELL_WORD[w.stage])}</i>` : ''}</span>`).join('')}</span>` : '');
// A cell is always a square with one glyph at most. A to-do ticket whose next step comes to the owner carries a dot centred in its square (never
// outside it, never the chip's .fy class), and no number; a plain to-do cell carries its place in the run order. A ticket that asked him and is now
// done shows the answered mark in the quiet done grey; the blue question cell stays for one that waits on him.
// A running one whose end comes to him holds a blue question mark inside its light: the question cell it turns into.
const own = c => !!c.fy && c.c === 'n';
// It is the page's one cell (cells.js) made a link: .oc-tk is the card's hook for its hover and layout, never a look.
const tkHtml = (c, now) => cellHtml(c.c, { tag: 'a', asked: c.asked, cls: `oc-tk${own(c) ? ' own' : ''}${c.fy && c.c === 'r' ? ' to-you' : ''}${c.waits?.length ? ' wait' : ''}${c.c === 'n' && c.place >= 100 && !c.fy ? ' n3' : ''}`,
  attrs: `href="${makeHash({ view: 'ticket', ticket: c.id })}" data-tk="${esc(c.id)}"${c.waits?.length ? ` data-waits="${esc(c.waits.map(w => w.id).join(' '))}"` : ''} data-oc-go aria-label="${esc(c.title ? `${c.id}: ${c.title}` : c.id)}"`, num: own(c) ? '<i class="od"></i>' : c.c === 'n' && c.place ? c.place : '', inner: tip(c, now) });
// At most 5 cells a line; past that, a sixth cell says +N and its hover shows every cell of the line.
const MAXC = 5;
// What is not done comes first (running, waits on you, failed, then to do); done cells fold into one "N done" chip that opens the full list.
const ORDER = { r: 0, a: 1, p: 1, q: 2, x: 3, g: 4, n: 5, d: 6 };
const popHtml = (cs, now) => `<span class="oc-all"><span class="h">${cs.length} tickets</span><span class="g">${cs.map(c => tkHtml(c, now)).join('')}</span></span>`;
// Which cells a row shows: the open ones first, past max the rest fold into +N; done cells fold into one chip when there are open ones.
function cellsShown(all, max) {
  const cs = [...all].sort((a, b) => (ORDER[a.c] ?? 5) - (ORDER[b.c] ?? 5));
  const open = cs.filter(c => c.c !== 'd'), done = cs.filter(c => c.c === 'd');
  if (!open.length) return cs.length <= max + 1 ? { show: cs, hidden: [], done: [] } : { show: [], hidden: [], done: cs };
  const show = open.slice(0, max + 1 === open.length ? open.length : max);
  return { show, hidden: open.slice(show.length), done };
}
// key: the row's place in its block, the hook a +N chip carries so a wire can reach it (data-more).
function cellsHtml(all, now, max = MAXC, key = null) {
  const { show, hidden, done } = cellsShown(all, max), mk = key == null ? '' : ` data-more="${key}"`;
  if (!show.length && !hidden.length) return `<span class="oc-tk more done" tabindex="0">${CHECK}${done.length}${popHtml(done, now)}</span>`;
  return show.map(c => tkHtml(c, now)).join('')
    + (hidden.length ? `<span class="oc-tk more"${mk} tabindex="0">+${hidden.length}${popHtml(hidden, now)}</span>` : '')
    + (done.length ? `<span class="oc-tk more done" tabindex="0">${CHECK}${done.length}${popHtml(done, now)}</span>` : '');
}
// The wires of one block of rows, pure: [from, to] for each wait, from the blocker's cell to the waiting cell. An end is a ticket id
// (its cell shows in a row), '+<row>' (it is folded into that row's +N cell), or null for a blocker not on this block (another
// outcome, or the hold of the outcome itself): that wire is a short lead into the cell. Both ends in one +N cell draw nothing.
export function wiresOf(rows, max = MAXC) {
  const at = new Map();
  rows.forEach((cs, i) => { const { show, hidden } = cellsShown(cs, max); show.forEach(c => at.has(c.id) || at.set(c.id, c.id)); hidden.forEach(c => at.has(c.id) || at.set(c.id, `+${i}`)); });
  const out = new Map();
  for (const cs of rows) for (const c of cs) for (const w of c.waits ?? []) {
    const to = at.get(c.id), from = w.via ? null : at.get(w.id) ?? null;
    if (to == null || from === to) continue;
    out.set(JSON.stringify([from, to]), [from, to]);
  }
  return [...out.values()];
}
// The block's wire layer: the page (card/wires.js) draws the paths from the cells' boxes; the markup holds only the list. It is the
// page's own island (data-own), so a redraw keeps the drawn paths and only its list follows the markup.
const wiresHtml = rows => { const ws = wiresOf(rows); return ws.length ? `<svg class="oc-wires" data-own aria-hidden="true" data-wires="${esc(JSON.stringify(ws))}"></svg>` : ''; };
const kidWires = ks => { const ws = wiresOf(ks.map(k => (!k.done && k.cells?.length ? k.cells : [])), KIDC); return ws.length ? `<svg class="oc-wires" data-own aria-hidden="true" data-wires="${esc(JSON.stringify(ws))}"></svg>` : ''; };
const linesHtml = (ls, now, w) => `${w}${ls.map((l, i) => rowHtml(l, now, i)).join('')}`;
// A line no ticket serves says one fact on its right: Met at review, Review not reached, Not filed or Watched. A line that waits on other
// lines or on the owner is a muted row with nothing on its right; its hover says Not started and what it waits on.
// A line with a proof says met in its mark, so its right side says it no second time.
const noneHtml = l => (l.met ? (l.proof ? '' : 'Met at review') : l.say ?? '');
// A line under one parent that needs others too lists them under Needs, one a row.
const whyTip = l => `<span class="oc-tip">${l.after ? `<span class="n">Not started</span><span class="wt">${esc(l.after)}</span>` : ''}${l.needs ? `<span class="n">Needs</span>${l.needs.map(n => `<span class="wt">${esc(n)}</span>`).join('')}` : ''}</span>`;
// A row of a line tree: indented 22 px a level (--d), with its guides (card.css .gd): a line that runs on through it for each level
// in `rails`, its elbow in from its parent's mark (on down when a sibling follows), and a line down from its own mark to its children.
const treeAttr = t => (t ? ` style="--d:${t.d}"` : '');
// The guides and each line's mark: ui/marks.js (shared with the outcome panel).
// A Done-when line's row. Each line (not a row of loose tickets) takes a hover and keyboard focus (data-line) that open its line card
// beside the outcome card, built from the card model when it opens (card/hover.js cellTips, lineCardHtml below); the short tip of a
// muted line stays as the fallback when no model is found.
const rowHtml = (l, now, i = null) => `<div class="oc-row${l.tree ? ' tree' : ''}${l.met ? ' m' : ''}${l.ok ? ' ok' : ''}${l.loose ? ' loose' : ''}${l.after ? ' wait' : ''}"${treeAttr(l.tree)}${l.after || l.needs ? ' data-why' : ''}${l.card ? ' data-line' : ''}${l.card || l.after || l.needs ? ' tabindex="0"' : ''}>${guides(l.tree)}${markHtml(l)}<span class="lb">${esc(l.text)}</span><span class="tks">${l.cells.length ? cellsHtml(l.cells, now, MAXC, i) : noneHtml(l) ? `<span class="oc-none">${esc(noneHtml(l))}</span>` : ''}</span>${l.after || l.needs ? whyTip(l) : ''}</div>`;

// ---- The line card ---------------
// One card for a hovered or focused Done-when line, drawn in the page's one tip box. A line with a typed proof runs in stages: its head
// (mark and words), the stage track (Build: its tickets done; Prove: what the proof waits for; Met: the day), then the stage now.
// Locked: the line's build tickets, its children, and what it proves after them. Waiting, met or not met: the target with its window
// and trigger and the line's own sentence (what the target counts), the check-ins as a row of cells (oldest on the left; a skipped or
// unread one lists its reason under the row, the newest first; none when the engine sends none, as an older one does) and, while it is
// unmet, its next check: the time in Eastern, the event in words, or due or running now. A line a review met with no check-in says
// so. Then Needs and Unlocks. Each fact shows once. A line with no proof shows its head with
// its state, one sentence, Needs and Unlocks, and Tickets. Every fact is the engine's (typedView); only words are made here.
const ET = { timeZone: 'America/New_York' };
const etDay = t => new Date(t).toLocaleDateString('en-US', { ...ET, month: 'short', day: 'numeric' });
const etTime = t => new Date(t).toLocaleTimeString('en-US', { ...ET, hour: 'numeric', minute: '2-digit' });
const etAt = t => `${etDay(t)}, ${etTime(t)}`;
const CMP = { '=': '=', '!=': '≠', '<': '<', '<=': '≤', '>': '>', '>=': '≥' };
const PASS = { '=': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b };
const MS = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 };
// A number in its unit (UNITS of src/proof-typed.mjs), long for the target, short for a check-in cell.
const LONG = { count: '', percent: '%', dollars: '$' }, SHORT = { seconds: 's', minutes: 'min', hours: 'h', days: 'd' };
// A measured value is cut to three figures, and bytes are read in KB, MB or GB, so a number fits its place.
const three = n => Number(n.toPrecision(3));
const bytes = n => { const [d, u] = [[1024 ** 3, 'GB'], [1024 ** 2, 'MB'], [1024, 'KB']].find(([d]) => Math.abs(n) >= d) ?? [1, 'B']; return `${three(n / d)} ${u}`; };
const inUnit = (n, u, short = false) => (u === 'bytes' ? bytes(n) : u === 'percent' ? `${short ? three(n) : n}%` : u === 'dollars' ? `$${n}` : u === 'count' || !u ? `${n}` : short ? `${three(n)} ${SHORT[u] ?? u}` : `${n} ${n === 1 ? u.replace(/s$/, '') : u}`);
export const targetOf = t => (t === 'yes' ? 'Yes' : `${CMP[t.comparison] ?? t.comparison} ${inUnit(t.number, t.unit)}`);
export const spanOf = w => inUnit(w.count, w.unit);
const meets = (t, v) => (t === 'yes' ? v === true || v === 1 : typeof v === 'number' && !!PASS[t.comparison]?.(v, t.number));
// A goal of zero counts what must not happen, so it reads as the good state: "No <measure>", or "100% of <what survives>" when the
// measure starts with "of". Its check-ins then say "none" (or "100%"), else how many went wrong.
const isZero = t => t !== 'yes' && t.number === 0 && (t.comparison === '=' || t.comparison === '<=');
const ofAll = sp => isZero(sp.target) && /^of /i.test(sp.measure ?? '');
const valueWord = (sp, v) => {
  const t = sp.target;
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (t === 'yes') return v >= 1 ? 'yes' : 'no';
  if (isZero(t)) return v === 0 ? (ofAll(sp) ? '100%' : 'none') : ofAll(sp) ? `${inUnit(v, t.unit, true)} bad` : inUnit(v, t.unit, true);
  return inUnit(v, t.unit, true);
};
// The measure's words after the number: a unit it repeats ("5 minutes minutes for…") is left out.
const UNIT_WORD = { percent: /^(%|percent)\s+/i, dollars: /^(\$|dollars?)\s+/i };
const measureWords = (t, m = '') => (t === 'yes' || !t.unit || t.unit === 'count' ? m : m.replace(UNIT_WORD[t.unit] ?? new RegExp(`^${t.unit.replace(/s$/, '')}s?\\s+`, 'i'), ''));
const EVENT = { 'ticket-done': 'when a ticket is done', 'pr-merged': 'when a pull request merges', 'ci-finished': 'when CI finishes', 'release-published': 'when a release is published',
  'run-ended': 'when a run ends', 'report-landed': 'when a report lands', 'proof-met': 'when the proof it waits for is met' };
// What runs the check, in Eastern: a clock time is the engine's UTC HH:MM.
export function readWhen(t, now) {
  if (t?.type === 'event') return EVENT[t.event] ?? `when ${t.event} comes`;
  if (!t?.at) return t?.every ? `every ${inUnit(t.every, t.unit)}` : '';
  const [h, m] = t.at.split(':').map(Number), d = new Date(now || 0), at = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h, m);
  return `${t.day ? `every ${t.day}` : 'daily'} at ${etTime(at)}`;
}
const SOURCE = { 'pull-request': s => `pull request ${s.number} of ${s.repo}`, 'ci-check': s => `the ${s.workflow} check of ${s.repo} on ${s.branch}`, 'github-query': s => `the GitHub search ${s.query}`,
  'web-page': s => `the web page ${String(s.url).replace(/^https?:\/\//, '').split('/')[0]} · ${s.read}`, file: s => `the file ${s.path} · ${s.read}`, command: s => `the command ${s.command} · ${s.read}`,
  'board-query': s => `the board query ${s.query}`, metric: s => `the ${s.provider} metric ${s.name}`, 'judged-text': s => `a judged reading of ${s.text}` };
export const sourceOf = s => SOURCE[s?.type]?.(s) ?? s?.type ?? '';
// The check-ins that count (made after the count last restarted).
const counts = x => x.counts !== false, counted = c => (c.checkIns ?? []).filter(counts);
// Long text is clipped to a line or two and opens on a click (the app's own <details>); short text stays plain. `k` names it, so a
// redraw keeps it open (card/hover.js draw).
const LONG_TEXT = 100;
const moreHtml = (k, text, cls = '') => (text.length > LONG_TEXT ? `<details class="lc-more${cls}" data-k="${esc(k)}"><summary><span>${esc(text)}</span></summary></details>` : `<span class="${cls.trim() || 'lc-val'}">${esc(text)}</span>`);
// How many passing checks in a row meet the proof: one, or, over a window, one at its start and one at every step of the clock
// until the window ends. An event has no step, so its count is not known ahead (0).
export function passesNeeded(sp) {
  if (!sp.window) return 1;
  const t = sp.trigger, step = t?.type === 'event' ? 0 : t?.every ? t.every * (MS[t.unit] ?? 0) : t?.day ? 7 * MS.days : MS.days;
  const { count, unit } = sp.window;
  return step ? Math.ceil((count * (MS[unit] ?? 0)) / step) + 1 : 0;
}
const passRun = (sp, c) => { let run = 0; for (const x of counted(c)) if (x.kind === 'value') run = meets(sp.target, x.value) ? run + 1 : 0; return run; };
// The list read sends only the newest check-ins. A window the engine says has held since before the oldest counted one shown, with
// every counted one shown passing, is cut: the time it has held since (the engine's reason, UTC to the minute), else null.
function cutSince(sp, c) {
  const m = sp.window && /^held since (\d{4}-\d\d-\d\d) (\d\d:\d\d),/.exec(c.reason ?? '');
  if (!m) return null;
  const at = Date.parse(`${m[1]}T${m[2]}Z`), xs = counted(c).filter(x => x.kind === 'value');
  return xs.length && xs.every(x => meets(sp.target, x.value)) && at < xs[0].made - (xs[0].made % 60_000) ? at : null;
}
// The time the engine says the count has held since (its reason, UTC to the minute), for the facts and for the end of the chart's
// window, so both read one source. A counted miss after that time means the reason is out of date: then null, and the chart counts
// from its own readings.
const holdSince = (sp, c) => {
  const m = sp.window && /^held since (\d{4}-\d\d-\d\d) (\d\d:\d\d)/.exec(c.reason ?? '');
  const at = m ? Date.parse(`${m[1]}T${m[2]}Z`) : null;
  return at != null && !counted(c).some(x => x.kind === 'value' && x.made >= at && !meets(sp.target, x.value)) ? at : null;
};
// The Prove stage's few words: what meets the proof.
function proveWords(l, sp) {
  const c = l.card;
  if (l.proof === 'locked') return `waits for ${plural(c.waitsFor || 1, 'ticket')}`;
  if (l.proof === 'not met') return 'not met';
  const wait = l.proof === 'met' && c.waitsFor > 0 ? `, waits for ${plural(c.waitsFor, 'ticket')}` : '';
  if (l.proof === 'met' && !metBy(sp, c)) return `${c.checkIns ? 'by a review' : 'proved'}${wait}`;
  const n = passesNeeded(sp);
  if (!sp.window) return '1 passing check';
  if (!n) return `held for ${spanOf(sp.window)}`;
  const run = l.proof === 'met' ? n : Math.min(passRun(sp, c), n);
  return `${run}${run < n && cutSince(sp, c) != null ? '+' : ''} of ${n} passes${wait}`;
}
// The newest counted check-in that meets the target; the Met day is its day, else the day a review marked the line met.
const metBy = (sp, c) => counted(c).filter(x => x.kind === 'value' && meets(sp.target, x.value)).at(-1);
const metDay = (sp, c) => { const at = metBy(sp, c)?.made ?? c.metAt; return at != null ? etDay(at) : '–'; };
// Two tabs, Build and Prove. The card opens on the stage now (Build while the proof is locked, else Prove); a press or the arrow keys
// change it (card/hover.js). While the proof is edited, Prove is the tab shown. The Prove tab says met (with its day) or not met, and
// nothing else on the card repeats it.
export const stageNow = (l, editing = false) => (editing || l.proof !== 'locked' ? 'prove' : 'build');
const proveSub = (l, sp, editing) => (editing ? 'editing' : l.proof === 'met' && metDay(sp, l.card) !== '–' ? `met ${metDay(sp, l.card)}${metBy(sp, l.card) ? '' : `, ${l.card.checkIns ? 'by a review' : 'proved'}`}${l.card.waitsFor > 0 ? `, waits for ${plural(l.card.waitsFor, 'ticket')}` : ''}` : proveWords(l, sp));
export function trackHtml(l, sp, now, editing = false, tab = stageNow(l, editing)) {
  const done = l.cells.filter(x => x.c === 'd').length, now1 = editing ? 'prove' : tab;
  const t = (k, name, sub, cls = '') => `<button type="button" role="tab" class="lc-sg${cls}${now1 === k ? ' sel' : ''}" id="lc-tab-${k}" data-tab="${k}" aria-selected="${now1 === k}" aria-controls="lc-pane" tabindex="${now1 === k ? 0 : -1}"${editing ? ' disabled' : ''}><b>${name}</b>${esc(sub)}</button>`;
  const bpast = l.cells.length > 0 && done === l.cells.length, ppast = l.proof === 'met' && !editing;
  return `<span class="lc-trk" role="tablist" aria-label="Stage of this line">${t('build', 'Build', l.cells.length ? `${done} of ${l.cells.length} done` : 'no tickets', bpast ? ' past' : '')}${t('prove', 'Prove', proveSub(l, sp, editing), l.proof === 'not met' && !editing ? ' bad' : ppast ? ' past' : '')}</span>`;
}
// The check-ins as cells, seven to a row, oldest first, under the goal with no heading of their own. A check adds its cell, a miss
// too. While the proof is unmet, dashed cells follow: one for each pass still needed (the passes since the last miss count), the
// wait inside the first. A lone cell fills the row. A count to reach is named once under the row (out of 3), never in each cell.
// The reasons of the skipped and unread ones stand below.
const SHOWN = 14, NOTE = { skipped: 'Skipped', unread: 'Unread' };
const span = ms => { const m = Math.max(1, Math.round(ms / 60_000)), h = Math.floor(m / 60); return m < 60 ? `${m}m` : h < 24 ? `${h}h${m % 60 ? ` ${m % 60}m` : ''}` : `${Math.floor(h / 24)}d${h % 24 ? ` ${h % 24}h` : ''}`; };
const age = (t, now) => span(now - t).split(' ')[0] + ' ago';
const toReach = t => t !== 'yes' && t.unit === 'count' && t.number > 0 && (t.comparison === '>=' || t.comparison === '=');
// A measured number held over a window (minutes, bytes, percent; not a count or a yes) is a chart with the limit drawn, not cells:
// each check a dot at its time, red past the limit, the newest and each miss named. The width runs to the end of the window the
// passes in a row must fill, so the empty part is what is left.
const charted = sp => !!sp.window && sp.target !== 'yes' && !!sp.target.unit && sp.target.unit !== 'count';
function chartHtml(sp, xs, now, wait, since = null) {
  const t = sp.target, pts = xs.filter(x => x.kind === 'value' && typeof x.value === 'number');
  let start = null;
  for (const x of pts.filter(counts)) start = meets(t, x.value) ? start ?? x.made : null;
  const { count, unit } = sp.window, end = (since ?? start ?? now) + count * (MS[unit] ?? 0);
  const x0 = pts[0]?.made ?? now, x1 = Math.max(end, pts.at(-1)?.made ?? now);
  const shown = pts, top = Math.max(t.number, ...shown.map(x => x.value)) * 1.2 || 1;
  const px = at => (x1 > x0 ? Math.min(100, Math.max(0, ((at - x0) / (x1 - x0)) * 100)) : 0), py = v => 100 - Math.max(0, (v / top) * 100);
  const n = v => Number(v.toFixed(2)), line = shown.map(x => `${n(px(x.made))},${n(py(x.value))}`).join(' ');
  // Only the newest and the worst miss are named, so names never pile up.
  const last = shown.at(-1), worst = shown.filter(x => !meets(t, x.value)).sort((a, b) => Math.abs(b.value - t.number) - Math.abs(a.value - t.number))[0], dots = shown.map(x => {
    const ok = meets(t, x.value), at = px(x.made), word = valueWord(sp, x.value);
    const name = x === last || x === worst ? `<em class="${at > 75 ? 'l' : at < 25 ? 'r' : ''}">${esc(x.manual ? `${word} manual` : word)}</em>` : '';
    return `<span class="lc-pt${ok ? '' : ' no'}${x.manual ? ' manual' : ''}" style="left:${n(at)}%;top:${n(py(x.value))}%" title="${esc(`${word} · ${etAt(x.made)}${x.manual ? ' · manual' : ''}`)}">${name}</span>`;
  }).join('');
  const label = `${plural(shown.length, 'check')} against ${targetOf(t)}${last ? `, newest ${valueWord(sp, last.value)}` : ''}`;
  return `<span class="lc-graph"><span class="lc-plot" role="img" aria-label="${esc(label)}"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><line class="lim" x1="0" x2="100" y1="${n(py(t.number))}" y2="${n(py(t.number))}"/>${shown.length > 1 ? `<polyline points="${line}"/>` : ''}</svg>${dots}<span class="lc-lim" style="top:${n(py(t.number))}%">${esc(`limit ${inUnit(t.number, t.unit, true)}`)}</span></span><span class="lc-axis"><span>${shown.length ? esc(age(shown[0].made, now)) : ''}</span><span></span><span>${wait !== '' && (since ?? start) != null ? esc(`ends ${end - now > MS.days ? etDay(end) : etTime(end)}`) : ''}</span></span></span>`;
}
// The newest `n` check-ins, oldest first. A manual one (Check now) answers a press and never counts, so at most MANUAL of them take a
// cell while a counted one waits for it: many presses never push the newest counted check-ins out of view.
const MANUAL = 3, uncounted = x => !counts(x);
function newest(all, n) {
  const man = all.filter(uncounted).length, keep = [];
  let m = Math.min(man, Math.max(MANUAL, n - (all.length - man))), c = n - m;
  for (let i = all.length - 1; i >= 0 && (m || c); i--) { const x = all[i]; if (uncounted(x) ? m > 0 : c > 0) { keep.unshift(x); if (uncounted(x)) m--; else c--; } }
  return keep;
}
function checkInsHtml(l, sp, now) {
  const next = nextOfLine(l, now), timed = /^(in |due|running)/.test(next);
  if (!l.card.checkIns) return next ? `<span class="lc-nx">Next check ${next}</span>` : '';
  const all = l.card.checkIns, since = l.proof === 'met' ? null : cutSince(sp, l.card), hold = since ?? (l.proof === 'met' ? null : holdSince(sp, l.card));
  // A cut list cannot say how many passes are left: it draws only the next one.
  const need = l.proof === 'met' ? 0 : since != null ? 1 : Math.max(1, passesNeeded(sp) - passRun(sp, l.card)), xs = newest(all, Math.max(SHOWN / 2 - 1, SHOWN - need));
  const cell = x => (x.kind === 'value' ? [meets(sp.target, x.value) ? 'ok' : 'no', valueWord(sp, x.value)] : [x.kind === 'skipped' ? 'skip' : 'un', x.kind]);
  // A long window needs more passes than a card can draw: past four rows the last cell counts the rest.
  const drawn = Math.min(need, 4 * SHOWN / 2), more = need - drawn, one = xs.length + drawn === 1;
  // A check you asked for (Check now) is labelled manual under its cell: it never counts (`counts` false), so no pass, miss or run.
  const past = xs.map((x, i) => { const [k, v] = cell(x); return `<span class="lc-c ${k}"><i>${esc(v)}</i><em>${x.manual ? 'manual' : i === 0 ? esc(age(x.made, now)) : ''}</em></span>`; });
  const wait = !timed ? '' : next.startsWith('in ') ? (one ? `next ${next}` : next.slice(3)) : 'now';
  const empty = Array.from({ length: drawn }, (_, i) => `<span class="lc-c due"><i>${more && i === drawn - 1 ? `+${more + 1}` : i === 0 ? wait : ''}</i><em></em></span>`);
  const notes = xs.filter(x => x.kind !== 'value').reverse().map(x => `<span class="${x.kind === 'skipped' ? 'skip' : 'un'}" data-at="${x.made}"><b>${NOTE[x.kind]} ${esc(age(x.made, now))}</b> · ${moreHtml(`note:${x.made}`, x.reason || 'no reason given')}</span>`).join('');
  const graph = charted(sp) ? chartHtml(sp, all, now, !timed || l.proof === 'met' ? '' : next.startsWith('in ') ? next.slice(3) : 'now', hold) : '';
  const cells = graph ? '' : past.join('') + empty.join(''), outOf = toReach(sp.target) && xs.length ? `<span class="lc-of">out of ${esc(String(sp.target.number))}</span>` : '';
  const body = `${graph}${cells ? `<span class="lc-cells${one ? ' one' : ''}">${cells}</span>` : ''}${outOf}`;
  return `${pcHtml(sp, body, charted(sp) ? all : xs, need, now, timed && l.proof !== 'met', since, wait, hold)}${notes ? `<span class="lc-notes">${notes}</span>` : ''}${next && !timed ? `<span class="lc-nx">Next check ${next}</span>` : ''}`;
}
// What the page draws a reading with (card/proof-chart.js): one form for each kind of goal, named here so the page needs no proof
// rules. The readings keep their own words (value, time in Eastern, result, reason), so a hover or an arrow key only picks one.
// The cells or the hand drawn chart inside stay as the markup a page without the library shows, and a screen reader reads.
const formOf = sp => (charted(sp) ? 'line' : toReach(sp.target) ? 'count' : sp.target === 'yes' ? 'yesno' : 'passes');
const windowEnd = (sp, xs, now, since) => {
  let start = null;
  for (const x of xs.filter(x => x.kind === 'value' && typeof x.value === 'number' && counts(x))) start = meets(sp.target, x.value) ? start ?? x.made : null;
  return (since ?? start ?? now) + sp.window.count * (MS[sp.window.unit] ?? 0);
};
// The reading line says what was read: a zero that must not happen says "0 found", the rest its value as the cells say it.
const sayWord = (sp, v) => (typeof v === 'number' && isZero(sp.target) && !ofAll(sp) ? `${v} found` : valueWord(sp, v));
function pcHtml(sp, body, xs, need, now, pending, cut, wait, hold = cut) {
  const t = sp.target, form = formOf(sp), manual = x => (x.manual ? ' · manual, never counts' : '');
  const pts = xs.map(x => {
    const num = x.kind === 'value' && typeof x.value === 'number', ok = x.kind === 'value' && meets(t, x.value);
    const say = x.kind === 'value' ? `${sayWord(sp, x.value)} · ${etAt(x.made)} Eastern · ${ok ? 'passed' : 'missed'}${manual(x)}` : `${NOTE[x.kind]} · ${etAt(x.made)} Eastern · ${x.reason || 'no reason given'}`;
    return { at: x.made, v: num ? x.value : typeof x.value === 'boolean' ? +x.value : null, kind: x.kind === 'value' ? (ok ? 'ok' : 'no') : x.kind === 'skipped' ? 'skip' : 'un', manual: !!x.manual, say, word: x.kind === 'value' ? valueWord(sp, x.value) : x.kind };
  });
  const spec = { form, goal: t === 'yes' ? null : t.number, limit: t === 'yes' ? 'yes' : inUnit(t.number, t.unit, true), cmp: t === 'yes' ? '=' : t.comparison, pts, need: Math.max(0, need), pending: !!pending, wait: wait || '', end: sp.window && charted(sp) ? Math.max(windowEnd(sp, xs, now, hold), xs.at(-1)?.made ?? 0) : null, now, cutSince: cut != null ? etAt(cut) : null };
  const label = `${plural(pts.length, 'reading')} against ${targetOf(t)}. Use the left and right arrow keys to read each.`;
  return `<span class="lc-pc" data-pc="${esc(JSON.stringify(spec))}" role="group" aria-label="${esc(label)}" tabindex="0"><span class="pc-draw" aria-hidden="true"></span><span class="pc-fb">${body}</span><span class="pc-read" aria-live="polite"></span></span>`;
}
// The next check of an unmet proof, in words: the scheduler's kind (model/card.js nextOf).
const NEXT = { running: () => 'running now', due: () => 'due now', clock: x => `${etAt(x.at)} Eastern`, daily: x => `${etAt(x.at)} Eastern`,
  event: x => (x.event === 'proof-met' && x.lineText ? `when ${x.lineText} is met` : EVENT[x.event] ?? `when ${x.event} comes`) };
const nextWords = x => (x && (x.at != null || x.kind === 'event') ? NEXT[x.kind]?.(x) ?? '' : '');
const nextOfLine = (l, now) => {
  if (l.proof === 'met' || l.proof === 'locked') return '';
  const x = l.card.next;
  return x?.at != null && (x.kind === 'clock' || x.kind === 'daily') ? (x.at > now ? `in ${span(x.at - now)}` : 'due now') : esc(nextWords(x));
};
// The stage now: the goal, always worded as the goal and never as where it stands (the cells say that). `measure` is the proof's
// words for what the goal counts or claims; without one the question the check answers stands under the goal, clipped.
function goalHtml(l, sp) {
  const t = sp.target, q = sp.source?.question || l.card.what || '';
  const zero = t !== 'yes' && isZero(t) && !!sp.measure;
  // A goal to reach says "at least", so its number never reads as the result; all of something is only "100%".
  const least = t?.comparison === '>=' && !(t.unit === 'percent' && t.number >= 100);
  const num = t === 'yes' ? '' : `${least ? 'at least ' : ''}<b class="lc-big">${esc(zero ? (ofAll(sp) ? '100%' : 'No') : toReach(t) ? String(t.number) : targetOf(t).replace(/^[=≥] /, ''))}</b>`;
  const n = passesNeeded(sp), hold = sp.window && n ? `, checked ${n} times` : ''; // how long it must hold is the proof facts' (card/proof-facts.js)
  const goal = `<span class="lc-say"><span class="lc-gw">Goal:</span> ${[num, sp.measure ? esc(measureWords(t, sp.measure)) : ''].filter(Boolean).join(' ') || 'yes'}${hold}</span>`;
  if (!sp.measure) return `${goal}${q ? moreHtml('what', q, ' lc-what') : ''}`;
  return `${goal}${q ? `<details class="lc-more lc-full fold" data-k="what"><summary>Full check</summary><span>${esc(q)}</span></details>` : ''}`;
}
// Check now, under the check-in cells (ctl/proof.js checkNow): the engine reads the proof once, as a manual check-in. An unmet proof
// has it; a locked one shows it disabled with the tickets it waits for; a met one has none. `check` is this line's ask { busy, msg }:
// busy, or a run reading the line now, says Checking…; msg is the engine's refusal in words, read out by a screen reader (role alert).
function checkHtml(l, check) {
  if (l.proof === 'met') return '';
  const lock = l.proof === 'locked', busy = !lock && (check?.busy || l.card.next?.kind === 'running');
  const say = lock ? `waits for ${plural(l.card.waitsFor || 1, 'ticket')}` : check?.msg ?? '';
  return `<span class="lc-chk"><button type="button" class="btn sm" data-act="pcheck:run"${lock || busy ? ' disabled' : ''}>${busy ? 'Checking…' : 'Check now'}</button>${say ? `<span class="lc-nx"${lock ? '' : ' role="alert"'}>${esc(say)}</span>` : ''}</span>`;
}
const targetHtml = (l, sp, now, check) => `<span class="lc-sec lc-now">${goalHtml(l, sp)}${factsHtml(sp, l.card, l.proof, now, ET.timeZone, holdSince(sp, l.card))}${checkInsHtml(l, sp, now)}${checkHtml(l, check)}</span>`;
const ticketsHtml = cells => (cells.length ? `<span class="lc-tks">${cells.map(x => `<a class="lc-tk" href="${makeHash({ view: 'ticket', ticket: x.id })}" data-oc-go data-tk-link="${esc(x.id)}">${cellHtml(x.c, { cls: 'lc-sq' })}<span class="lc-id">${esc(x.id)}</span><span>${esc(x.title)}</span></a>`).join('')}</span>` : '<span class="lc-nx">No tickets yet</span>');
// The head's phrase of a line with no proof: where it stands.
function headPhrase(l) {
  const done = l.cells.filter(x => x.c === 'd').length;
  return l.met ? 'Met' : l.after ? `Not started · ${l.after}` : l.say ?? (l.cells.length ? `${done} of ${l.cells.length} tickets done` : 'Not met yet');
}
// The proof's edit history (the engine's edits: { by, at, changes: [{ field, from, to }] }, oldest first), newest first: who, when in
// Eastern, and what each change made of each field. An edit that loosened the target or the window says it was the owner's own.
const EDITS_SHOWN = 3, FIELD = { target: 'Target', window: 'Window', trigger: 'Check', source: 'Source', readOn: 'Read on' };
const fieldWord = (f, v, now) => (v == null ? 'none' : f === 'target' ? targetOf(v) : f === 'window' ? spanOf(v) : f === 'trigger' ? readWhen(v, now) : f === 'source' ? sourceOf(v) : String(v));
// A change too long for a line says only what changed, and opens to the two values.
function changeHtml(c, at, k) {
  if (c.field === 'window' && c.from && c.to && c.from.count === c.to.count && c.from.unit === c.to.unit) return moreHtml(k, `Why ${spanOf(c.to)}: ${c.to.reason}`, ' lc-ch');
  const name = FIELD[c.field] ?? c.field, both = `${fieldWord(c.field, c.from, at)} → ${fieldWord(c.field, c.to, at)}`;
  return name.length + both.length < LONG_TEXT ? `<span class="lc-ch">${esc(`${name} ${both}`)}</span>`
    : `<details class="lc-more lc-ch fold" data-k="${esc(k)}"><summary>${esc(name)} changed</summary><span>${esc(both)}</span></details>`;
}
// Folded until asked for: the count, and the loosening flag when a shown edit loosened.
function editsHtml(edits, now) {
  if (!edits?.length) return '';
  const own = '<span class="lc-own">Looser · your own edit</span>';
  const loose = e => { if (e.by !== 'owner') return false; const ch = e.changes ?? [], l = loosens(Object.fromEntries(ch.map(c => [c.field, c.from])), Object.fromEntries(ch.map(c => [c.field, c.to]))); return !!(l.target || l.window); };
  const row = e => `<span class="lc-ed"><span class="lc-who"><b>${esc(e.by === 'owner' ? 'You' : e.by)}</b> · ${esc(etAt(e.at))}${loose(e) ? own : ''}</span>${(e.changes ?? []).map((c, i) => changeHtml(c, e.at, `ed:${e.at}:${i}`)).join('')}</span>`;
  const shown = edits.slice(-EDITS_SHOWN).reverse(), more = edits.length - shown.length;
  return `<span class="lc-sec"><details class="lc-hist" data-k="edits"><summary><span class="lc-k">Edits</span> <span class="lc-n">${edits.length}</span>${shown.some(loose) ? own : ''}</summary><span class="lc-eds">${shown.map(row).join('')}</span>${more ? `<span class="lc-nx">${plural(more, 'earlier edit')}</span>` : ''}</details></span>`;
}
// The Edit button of a proof line's head: it opens the editor in the card (ctl/proof.js).
const EDIT_BTN = `<button type="button" class="btn sm lc-edit" data-act="pedit:open">${shareIcon('pen', 12)}Edit</button>`;
const depsHtml = (label, ls) => (ls.length ? `<span class="lc-dl">${label}</span><span class="lc-deps">${ls.map(d => `<span>${markHtml(d)}<span>${esc(d.text)}</span></span>`).join('')}</span>` : '');
// The line card's sections, for one line of a card model (cardModel lines[i] with its `card`); now places a clock time in Eastern and
// counts the days a window has held; check is the line's Check now ask (S.pcheck, ctl/proof.js).
// A change of the proof's source keeps the earlier check-ins as history: they read another thing, so the card draws none made before it.
const ofPresentSource = c => {
  const cut = (c.edits ?? []).filter(e => (e.changes ?? []).some(x => x.field === 'source')).at(-1)?.at;
  return cut == null || !c.checkIns ? c : { ...c, checkIns: c.checkIns.filter(x => x.made > cut) };
};
export function lineCardHtml(l, now, check = null, tab = null) {
  l = { ...l, card: ofPresentSource(l.card) };
  const c = l.card, sp = l.proof && c.spec?.target != null ? c.spec : null;
  const head = `<span class="lc-h">${markHtml(l)}<span><b>${esc(l.text)}</b>${sp ? '' : `<span class="lc-st">${esc(headPhrase(l))}</span>`}</span>${sp ? EDIT_BTN : ''}</span>`;
  const deps = c.needs.length || c.unlocks.length ? `<span class="lc-sec lc-kv">${depsHtml('Needs', c.needs)}${depsHtml('Unlocks', c.unlocks)}</span>` : '';
  if (!sp) {
    const tks = l.cells.length ? `<span class="lc-sec"><span class="lc-k">Tickets</span>${ticketsHtml(l.cells)}</span>` : '';
    return `${head}<span class="lc-sec"><span class="lc-nx">Needs no proof: met when its tickets merge.</span></span>${deps}${tks}`;
  }
  const at = tab === 'build' || tab === 'prove' ? tab : stageNow(l);
  const pane = at === 'build' ? `<span class="lc-sec">${ticketsHtml(l.cells)}</span>`
    : l.proof === 'locked' ? `<span class="lc-sec"><span class="lc-lock">${shareIcon('lock', 14)}<span>Then prove: <b>${esc(targetOf(sp.target))}</b>${sp.window ? ` for ${esc(spanOf(sp.window))}` : ''}</span></span>${c.what ? moreHtml('what', c.what, ' lc-what') : ''}${checkHtml(l)}</span>`
      : targetHtml(l, sp, now, check);
  return `${head}${trackHtml(l, sp, now, false, at)}<span class="lc-pane" id="lc-pane" role="tabpanel" aria-labelledby="lc-tab-${at}">${pane}</span>${editsHtml(c.edits, now)}${deps}`;
}
// A child row is the title, its marks and its state word in one link, then its tickets as cells beside it (links of their own, so never
// inside the row's link). A row holds fewer cells than a line, so the title keeps its room.
const KIDC = 3;
function kidHtml(k, i, parent, now) {
  const say = `${k.rev ? '<canvas class="oc-anim kq rv" role="img" aria-label="Review running"></canvas>' : ''}${k.mg ? '<span class="kq mg" role="img" title="Merging on GitHub" aria-label="Merging on GitHub"></span>' : ''}${k.q ? `<span class="kq qn" data-ask-node="${esc(k.id)}">${k.q} Q</span>` : ''}`;
  // A done child is one large check and nothing else: no word, no cells.
  const word = k.done ? `<span class="kdone" role="img" aria-label="Done">${CHECK}</span>` : k.word ? `<span class="kw${k.word === STAGE_WORD.stopped ? ' x' : k.word === STAGE_WORD.waiting ? ' q' : ''}">${esc(k.word)}</span>` : '';
  // A child with no tickets that waits is muted like a waiting line, and its hover says why.
  const wait = !k.done && k.after;
  return `<div class="oc-kid${k.done ? ' all' : ''}${k.holds ? ' holds' : ''}${wait ? ' wait' : ''}" data-kid="${esc(parent)}" data-kid-id="${esc(k.id)}"${wait ? ' data-why' : ''}><a class="kl" href="${makeHash({ view: 'outcomes', id: k.id })}" data-oc-go><span class="kt">${esc(k.title)}</span>${say}${word}</a>${!k.done && k.cells?.length ? `<span class="tks">${cellsHtml(k.cells, now, KIDC, i)}</span>` : ''}${wait ? whyTip(k) : ''}</div>`;
}

// The line under a title while lines wait for proof: the count, the ones not met in red when there are any, the next check in Eastern.
const ET_AT = { ...ET, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };
const proofWaitHtml = p => (p ? `<div class="oc-pw">${p.n} of ${p.of} lines ${p.n === 1 ? 'waits' : 'wait'} for proof${p.bad ? ` · <b>${p.bad} not met</b>` : ''}${p.next ? ` · next check ${new Date(p.next).toLocaleString('en-US', ET_AT)}` : ''}</div>` : '');
// One line a ticket of another outcome that this card's tickets wait on: its id opens it; "Waits for your answer" when it has an open question.
const outsideHtml = os => (os?.length ? os.map(w => `<div class="oc-out">Waits on <a href="${makeHash({ view: 'ticket', ticket: w.id })}" data-oc-go data-tk="${esc(w.id)}">${esc(w.id)}</a> ${esc(w.title)}${w.asks ? ' · <b>Waits for your answer</b>' : ''}</div>`).join('') : '');
// The review's border spinner (the graph card study): an SVG rect traced by a dash, so it moves at one speed along every edge and corner.
const REVRING = '<svg class="oc-revring" aria-hidden="true"><rect pathLength="100"/></svg>';
export function cardHtml(m, now = null) { // now is unused: a time is a span the page fills
  // A done card shows its day and a check; on hover it opens its lines, every one met.
  if (m.done) { const ls = (m.lines ?? []).map(l => ({ ...l, met: true, ok: !l.loose })), body = m.kids ? `<div class="oc-rows kids">${m.kids.map((k, i) => kidHtml(k, i, m.id, now)).join('')}${ls.map(l => rowHtml(l, now)).join('')}</div>` : ls.length ? `<div class="oc-rows">${ls.map(l => rowHtml(l, now)).join('')}</div>` : '';
    return `<div class="oc done"><div class="oc-card"><div class="oc-hd"><div class="oc-id">${esc(m.id)}</div><div class="oc-tt">${esc(m.title)}</div>${m.doneAt ? `<div class="oc-when">Reached ${rel(m.doneAt, 'ago')}</div>` : ''}${m.filed ? `<div class="oc-when">Filed ${plural(m.filed, 'new outcome')}</div>` : ''}<span class="chk">${CHECK}</span></div>${body}</div></div>`; }
  // Every badge that applies shows on the card, right to left from the corner: the question first, then a failed run, the review.
  // A signed card (a Backlog outcome) shows the sign on its post above it and no other label, one that never started included.
  const bs = [];
  if (m.asks) bs.push(`<a class="oc-badge you" href="${makeHash({ view: 'ticket', ticket: m.askId ?? m.id })}" data-oc-go data-kid-id="${esc(m.id)}">${plural(m.asks, 'question')}</a>`);
  if (m.stopped) bs.push('<div class="oc-badge bad">A run failed</div>');
  if (m.review) bs.push(`<div class="oc-badge rev" tabindex="0"><canvas class="oc-anim" aria-hidden="true"></canvas><span>${esc(m.review)}</span>${m.reviews?.some(r => r.steps.length) ? `<div class="oc-tips" role="tooltip">${m.reviews.filter(r => r.steps.length).map(r => `<span class="oc-tip"><span class="m r"><span data-all="${esc(JSON.stringify(r.steps))}">${esc(r.steps[0])}</span></span></span>`).join('')}</div>` : ''}</div>`);
  if (m.justFiled) bs.push(`<div class="oc-badge paused filed" data-until="${m.justFiled.until}">${esc(m.justFiled.text)}</div>`);
  const badge = bs.length ? `<div class="oc-badges">${bs.join('')}</div>` : '';
  const sign = m.signed ? `<button type="button" class="oc-sign${m.holdsWork ? ' holds' : ''}" data-act="opause:${esc(m.id)}:off" data-tip="Remove sign" aria-label="Remove the stop sign on ${esc(m.id)}">${signSvg()}<i aria-hidden="true"></i></button>` : '';
  const lines = m.lines ?? []; // they are always in the markup; the CSS shows them while the outcome runs or waits on CI, and on hover otherwise
  // A card that holds outcomes always shows them; its own lines sit in a block of their own that, like any card's lines, shows only while it runs or on hover.
  const wl = wiresHtml(lines.map(l => l.cells)), wk = m.kids ? kidWires(m.kids) : '', wired = w => (w ? ' wired' : '');
  const rows = m.kids ? `<div class="oc-rows kids${wired(wk)}">${wk}${m.kids.map((k, i) => kidHtml(k, i, m.id, now)).join('')}</div>${lines.length ? `<div class="oc-rows oc-lines${lines.some(l => l.cells.some(c => c.c !== 'd')) ? ' due' : ''}${wired(wl)}">${linesHtml(lines, now, wl)}</div>` : ''}`
    : lines.length ? `<div class="oc-rows${wired(wl)}">${linesHtml(lines, now, wl)}</div>` : '';
  return `<div class="oc${m.signed ? ' signed' : ''}${m.running ? ' run' : ''}${m.ci || m.proof ? ' ci' : ''}${m.kids ? ' holds' : ''}${badge ? ' has-badge' : ''}${m.review ? ' review' : ''}${m.urgent ? ' ug-urgent' : ''}" data-oc="${esc(m.id)}">${sign}${m.urgent ? urgentMarkHtml(m.urgent) : ''}${badge}<div class="oc-card">${m.review ? REVRING : ''}<div class="oc-hd"><div class="oc-id">${esc(m.id)}</div><div class="oc-tt">${esc(m.title)}</div>${proofWaitHtml(m.proofWait)}${outsideHtml(m.outside)}${FY(m.fy)}</div>${rows}</div></div>`;
}
