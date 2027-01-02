// The graph page's chrome around the canvas drawn by graph/render.js: the title card top left (the workstream picker as the title, its pause), the work stream's note card under it (streamNoteHtml), one tools bar top right, the beacon for
// what needs you at the top centre, the find box and the picked node's card. Pure: the page's "order numbers"
// switch state comes in as `nums`, the Meters switch as `meters` (null: the engine has no meters).
import { icon, signSvg } from '../ui/icons.js';
import { makeHash } from '../model/route.js';
import { stageWord, wsName } from '../model/words.js';
import { FIND_ROWS } from '../model/tickets.js';
import { cellOf, holderOf, stateWords } from '../model/cells.js';
import { cellHtml } from '../ui/cells.js';
import { esc } from '../ui/html.js';
import { pauseIconBtn } from '../ui/pause.js';
import { outHref } from './shared.js';
import { slotBtnsHtml, slotCellsHtml } from './slots.js';
import { button, toolButton } from '../ui/parts.js';
import { markdown } from '../ui/markdown.js';
import { STREAM_NOTE_MAX, STREAM_NOTE_NEAR, streamNoteLen } from '../model/stream-layout.js';

// Turn-on-or-off controls are switches, not buttons that say on or off.
const sw = (act, on, label) => `<button type="button" class="gsw" role="switch" aria-checked="${!!on}" data-act="${act}"><i aria-hidden="true"></i><span>${label}</span></button>`;
const sep = '<i class="vsep" aria-hidden="true"></i>';
// The waits between this stream and others: one thin line for each outcome at the other end, out of the card's side to a glowing handle
//. Left: what this stream waits on. Right: what waits on it. Pointing at a handle
// shows that outcome under the card, always in the same place; a click opens its stream's graph. Past HANDLES, the last one stands for the rest.
const HANDLES = 5, CARD_H = 94, LINE = 24, step = 16;
function handlesHtml(list, side, tap = null) {
  if (!list?.length) return '';
  const shown = list.length > HANDLES ? [...list.slice(0, HANDLES - 1).map(x => [x]), list.slice(HANDLES - 1)] : list.map(x => [x]);
  const word = side === 'in' ? 'Waits on' : 'Blocks';
  return shown.map((xs, i) => {
    const y = CARD_H / 2 + (i - (shown.length - 1) / 2) * step, dy = CARD_H / 2 - y + step / 2, m = step / 2, x = xs[0];
    const d = side === 'in' ? `M${LINE + 8} ${dy}C${LINE - 4} ${dy} ${LINE - 4} ${m} 8 ${m}` : `M0 ${dy}C12 ${dy} 12 ${m} ${LINE} ${m}`;
    const label = `${word} ${xs.map(o => `${o.title}, in ${wsName(o.ws)}`).join('; ')}`;
    const href = makeHash({ view: 'graph', ws: x.ws });
    return `<a class="gh ${side}${tap === href ? ' tap' : ''}" href="${href}" style="top:${y - m - 1}px;height:${step}px" aria-label="${esc(label)}"><svg width="${LINE + 8}" height="${step}" aria-hidden="true"><path d="${d}"/></svg><i></i></a>`
      + `<div class="ghtip ${side}" aria-hidden="true">${xs.length > 1 ? restTip(xs, word) : oneTip(x, word, side)}</div>`;
  }).join('');
}
const oneTip = (x, word, side) => `<p class="k">${word} <b>${esc(wsName(x.ws))}</b></p><p class="t">${esc(x.title)}</p>
  <p class="s">${esc(stageWord(x.stage))}${x.lines ? ` · ${x.met} of ${x.lines} lines met` : ''}</p>
  ${x.left.length ? `<ul>${x.left.slice(0, 3).map(l => `<li>${esc(l)}</li>`).join('')}${x.left.length > 3 ? `<li class="m">+${x.left.length - 3} more</li>` : ''}</ul>` : ''}
  <p class="f">${side === 'in' ? 'Holds up' : 'Waits for'} ${x.mine.slice(0, 2).map(t => `<b>${esc(t)}</b>`).join(', ')}${x.mine.length > 2 ? ` +${x.mine.length - 2} more` : ''}</p>`;
const restTip = (xs, word) => `<p class="k">${word} ${xs.length} more</p><ul>${xs.slice(0, 8).map(x => `<li>${esc(x.title)} <span>${esc(wsName(x.ws))}</span></li>`).join('')}${xs.length > 8 ? `<li class="m">+${xs.length - 8} more</li>` : ''}</ul>`;

// Move cards: two fixed slots in the tools bar. The Move cards button turns
// the mode on and, pressed, off again; Reset layout sits on its right, holding its place unseen off the mode and off while no card
// is moved. Each move is kept as it is made (Cmd+Z undoes it), so there is no Save layout or Cancel: the button and
// Esc only end the mode.
// arrange: { scope, on, has, framing } (the graph level it acts on, the mode, a saved layout exists, frames are made here).
export function arrangeHtml(arrange) {
  if (!arrange) return '';
  const { scope, on, has, framing } = arrange, s = ` data-scope="${esc(scope)}"`, off = ' disabled tabindex="-1" aria-hidden="true"';
  const slot = (cls, act, label, dis = false) => toolButton(`${cls}${on ? '' : ' slot'}`, `data-act="${act}"${s}${on ? (dis ? ' disabled' : '') : off}`, label);
  const main = toolButton(`garr-m${on ? ' on' : ''}`, `aria-pressed="${!!on}" data-act="garr:${on ? 'off' : 'on'}"${s}`, 'Move cards');
  // Frame: on a work stream's graph, at any time; it frames the selected cards (Cmd+drag selects them).
  const frame = framing ? `${toolButton('', `data-act="gframe:new" title="Frame the selected cards. Cmd+drag a box to select them."`, `Frame`)}` : '';
  return `${frame}${main}${slot('garr-r', 'garr:reset', 'Reset layout', !has)}`;
}

// The graph's layout controls, top right, loose on the canvas (no card around them). They are stateful, in one place:
//   off: [Frame selected cards, only with two or more cards selected] [Edit layout | v], the v opening the view options (Hide done, Order numbers, Short card height).
//   on:  [Frame selected cards, as above] [Reset layout] [Save layout]; the options menu is gone. Each move is kept as it is made, so Save layout ends the mode (Esc does the same).
// Frame sits to the left of the others, never over a card; the row is anchored right, so showing it moves nothing else.
export function editLayoutHtml(arrange, options) {
  const { scope, on, has, framing } = arrange ?? { scope: '', on: false, has: false, framing: false }, s = ` data-scope="${esc(scope)}"`;
  const frame = framing ? toolButton('gframe-btn', 'data-act="gframe:new" title="Frame the selected cards. Cmd+drag a box to select them."', 'Frame selected cards') : '';
  if (on) return `${frame}${toolButton('garr-r', `data-act="garr:reset"${s}${has ? '' : ' disabled'}`, 'Reset layout')}${toolButton('garr-m on', `data-act="garr:off"${s}`, 'Save layout')}`;
  const main = arrange ? toolButton('garr-m', `data-act="garr:on"${s}`, 'Edit layout') : '';
  const menu = options ? `<details class="gopt" data-keep-open>${toolButton('gopt-s', 'aria-label="View options" title="View options"', icon('chevron-down', 14), { tag: 'summary' })}<div class="gopt-m" role="group" aria-label="View options">${options}</div></details>` : '';
  return `${frame}<span class="gsplit">${main}${menu}</span>`;
}

// The note of the open work stream: one Markdown card floating at the top left of the canvas, under the ribbon, mirroring Edit layout at the
// top right (never part of the ribbon). notes: { text, edit: { text, err? } | null }. No text and not typing: an icon button, Add note, always
// shown. Text: the card (STREAM_NOTE_W x STREAM_NOTE_H, a longer note scrolls inside it with a soft fade), drawn by ui/markdown.js with single new
// lines kept; a click on it or Enter opens its raw text in the same card, at the same size. Typing: Enter is a new line, Cmd+Enter or a click
// away saves, Esc drops; near the limit the card says how many characters are left; a refused save keeps the text with its reason in the card.
// Under 761 px the card takes the page's width in the page flow (graph.css).
const noteLeft = text => STREAM_NOTE_MAX - streamNoteLen(text);
function streamNoteHtml(notes) {
  if (!notes) return '';
  const { text, edit } = notes;
  if (edit) {
    const left = noteLeft(edit.text), near = left <= STREAM_NOTE_NEAR;
    return `<div class="gfloat ntf nt-card edit"><textarea class="sn-in" aria-label="Note about this work stream" placeholder="A note about this work stream. Markdown works.">${esc(edit.text ?? '')}</textarea>${edit.err ? `<p class="sn-err" role="alert">${esc(edit.err)}</p>` : ''}<p class="sn-foot"><span>Cmd+Enter saves, Esc drops</span><span class="sn-left${left < 0 ? ' sn-over' : ''}" data-left>${near ? (left < 0 ? `${-left} over` : `${left} left`) : ''}</span></p></div>`;
  }
  if (!text.trim()) return `<div class="gfloat ntf">${toolButton('nt-add', 'data-act="snote" aria-label="Add note" title="Add note"', icon('scroll-text', 16))}</div>`;
  return `<div class="gfloat ntf nt-card"><div class="nt-read md" data-act="snote" tabindex="0" role="group" aria-label="Note about this work stream. Click or press Enter to edit.">${markdown(text, { breaks: true })}</div></div>`;
}

// Workstreams: the graph shows one at a time (or all, as rows). The title is the menu that picks which, so the name shows once
//. The header holds the picker and its pause: no count, no note and no other line under it.
// Each row: whether the workstream runs or is paused, its name with its open outcomes after a bullet and its slots as cells under
// it (the ones in use lit), and its questions in the question cell of a child outcome row (none: no cell).
// slotsOf: id => model/lanes.js streamSlots, or null (no slot model: no cells).
// Its count and its paused or running mark are Home's (model/home.js, read in graph-data.js): the factory pause shows once, on the pause.
// The title card holds two things apart. On top the switcher, a card of its own: which stream, its questions, the list; all of
// it is one button. Under it the open stream's controls: pause, its slots as cells, − and +. In the list a row opens its stream and only its pause is
// another control. The name's click area covers its whole box (graph.css .wsn::after).
const slotsSay = ss => ss.held || `${ss.used} of ${ss.slots} slot${ss.slots === 1 ? '' : 's'} in use`;
const asksHtml = n => (n ? `<span class="kq qn" title="${n} question${n === 1 ? '' : 's'} for you">${n} Q</span>` : '');
const cellsHtml = ss => (ss ? slotCellsHtml(ss, 'wslots', slotsSay(ss), 8) : '');
// The slots are not read yet: the ribbon still holds its places, two empty wells and a − and + that do nothing, so the parts never arrive later and push the rest.
const waitingCells = '<span class="cells wslots" role="img" aria-label="Slots not read yet" title="Slots not read yet">' + cellHtml('n') + cellHtml('n') + '</span>';
const waitingBtns = () => ['One fewer slot|−', 'One more slot|+'].map(x => toolButton('slstep', `aria-label="${x.split('|')[0]}" disabled`, x.split('|')[1])).join('');
function workstreamMenu(streams, ws, { slotsOf, pause, pending }) {
  const row = x => `<div class="wsr${x.off ? ' off' : ''}">${pauseButton({ id: x.id, off: x.off, label: wsName(x.id) })}
    <span class="wnm"><a class="wsn" href="${makeHash({ view: 'graph', ws: x.id })}">${esc(wsName(x.id))}</a>${cellsHtml(slotsOf(x.id))}</span>${asksHtml(x.questions)}</div>`;
  const ss = slotsOf(ws);
  return `<div class="wssw${pause?.off || pause?.factory ? ' off' : ''}"><details class="wsdd" data-keep-open><summary class="wsn" title="Pick a workstream">${esc(wsName(ws))}</summary>
      <div class="wslist">${streams.filter(x => x.id !== ws).map(row).join('')}</div></details>${asksHtml(streams.find(x => x.id === ws)?.questions)}${icon('chevron-down', 14)}</div>
    <div class="wset">${pauseButton(pause)}<span class="wscells">${cellsHtml(ss)}</span>${slotBtnsHtml(ss, pending)}</div>`;
}
// One pause for the whole workstream graph (every outcome in it); "all" when no single workstream is open. Home's pause icon,
// on the title card; the factory pause shows it paused and held, with where to lift it in its tooltip.
function pauseButton(p) {
  if (p?.factory) return pauseIconBtn({ off: true, held: true, label: 'The whole factory is paused', title: 'The whole factory is paused. Resume it from Home.' });
  if (!p) return '';
  const verb = p.off ? 'resume' : 'pause', Verb = p.off ? 'Resume' : 'Pause';
  return pauseIconBtn({ act: p.all ? `ws:all:${verb}` : `ws:${verb}:${p.id}`, off: p.off, label: `${Verb} ${p.label}`, title: `${Verb} ${p.label}` });
}
// Selected: its name, its done-when, and its tickets with their states. An outcome's card already shows its lines and tickets: no second box.
function pickedHtml(pick) {
  if (!pick || pick.kind === 'outcome') return '';
  if (pick.kind === 'portal') {
    return `<b class="gi-t">${esc(pick.title)}</b><p class="f">${esc(pick.key)} · in another workstream</p>
      <span class="gi-b">${button('sm', `href="${makeHash({ view: 'graph', ws: pick.ws, ticket: pick.key })}"`, `Open its workstream <kbd>↩</kbd>`, { tag: 'a' })}`
      + `${button('sm ghost', `href="${outHref(pick.key)}"`, `Open outcome`, { tag: 'a' })}</span>`;
  }
  const title = pick.face?.title ? pick.face.title.charAt(0).toUpperCase() + pick.face.title.slice(1) : pick.title;
  const state = pick.stage === 'live' ? 'Running' : esc(pick.stage === 'held' ? stateWords(pick) : stageWord(pick.stage));
  const waits = pick.face?.waits ? `<ul class="pieces"><li class=""><i></i><span>Waits on ${esc(pick.face.waits.id)} ${esc(pick.face.waits.title)}</span></li></ul>` : '';
  const open = pick.outcome ? `<span class="gi-b">${button('sm', `href="${outHref(pick.outcome, 'tickets', pick.key)}"`, `Open ticket <kbd>↩</kbd>`, { tag: 'a' })}</span>` : '';
  return `<b class="gi-t">${esc(title)}</b><p class="f">${esc(pick.key)} · ${state}${pick.where ? ` · in ${esc(pick.where)}` : ''}</p>
      ${waits}
      ${open}`;
}
// Find: six rows, each with its state; a count of the rest. at: the row the arrow keys highlight.
function findBox(search, hits, at = 0) {
  if (search == null) return '';
  // A row: the state as its cell (the word is for screen readers only), the whole title, wrapped, then id · outcome · work stream · priority.
  const meta = h => [h.key, h.out, h.ws && wsName(h.ws), h.priority].filter(Boolean).map(esc).join(' · ');
  const hit = (h, i) => `<button type="button" data-act="gfly:${esc(h.key)}" ${i === at ? 'class="on"' : ''}>${cellHtml(cellOf(h), { label: stageWord(h.stage), holder: holderOf(h, cellOf(h)) })}<span class="gfind-b"><span class="gfind-t">${esc(h.title)}</span><span class="gfind-m">${meta(h)}</span></span></button>`;
  const more = hits.length > FIND_ROWS ? `<p class="gfind-n">${hits.length - FIND_ROWS} more match. Type more words to narrow it.</p>` : '';
  const rows = search && hits.length ? `<div class="gfind-r">${hits.slice(0, FIND_ROWS).map(hit).join('')}</div>${more}` : search ? '<p class="gfind-n">No ticket or outcome by that name</p>' : '';
  const input = `<input id="g-find" class="inp" type="search" value="${esc(search)}" placeholder="Find a ticket or outcome" aria-label="Find a ticket or outcome" autocomplete="off" spellcheck="false">`;
  return `<div class="gfloat gfind" role="search">${input}
    ${rows}</div>`; // a child of the tools bar (graphHtml): it opens under the bar, clear of every tool
}
// The graph before its first card: the shape of the graph in quiet placeholders (a workstream's head, then its outcome cards at their real
// width), under the real tools. Nothing here names a ticket, a number or a state. It stays until the canvas has drawn its first card
// (graph.css hides it behind a drawn canvas), so the tools never sit over an empty page, and a card that arrives takes the place of a placeholder.
const skelCard = '<div class="gsk-c" aria-hidden="true"><div class="skel gsk-t"></div><div class="skel gsk-l"></div><div class="skel gsk-l s"></div><div class="gsk-f"><i class="skel"></i><i class="skel"></i><i class="skel"></i></div></div>';
const skelLane = n => `<div class="gsk-lane" aria-hidden="true"><div class="gsk-h"><div class="skel gsk-t"></div><div class="skel gsk-l s"></div></div><div class="gsk-cards">${skelCard.repeat(n)}</div></div>`;
export const graphSkeletonHtml = () => `<div class="gskel" role="status" aria-busy="true" aria-label="Reading the graph">${skelLane(2)}${skelLane(3)}${skelLane(1)}</div>`;
// The whole graph page while no outcome is read yet: the same page as the drawn one, so the first cards take its place with no move.
export const graphLoadingHtml = () => `<div class="graph home"><h1 class="vh">Graph</h1>
    <div class="gbody"><div class="gcanvas" id="graph-canvas" data-own aria-label="Outcomes"></div>
      <div class="gleft"><div class="gfloat gtools gtitle"><div class="gt-row"><span class="skel gsk-title" aria-hidden="true"></span></div></div></div>
      <div class="gfloat gcam gbar" role="toolbar" aria-label="Graph tools"><span class="gnav">${toolButton('', 'disabled', 'Edit layout')}</span></div>
      ${graphSkeletonHtml()}</div></div>`;
// Why a graph with no card is empty: one line and the one action there is. Only after a read has finished (the caller says `read`).
export function zeroHtml({ ws, hideDone, anyDone, ownDone }) {
  if (hideDone && (ws ? ownDone : anyDone)) return `<div class="gempty center calm" role="status"><h2>Hide done is hiding every outcome</h2><p>${ws ? 'Every outcome in this workstream is done.' : 'Every outcome is done.'} Turn Hide done off to see them.</p>${button('acc', 'data-act="ghidedone"', 'Show done outcomes')}</div>`;
  if (ws) return `<div class="gempty center calm" role="status"><h2>No open outcomes here</h2><p>${ownDone ? 'Every outcome in this workstream is done.' : 'Nothing is filed in this workstream yet.'}</p>${ownDone ? button('acc', 'data-act="ghidedone"', 'Show done outcomes') : ''}${button(ownDone ? '' : 'acc', `href="#/new"`, 'New outcome <kbd>c</kbd>', { tag: 'a' })}</div>`;
  return `<div class="gempty center calm" role="status"><h2>No outcomes yet</h2><p>Each outcome you start shows here as a card, with its tickets.</p>${button('acc lg', `href="#/new"`, `New outcome <kbd>c</kbd>`, { tag: 'a' })}</div>`;
}
const toolBtn = (act, label, key) => `${toolButton('', `data-act="${act}"${act === 'gfind' ? ' aria-label="Find a ticket or outcome"' : ''}`, `${label} <kbd>${key}</kbd>`)}`;

// Options the caller may pass: sel, msg, sign (the Stop sign mode is on), wsSlots (the open work stream's slots: model/lanes.js streamSlots) and pending (the writes on their way), undo (the last change on the graph, which an Undo takes back), search, hits, findAt (the hit the arrow keys highlight), sheet, ws, wsPause, nums, meters (filter, filters, pieces, runsN, nest are accepted and ignored).
export function graphHtml(data, { sel, msg = null, sign = false, search = null, hits = [], findAt = 0, sheet = '', ws = null, wsPause = null, wsSlots = null, slotsOf = null, pending = {}, tap = null, nums = true, short = false, meters = null, hideDone = null, arrange = null, undo = null, msgWhy = null, read = true, anyDone = false, ownDone = false, streamNotes = null }) {
  const outsN = data.frames ? data.frames.map(f => ({ key: f.id, title: f.title, d: f.d, asks: 0 })) : data.nodes.filter(n => n.kind === 'outcome');
  const tix = data.nodes.filter(n => n.kind === 'ticket');
  const byT = data.frames; // counts come from the tickets on the canvas
  const switches = (hideDone == null ? '' : sw('ghidedone', hideDone, 'Hide done')) + sw('gnums', nums, 'Order numbers') + sw('gheight', short, 'Short card height');
  const streams = data.streams ?? [];
  const wsMenu = ws && streams.length > 1 ? workstreamMenu(streams, ws, { slotsOf: slotsOf ?? (() => null), pause: wsPause, pending }) : '';
  // With tickets on the canvas each one already shows its own question, so only the outcome view lists them here.
  const pick = sel && data.nodes.find(n => n.key === sel);
  const picked = pickedHtml(pick);
  // The graph fills the window. Its controls float over it: tools at the top left, the camera at the top right,
  // the beacon for what needs you top left under the title, and the picked node's card at the bottom right.
  // The graph's own title card, top left: its name (the workstream picker when there is a choice), its pause and its slots
  //. Every other tool sits in one bar, top right; the beacon floats on its own under the title card, clear of the
  // cards and the meters, as in the approved mock (it is never part of the title card).
  const gtitle = ws ? wsName(ws) : 'All outcomes';
  const label = data.lanes ? 'Outcomes by workstream' : 'Outcomes';
  const titleHtml = wsMenu || `<b class="gt" title="${esc(gtitle)}">${esc(gtitle)}</b>`;
  // A work stream's slots, after its pause.
  const openSlots = ws ? wsSlots : null;
  const st = wsMenu ? streams.find(x => x.id === ws) : null, handles = handlesHtml(st?.ins, 'in', tap) + handlesHtml(st?.outs, 'out', tap);
  const gmsg = msg ? `<span class="gmsg" role="alert" data-why="${esc(msgWhy ?? 'notice')}">${esc(msg)}</span>` : '';
  const bar = `<span class="gnav"><span class="garr" data-garr>${editLayoutHtml(arrange ?? { scope: '', on: false, has: false }, switches)}</span></span>`;
  // The meters strip: the page fills it on its own clock (draw.js drawMeters), so a reading never redraws the graph.
  const strip = ''; // the machine figures live in the footer now
  const card = pick && pick.kind !== 'outcome' && sheet ? `<div class="gfloat gsheet">${sheet}</div>` : picked ? `<aside class="gfloat gins" aria-label="Selected">${picked}</aside>` : '';
  const empty = !data.nodes.length && !data.frames?.length;
  const bare = !ws && empty && read; // nothing to find, fit or pause: the tools wait for the first outcome
  return `<div class="graph home"><h1 class="vh">Graph</h1>
    <div class="gbody"><div class="gcanvas" id="graph-canvas" data-own aria-label="${label}"></div>
      ${bare ? '' : `<div class="gleft"><div class="gfloat gtools gtitle${wsMenu ? ' ws' : ' one'}">${wsMenu ? `${wsMenu}${gmsg}` : `<div class="gt-row"><div class="wssw${wsPause?.off || wsPause?.factory ? ' off' : ''}">${titleHtml}</div><div class="wset">${pauseButton(wsPause)}<span class="wscells">${openSlots ? cellsHtml(openSlots) : waitingCells}</span>${openSlots ? slotBtnsHtml(openSlots, pending) : waitingBtns()}</div></div>${gmsg}`}${handles}</div></div>
      <div class="gfloat gcam gbar" role="toolbar" aria-label="Graph tools">${bar}${strip}${findBox(search, hits, findAt)}</div>${ws ? streamNoteHtml(streamNotes) : ''}`}
      ${empty && read ? zeroHtml({ ws, hideDone: !!hideDone, anyDone, ownDone }) : graphSkeletonHtml()}
      ${bare ? findBox(search, hits, findAt) : ''}
      ${card}${undo ? `<div class="gfloat gundo" role="status"><span>${esc(undo)}</span>${toolButton('', `data-act="gundo"`, `Undo`)}</div>` : ''}</div></div>`;
}
