// The card's HTML, pure: cardHtml(card model) -> string. Nothing here reads the page, the clock or a module variable
// (a time is an empty span the page's ticker fills).
import { makeHash } from '../model/route.js';
import { headWord, CELL_WORD, STAGE_WORD } from '../model/cells.js';
import { esc } from '../ui/html.js';
import { isWebUrl } from '../model/text.js';
import { cellHtml } from '../ui/cells.js';
import { rel } from '../ui/time.js';
import { plural, duration } from '../model/words.js';
import { signSvg } from '../ui/icons.js';
import { urgentMarkHtml } from '../ui/urgent-mark.js';

// What a cell's hover says last: the next thing you can do, or what the ticket waits on.
const HINT = { a: 'Back to work once it reads it', q: 'Click to answer', g: 'Waits on a merge or a check', x: 'Click to see why it stopped', d: 'Click to open the ticket' };
// A time for a cell's hover: running counts up from the start (m:ss), a waiting or stopped ticket says how long ago (ui/time.js).
const dayAt = t => { const d = new Date(t); return `${d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase()}`; };
import { CHECK, guides, markHtml, rowMarkHtml, watchedAt } from '../ui/marks.js';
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
  const held = !!c.waits?.length && (c.c === 'p' || (c.c === 'n' && !c.why)); // blocked: its waits line says it all
  // A wait on its own pull request is said by that pull request's lines; any other reason (no free slot, a stream that is off) stays, above them.
  const own = !!c.pr && OWN_WAIT.test(c.why ?? '');
  const step = held || own ? '' : c.mach ? machHtml(c.mach) : c.why ? `<span class="m one ${c.c}">${esc(shortWhy(c.why))}</span>` : c.c === 'p' ? `<span class="m p">${esc(c.wait ?? 'No job runs it now')}</span>` : c.c === 'r' ? (c.steps?.length ? `<span class="m r"><span data-all="${esc(JSON.stringify(c.steps))}">${esc(c.steps[0])}</span></span>` : '')
    : c.c === 'n' ? `<span class="m n">${c.after ? `Waits for ${esc(c.after)}` : 'Click to open the ticket'}</span>` : HINT[c.c] ? `<span class="m ${c.c}">${esc(HINT[c.c])}</span>` : '';
  // The agent's own status line (what it does this moment), under the step it is on.
  const act = c.c === 'r' && c.act ? `<span class="act">${esc(c.act)}</span>` : '';
  // The top says which ticket and for how long; the part under it says what matters now. A wait is said there, so the top does not name it too.
  const word = held || own || c.mach || (c.c === 'p' && timed) ? '' : ` <b class="w ${c.c}">${c.c === 'p' && c.wait && !c.why ? 'Waiting for a slot' : headWord(c.c, c.why)}${c.holder ? `: ${esc(c.holder.word)}` : ''}</b>`;
  const at = held || own || c.mach || (c.c === 'p' && timed) ? (timed ? `<span class="t">Waiting ${rel(c.since, 'dur')}</span>` : c.place ? time : '') : time;
  const body = `${step}${act}${c.pr ? prHtml(c.pr) : ''}${(c.waits ?? []).map(blockerHtml).join('')}`;
  return `<span class="oc-tip"><span class="th"><span class="h"><span>${esc(c.id)}${word}${FY(c.fy)}</span>${at}</span><span class="n">${esc(c.title)}</span></span>${body ? `<span class="tb">${body}</span>` : ''}</span>`;
}
// The ticket's own pull request: its name, then each check that is not fine and how many passed. A check says its state in words and by its mark.
// The hover sits inside the cell's link, so a link in it is a <b data-href> here; card/hover.js makes it a link in the box it draws.
// The engine's reason in one line: what it waits for or does next, without the detail after it (the ticket's own page has all of it). A first
// part that says nothing alone ("held: nothing changed ...") gives way to the next one.
export function shortWhy(why) {
  const all = String(why).replace(/\s*\([\s\S]*$/, '').replace(/\s+on\s+:/, ':').trim() || String(why).trim(); // "a free slot on :" is a machine the engine did not name
  const [head, ...rest] = all.split(/:\s+/);
  const s = /(after a failure|tries again)$/i.test(head) ? all : /^held$/i.test(head) && rest.length ? rest[0] : head; // a failure keeps its cause: the line ends in dots when it is long
  return s.slice(0, 1).toUpperCase() + s.slice(1);
}
// A wait for one machine: which one, why the last machine could not do it, and the line for it (model/machine-wait.js).
const machHtml = m => `<span class="mw"><span class="bt">${esc(m.head)}</span>${m.why ? `<span class="mr"><i>Why</i><span>${esc(m.why)}</span></span>` : ''}${m.line ? `<span class="mr"><i>Line</i><span>${esc(m.line)}</span></span>` : ''}</span>`;
const OWN_WAIT = /^waits for (checks on )?pull request \d+/i;
// What happens next to a pull request, and its state in one row of another ticket's hover.
const PR_NEXT = { conflict: 'Has a merge conflict', fail: 'Goes back to a run for a fix', cancelled: 'A check was cancelled', none: 'No checks yet', pass: 'Every check passed. It merges next.', skipped: 'Every check passed. It merges next.' };
const PR_WORD = { conflict: 'Merge conflict', fail: 'A check failed', cancelled: 'A check was cancelled', run: 'Checks run', queued: 'Checks are queued', pass: 'Checks passed', skipped: 'Checks passed' };
const PR_MARK = { conflict: 'fail', fail: 'fail', cancelled: 'cancelled', run: 'run', pass: 'pass', skipped: 'pass' };
const CK_WORD = { fail: 'Failed', cancelled: 'Cancelled', run: 'Running', queued: 'Queued', unknown: 'No result' };
const prName = pr => `PR: <b${isWebUrl(pr.url) ? ` data-href="${esc(pr.url)}"` : ''}>${esc(pr.name)}</b>`;
const ckRow = (s, name, word) => `<span class="ck ${s}"><i></i><span>${name}</span><em>${word}</em></span>`;
// A check's state, and how long it has run or how long it took when the engine sends its times.
const ckWord = x => (x.s === 'run' && x.from ? `Running, ${rel(x.from, 'dur')}` : x.s === 'fail' && x.from && x.to > x.from ? `Failed after ${esc(duration(x.to - x.from))}` : CK_WORD[x.s]);
const prHtml = pr => {
  const passed = pr.rows.length ? `${pr.passed} other${pr.passed === 1 ? '' : 's'}` : plural(pr.passed, 'check');
  // With every check passed, the line under the name says so: no row repeats it.
  const rows = !pr.rows.length && PR_NEXT[pr.state] ? '' : `${pr.rows.map(x => ckRow(x.s, esc(x.name), ckWord(x))).join('')}${pr.more ? ckRow(pr.moreIs, `${pr.more} more`, CK_WORD[pr.moreIs]) : ''}${pr.passed ? ckRow('pass', passed, 'Passed') : ''}`;
  return `<span class="prb"><span class="prn">${prName(pr)}</span><span>${PR_NEXT[pr.state] ?? 'Merges when its checks pass'}</span></span>${rows ? `<span class="cks"><span>Checks</span>${rows}</span>` : ''}`;
};
// A ticket a held cell waits for: its ID and title, where it stands, and the pull request that moves it. A blocker that waits too says what
// for by title, never by another ID.
const standOf = w => (w.step ? `Running: ${esc(w.step)}${w.from ? `, ${rel(w.from, 'dur')}` : ''}` : w.last ? `${w.stage === 'n' ? 'Not started' : 'Waiting'}. It waits for: ${esc(w.last.title)}` : w.stage ? esc(CELL_WORD[w.stage][0].toUpperCase() + CELL_WORD[w.stage].slice(1)) : '');
const linkRef = w => `<b data-href="${esc(makeHash({ view: 'ticket', ticket: w.id }))}" data-tk="${esc(w.id)}">${esc(w.id)}</b>`;
const blockerHtml = w => {
  const pr = w.pr ?? w.last?.pr, stand = standOf(w);
  return `<span class="blk"><span>${w.via ? 'Its outcome waits for' : 'Waits for'} ${linkRef(w)}</span>${w.title ? `<span class="bt">${esc(w.title)}</span>` : ''}${stand || pr ? `<span class="cks">${stand ? `<span>${stand}</span>` : ''}${pr ? ckRow(PR_MARK[pr.state] ?? 'queued', prName(pr), PR_WORD[pr.state] ?? 'No checks yet') : ''}</span>` : ''}</span>`;
};
// The plan's held node: what it waits on, one line a blocker: its number, its title and its stage. A hold that comes from the outcome says so.
const waitWords = w => (w.blocked ? `${w.via ? 'Its outcome is blocked by ' : 'Blocked by '}<b>${esc(w.id)}</b>${w.title ? `: ${esc(w.title)}` : ''}${w.stage ? `<i> · ${esc(CELL_WORD[w.stage])}</i>` : ''}`
  : `${w.via ? 'Its outcome waits on ' : 'Waits on '}<b>${esc(w.id)}</b>${w.title ? ` ${esc(w.title)}` : ''}${w.stage ? `<i> · ${esc(CELL_WORD[w.stage])}</i>` : ''}`);
export const waitsTip = c => (c.waits?.length ? `<span class="wts">${c.waits.map(w => `<span class="wt">${waitWords(w)}</span>`).join('')}</span>` : '');
// A cell is always a square with one glyph at most. A to-do ticket whose next step comes to the owner carries a dot centred in its square (never
// outside it, never the chip's .fy class), and no number; a plain to-do cell carries its place in the run order. A ticket that asked him and is now
// done shows the answered mark in the quiet done grey; the blue question cell stays for one that waits on him.
// A running one whose end comes to him holds a blue question mark inside its light: the question cell it turns into.
const own = c => !!c.fy && c.c === 'n';
// It is the page's one cell (cells.js) made a link: .oc-tk is the card's hook for its hover and layout, never a look.
// A cell's hover is a node tree in its markup by default. The graph holds thousands of cells, so it draws them with the hover as one text
// attribute (data-tip) and card/hover.js builds the nodes when the pointer reaches the cell: the same words, about ten times fewer nodes.
let lazyTips = false;
export function withLazyTips(draw) { const was = lazyTips; lazyTips = true; try { return draw(); } finally { lazyTips = was; } }
export const tkHtml = (c, now) => cellHtml(c.c, { tag: 'a', asked: c.asked, holder: c.holder, cls: `oc-tk${own(c) ? ' own' : ''}${c.fy && c.c === 'r' ? ' to-you' : ''}${c.waits?.length ? ' wait' : ''}${c.c === 'n' && c.place >= 100 && !c.fy ? ' n3' : ''}`,
  attrs: `href="${makeHash({ view: 'ticket', ticket: c.id })}" data-tk="${esc(c.id)}"${c.waits?.length ? ` data-waits="${esc(c.waits.map(w => w.id).join(' '))}"` : ''} data-oc-go aria-label="${esc(c.title ? `${c.id}: ${c.title}` : c.id)}"${lazyTips ? ` data-tip="${esc(tip(c, now))}"` : ''}`, num: own(c) ? '<i class="od"></i>' : c.c === 'n' && c.place ? c.place : '', inner: lazyTips ? '' : tip(c, now) });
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
const linesHtml = (ls, now, w, of = '') => `${w}${ls.map((l, i) => rowHtml(l, now, i, of)).join('')}`;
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
// A Done-when line's row. Each line (not a row of loose tickets) takes a hover and keyboard focus (data-line) that open its step panel
// beside the outcome card, built from the card model when it opens (card/hover.js cellTips, card/step-panel.js); the short tip of a
// muted line stays as the fallback when no model is found.
const rowHtml = (l, now, i = null, of = '') => `<div class="oc-row${l.tree ? ' tree' : ''}${l.met ? ' m' : ''}${l.ok ? ' ok' : ''}${l.loose ? ' loose' : ''}${l.after ? ' wait' : ''}"${treeAttr(l.tree)}${l.after || l.needs ? ' data-why' : ''}${l.card ? ' data-line' : ''}${l.card && of && i != null ? ` data-proof="${esc(of)}:${i + 1}"` : ''}${l.card || l.after || l.needs ? ' tabindex="0"' : ''}>${guides(l.tree)}${rowMarkHtml(l, c => tkHtml(c, now))}<span class="lb">${esc(l.text)}</span><span class="tks">${l.cells.length ? cellsHtml(l.cells, now, MAXC, i) : noneHtml(l) ? `<span class="oc-none">${esc(noneHtml(l))}</span>` : ''}</span>${l.after || l.needs ? whyTip(l) : ''}</div>`;

// A child row is the title, its marks and its state word in one link, then its tickets as cells beside it (links of their own, so never
// inside the row's link). A row holds fewer cells than a line, so the title keeps its room.
const KIDC = 3;
function kidHtml(k, i, parent, now) {
  const say = `${k.rev ? '<canvas class="oc-anim kq rv" role="img" aria-label="Review running"></canvas>' : ''}${k.mg ? '<span class="kq mg" role="img" title="Merging on GitHub" aria-label="Merging on GitHub"></span>' : ''}${k.q ? `<span class="kq qn" data-ask-node="${esc(k.id)}">${k.q} Q</span>` : ''}`;
  // Its status is the mark before its title, the same as a line's (ui/marks.js): the check once done, else the ring. A done child has nothing else: no word, no cells.
  const mark = k.done ? `<span class="oc-met" role="img" aria-label="Done">${CHECK}</span>` : '<span class="oc-ring" role="img" aria-label="Not done yet"></span>';
  const word = !k.done && k.word ? `<span class="kw${k.word === STAGE_WORD.stopped ? ' x' : k.word === STAGE_WORD.waiting ? ' q' : ''}">${esc(k.word)}</span>` : '';
  // A child with no tickets that waits is muted like a waiting line, and its hover says why.
  const wait = !k.done && k.after;
  return `<div class="oc-kid${k.done ? ' all' : ''}${k.holds ? ' holds' : ''}${wait ? ' wait' : ''}" data-kid="${esc(parent)}" data-kid-id="${esc(k.id)}"${wait ? ' data-why' : ''}><a class="kl" href="${makeHash({ view: 'outcomes', id: k.id })}" data-oc-go>${mark}<span class="kt">${esc(k.title)}</span>${say}${word}</a>${!k.done && k.cells?.length ? `<span class="tks">${cellsHtml(k.cells, now, KIDC, i)}</span>` : ''}${wait ? whyTip(k) : ''}</div>`;
}

// The line under an open card's title: how long until the next outcome review. The page's clock keeps the time moving.
const ET_AT = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };
const at = t => new Date(t).toLocaleString('en-US', ET_AT);
const reviewSay = r => (r.state === 'running' ? 'Outcome Review: running' : r.state === 'line' ? `Outcome Review: #${r.place} in line` : `Next Outcome Review: ${rel(r.at, 'left')}`);
const nextReviewHtml = r => (r ? `<div class="oc-pw">${reviewSay(r)}</div>` : '');
// The same line once every line is met: when the final review started or is set to run, what holds it, or that it is next.
const finalReviewHtml = f => (f ? `<div class="oc-pw">Final review ${f.state === 'running' ? (f.at ? `started ${at(f.at)}` : 'runs now') : f.state === 'set' ? `set for ${at(f.at)}` : f.state === 'line' ? `is #${f.place} in line` : f.state === 'held' ? `on hold: ${esc(f.why)}` : 'is next'}</div>` : '');
// The review's border spinner (the graph card study): an SVG rect traced by a dash, so it moves at one speed along every edge and corner.
const REVRING = '<svg class="oc-revring" aria-hidden="true"><rect pathLength="100"/></svg>';
export function cardHtml(m, now = null) { // now is unused: a time is a span the page fills
  // A done card shows its day and a check; on hover it opens its lines, every one met.
  if (m.done) { const ls = (m.lines ?? []).map(l => ({ ...l, met: true, ok: !l.loose })), body = m.kids ? `<div class="oc-rows kids">${m.kids.map((k, i) => kidHtml(k, i, m.id, now)).join('')}${ls.map((l, i) => rowHtml(l, now, i, m.id)).join('')}</div>` : ls.length ? `<div class="oc-rows">${ls.map((l, i) => rowHtml(l, now, i, m.id)).join('')}</div>` : '';
    return `<div class="oc done" data-oc="${esc(m.id)}"><div class="oc-card"><div class="oc-hd"><div class="oc-id">${esc(m.id)}</div><div class="oc-tt">${esc(m.title)}</div>${m.doneAt ? `<div class="oc-when">Reached ${rel(m.doneAt, 'ago')}</div>` : ''}${m.filed ? `<div class="oc-when">Filed ${plural(m.filed, 'new outcome')}</div>` : ''}<span class="chk">${CHECK}</span></div>${body}</div></div>`; }
  // Every badge that applies shows on the card, right to left from the corner: the question first, then a failed run, the review.
  // A signed card (a Backlog outcome) shows the sign on its post above it and no other label, one that never started included.
  const bs = [];
  if (m.asks) bs.push(`<a class="oc-badge you" href="${makeHash({ view: 'ticket', ticket: m.askId ?? m.id })}" data-oc-go data-kid-id="${esc(m.id)}">${plural(m.asks, 'question')}</a>`);
  if (m.stopped) bs.push('<div class="oc-badge bad">A run failed</div>');
  if (m.review) bs.push(`<div class="oc-badge rev" tabindex="0"><canvas class="oc-anim" aria-hidden="true"></canvas><span>${esc(m.review)}</span>${m.reviews?.some(r => r.steps.length) ? `<div class="oc-tips" role="tooltip">${m.reviews.filter(r => r.steps.length).map(r => `<span class="oc-tip"><span class="m r"><span data-all="${esc(JSON.stringify(r.steps))}">${esc(r.steps[0])}</span></span>${r.act ? `<span class="act">${esc(r.act)}</span>` : ''}${r.since ? `<span class="t">Running ${rel(r.since, 'dur')}</span>` : ''}</span>`).join('')}</div>` : ''}</div>`);
  if (m.finalWait && !m.review) bs.push(`<div class="oc-badge paused">All lines met</div>`);
  if (m.justFiled) bs.push(`<div class="oc-badge paused filed" data-until="${m.justFiled.until}">${esc(m.justFiled.text)}</div>`);
  const badge = bs.length ? `<div class="oc-badges">${bs.join('')}</div>` : '';
  const sign = m.signed ? `<button type="button" class="oc-sign${m.holdsWork ? ' holds' : ''}" data-act="opause:${esc(m.id)}:off" data-tip="Remove sign" aria-label="Remove the stop sign on ${esc(m.id)}">${signSvg()}<i aria-hidden="true"></i></button>` : '';
  const lines = m.lines ?? []; // they are always in the markup; the CSS shows them while the outcome runs or waits on CI, and on hover otherwise
  // A card that holds outcomes always shows them; its own lines sit in a block of their own that, like any card's lines, shows only while it runs or on hover.
  const pills = lines.some(l => watchedAt(l) != null) ? ' pills' : ''; // one watched proof widens the mark column of every line, so the words stay in one column
  const wl = wiresHtml(lines.map(l => l.cells)), wk = m.kids ? kidWires(m.kids) : '', wired = w => (w ? ' wired' : '');
  const rows = m.kids ? `<div class="oc-rows kids${wired(wk)}">${wk}${m.kids.map((k, i) => kidHtml(k, i, m.id, now)).join('')}</div>${lines.length ? `<div class="oc-rows oc-lines${lines.some(l => l.cells.some(c => c.c !== 'd')) ? ' due' : ''}${pills}${wired(wl)}">${linesHtml(lines, now, wl, m.id)}</div>` : ''}`
    : lines.length ? `<div class="oc-rows${pills}${wired(wl)}">${linesHtml(lines, now, wl, m.id)}</div>` : '';
  return `<div class="oc${m.signed ? ' signed' : ''}${m.running ? ' run' : ''}${m.ci || m.proof ? ' ci' : ''}${m.kids ? ' holds' : ''}${badge ? ' has-badge' : ''}${m.review ? ' review' : ''}${m.urgent ? ' ug-urgent' : ''}" data-oc="${esc(m.id)}">${sign}${m.urgent ? urgentMarkHtml(m.urgent) : ''}${badge}<div class="oc-card">${m.review ? REVRING : ''}<div class="oc-hd"><div class="oc-id">${esc(m.id)}</div><div class="oc-tt">${esc(m.title)}</div>${nextReviewHtml(m.nextReview)}${finalReviewHtml(m.finalReview)}${FY(m.fy)}</div>${rows}</div></div>`;
}
