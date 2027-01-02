import { morph } from '../core/morph.js';
import { askKey } from '../keep.js';
import { planLanes } from '../model/lanes.js';
import { layersHtml, paintLanes } from './lanes.js';
import { wsName, cap } from '../model/words.js';
import { esc } from '../ui/html.js';
import { ENTER_MS } from '../core/timing.js';
import { firstCard } from '../core/times.js';
import { makeHash } from '../model/route.js';
import { cellOf, holderOf, segOf, forYou, stateWords, cellWord } from '../model/cells.js';
import { cardHtml, waitsTip, withLazyTips } from '../card/view.js';
const outcomeCard = card => withLazyTips(() => cardHtml(card)); // the graph holds thousands of cells: their hovers are built when the pointer reaches one
import { FY } from '../ui/fy.js';
import { cellHtml, cells } from '../ui/cells.js';
import { rel } from '../ui/time.js';
import { fillTimes } from '../core/mount.js';
import { localHtml, localTimes } from '../model/local-time.js';
import { CARD, NEST_W, layout, laneFlow, stablePositions, separate, curveD, placeSaved, stubSpots, outStubSpots, makeRoom, fitFrames, NOTE_SLOT } from './layout.js';
import { graphState, apply, boundsOf, firstView, focusOf, syncSize, flyView, seenW, seenTop, glide, aimAt, reaim, refit } from './camera.js';
import { attachInput, lightWire, markSel, openRoom } from './input.js';
import { plural } from '../model/words.js';
import { signZones, withPost, SIGN_ROOM, ZONE } from '../model/signs.js';
import { NOTE_MAX, TEXT_SIZES, textSize } from '../model/stream-layout.js';
import { signSvg } from '../ui/icons.js';
import { startFrames, unframedStarts } from '../model/graph-data.js';
// The stop sign a card would get, offered on hover or focus where the sign stands once put: the faded sign with its words. One click puts it on.
const signGhost = id => `<button type="button" class="oc-ghost" data-act="gsignadd:${esc(id)}" data-tip="Add stop sign" aria-label="Put a stop sign on ${esc(id)}">${signSvg()}<i></i></button>`;


// The graph page's canvas: a node editor. Each outcome (or, one level in, each ticket) is a node card with an id,
// a title, the square progress cells the rail uses, ports on its sides, and wires to what it waits on. A dot grid
// sits behind, a minimap sits in the corner. Nodes are HTML in a "world" that pans and zooms with one CSS transform;
// the wires are one SVG in the same world. This file draws: cards, wires, frames, the minimap. The Arrange bar is the view's
// (views/graph-chrome.js arrangeHtml), from the store's S.garr.
// Where cards go is layout.js, the view is camera.js, the pointer is input.js.

const STATE = { waiting: 'waiting', live: 'working', running: 'working', done: 'done', stopped: 'failed', held: 'held', open: '', ready: '', new: '' };
// The rail's cells (.c in app.css): done filled, running outlined with one travelling light, needs you ember, failed red,
// not started an empty well. A ticket the tracker marks in progress with no engine run is 'p': the outline, no light.
// A graph node's stage as the one cell letter: 'live' is a ticket with an engine run, the other stages are the tracker's.
// why: a held node's engine reason (model/cells.js), which picks its look.
export const nodeCell = (st, why = null) => cellOf({ id: 'n', stage: st === 'live' ? 'running' : st, why }, { live: st === 'live' ? new Set(['n']) : new Set() });
// reads: which of them have an answer being read (graphData sets it from the page's reading map).
export const segOfStages = (stages, whys = [], reads = []) => segOf(stages.map((st, i) => ({ id: i, stage: st === 'live' ? 'running' : st, why: whys[i] ?? null })), { live: new Set(stages.flatMap((st, i) => (st === 'live' ? [i] : []))), reading: new Set(reads.flatMap((r, i) => (r ? [i] : []))) });
// The note under an outcome card of a work stream's graph (look B: a slip joined to the card's foot). It is part of the card, so it
// moves with it, takes the card's width and wraps, and the card is measured with it (nothing below overlaps it). Its text is never cut.
// note: { text, edit, can } its text, whether it is being typed, and whether this graph keeps notes (only a work stream's does).
const NOTE_TIP = 'Double-click to edit the note. Clear it to remove it.';
// S, M, L and XL for a frame's name or a card's note: `act` and `attrs` say whose; the size in use is pressed.
export const sizePickHtml = (cur, act, attrs = '') => `<span class="tsz" role="group" aria-label="Text size">${TEXT_SIZES.map(z => `<button type="button" class="tsz-b" aria-pressed="${z === cur}" data-act="${act}${z}"${attrs}>${z}</button>`).join('')}</span>`;
export function noteHtml(id, note) {
  if (!note?.can) return '';
  const ts = textSize(note.size);
  if (note.edit) return `<div class="gnote edit ts-${ts}"><textarea class="gnote-in" data-note="${esc(id)}" maxlength="${NOTE_MAX}" rows="2" placeholder="A short note" aria-label="Note under this card, at most ${NOTE_MAX} characters">${esc(note.text ?? '')}</textarea></div>`;
  if (note.text) return `<div class="gnote ts-${ts}" data-note="${esc(id)}" title="${NOTE_TIP}">${esc(note.text)}</div>${sizePickHtml(ts, 'nsize:', ` data-id="${esc(id)}"`)}`;
  return `<button type="button" class="gnote add" data-act="cnote" data-id="${esc(id)}">Add a note</button>`;
}
export function graphCardHtml(n, mini = false, note = null) { // exported for the tests (the signature test builds the same markup the draw does)
  // Start: where an outcome's work begins. Every ticket that waits on nothing hangs off it, so the first column reads as "can start now".
  if (n.kind === 'start') return `<div class="gn start${n.parked ? ' parked' : ''}" data-id="${esc(n.id)}"><i class="port out"></i><span>${n.title && n.title !== 'Start' ? esc(wsName(n.title)) : 'Start'}</span>${n.parked ? '<em class="pk">Does not run</em>' : ''}</div>`;
  // Portal: another workstream's base node, in the root's column. Its wires go to the outcomes here that wait on it;
  // hovering it lists what they wait on, and a row of that list opens the outcome's own card beside it (card/hover.js). A double-click opens that workstream. `out`: the other way, that workstream's outcomes
  // wait on outcomes here, so the wires come in and the list says what waits.
  if (n.kind === 'portal') {
    const tip = (n.items ?? []).map(x => `<li><a class="pt-row" href="${makeHash({ view: 'graph', ws: n.ws, ticket: x.key })}" data-oc-go data-kid-id="${esc(x.key)}" data-ws="${esc(n.ws)}"><span class="ni">${esc(x.key)}${cellHtml(nodeCell(x.stage, x.why))}</span><span class="pt-t">${esc(x.title)}</span><em>${n.out || n.both ? 'Waits on' : 'Holds'} ${esc(x.for)}</em></a></li>`).join('');
    return `<div class="gn start portal ${STATE[n.stage] || 'open'}" data-id="${esc(n.id)}">${n.both ? '<i class="port in"></i><i class="port out"></i>' : `<i class="port ${n.out ? 'in' : 'out'}"></i>`}<span>${esc(wsName(n.ws))}</span><b class="pn">${(n.items ?? []).length}</b>${tip ? `<div class="ptip" role="tooltip"><div class="k">${n.out || n.both ? 'Waiting on outcomes here' : 'Outcomes here wait on'}</div><ul>${tip}</ul></div>` : ''}</div>`;
  }
  const cls = `gn ${n.kind} ${STATE[n.stage] || 'open'}${n.live?.length || n.stage === 'live' ? ' live' : ''}`;
  const ports = '<i class="port in"></i><i class="port out"></i>';
  // An unsigned outcome card holds the sign it would get, shown only under the pointer in the Stop sign mode (graph.css .oc-ghost).
  if (n.kind === 'outcome' && n.card) return `<div class="${cls} ocn${n.parked ? ' parked' : ''}${n.card.signed ? ' signed' : ''}" data-id="${esc(n.id)}">${ports}${n.card.signed ? '' : signGhost(n.key)}${outcomeCard(n.card)}${noteHtml(n.id, note)}</div>`;
  if (n.kind === 'outcome') {
    // The pictures it has made so far, when its tickets carry them; the cells are the progress.
    const pics = n.pics?.length ? `<div class="viz pics">${n.pics.map(u => `<span class="pic"><img data-src="${esc(u)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()"></span>`).join('')}</div>` : '';
    const ask = n.asks ? `<div class="pv ask">${plural(n.asks, 'question')}</div>` : '';
    const live = !ask && n.live?.length && n.status ? `<div class="pv">${esc(n.status)}</div>` : '';
    // Kept plain, since a graph holds many: the ID above the title, then the done-when lines as checkboxes.
    // No header strip, no count line, no progress bar: the checks are the progress.
    const dw = (n.lines ?? []).length ? `<ul class="checks">${n.lines.map(l => `<li class="${l.met ? 'ok' : ''}"><i></i><span>${esc(l.text)}</span>${l.cnt ? `<em>${l.cnt.d} of ${l.cnt.n}</em>` : ''}</li>`).join('')}${n.more ? `<li class="more">+${n.more} more</li>` : ''}</ul>` : '';
    return `<div class="${cls} site${n.parked ? ' parked' : ''}" data-id="${esc(n.id)}">${ports}<div class="nb"><span class="ni">${esc(n.key)}${n.sample ? '<span class="tg">Sample</span>' : ''}</span><div class="tt">${esc(n.title)}</div>${n.parked ? '<span class="pk">Does not run</span>' : ''}${ask || live}${pics}${dw}</div></div>`;
  }
  const meta = n.kind === 'external' ? `In ${esc(n.where ?? 'another outcome')}` : [n.repo, n.lane].filter(Boolean).map(esc).join(' · ');
  const f = n.face ?? {};
  const fy = n.kind === 'ticket' ? (n.fy !== undefined ? n.fy : forYou(n)) : null; // graphData says it (it has the page's ctx)
  const tag = (fy ? FY(fy) : '') + (f.tag ? `<span class="tk ${f.kind}">${esc(f.tag)}</span>` : f.kind === 'hand' ? '<span class="tk hand">By hand</span>' : '');
  const title = f.title ?? n.title;
  const sc = n.reading ? 'a' : nodeCell(n.stage, n.why), state = cellHtml(sc, { holder: holderOf(n, sc) }); // the one state mark: a cell, the same as the rail (an answer being read: 'a')
  // A ready ticket held by an open blocker: the card's held look (one small, even dashed edge) and its tip, one line a blocker.
  const hold = n.kind === 'ticket' && n.holds?.length && (!STATE[n.stage] || n.stage === 'held')
    ? { cls: ' wait', html: `<svg class="wring" aria-hidden="true"><rect x=".5" y=".5" rx="7.5"/></svg><div class="ptip wtip" role="tooltip">${waitsTip({ waits: n.holds })}</div>` } : { cls: '', html: '' };
  if (mini) return `<div class="${cls}${hold.cls} mini" data-id="${esc(n.id)}">${hold.html}${ports}<div class="nh"><span class="ni">${esc(n.key)}</span>${tag}${state}</div><div class="nb"><div class="tt">${esc(cap(title))}</div>${f.pics?.length ? faceHtml(n, { pics: f.pics, picsMore: f.picsMore }) : ''}</div></div>`;
  // The only state words: a running ticket's time, an answer being read, and what a held ticket waits on, in the engine's words (no cell says that).
  const sw = n.stage === 'live' && f.since != null ? `Running ${rel(f.since, 'dur')}` : n.reading ? cellWord('a') : n.stage === 'held' ? esc(stateWords(n)) : '';
  const ts = sw || meta ? `<div class="ts">${sw ? `<span class="sw">${sw}</span>` : ''}${meta ? `<span>${meta}</span>` : ''}</div>` : '';
  return `<div class="${cls}${f.kind ? ` k-${f.kind}` : ''}${hold.cls}" data-id="${esc(n.id)}">${hold.html}${ports}<div class="nh"><span class="ni">${esc(n.key)}</span>${tag}${state}</div>
    <div class="nb">${title && title !== n.key ? `<div class="tt">${esc(cap(title))}</div>` : ''}${faceHtml(n, f)}${ts}</div></div>`;
}

// The context that matters most for this ticket: the question it asks, its pictures, its pull request, its checklist.
// What it waits on is the wire, so it is not said again here.
function faceHtml(n, f) {
  const out = [];
  if (f.ask) out.push(`<div class="fx q"><b>?</b><span>${esc(f.ask)}</span></div>`);
  if (f.pics?.length) out.push(`<div class="pics">${f.pics.map(u => `<span class="pic"><img data-src="${esc(u)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()"></span>`).join('')}${f.picsMore ? `<span class="pic more">+${f.picsMore}</span>` : ''}</div>`);
  const chips = [];
  if (f.pr) chips.push(`<span class="chip-pr">Pull request #${f.pr.n}</span>`);
  if (f.checks) chips.push(`<span class="chip-ck"><i style="width:${Math.round((f.checks.d / f.checks.n) * 100)}%"></i></span><span class="ckn">${f.checks.d}/${f.checks.n}</span>`);
  if (chips.length) out.push(`<div class="fxr">${chips.join('')}</div>`);
  return out.join('');
}

const FSTATE = { waiting: 'waiting', running: '', done: '', open: '' };
// A frame: the outcome id, its title, and the same cells as the rail, one per ticket inside.
const frameHtml = f => `<div class="gframe ${FSTATE[f.stage] ?? ''}" data-key="gframe:${esc(f.id)}" style="left:${f.x}px;top:${f.y}px;width:${f.w}px;height:${f.h}px">
  <div class="fh"><span class="ni">${esc(f.id)}</span><a href="${makeHash({ view: 'graph', ticket: f.id })}">${esc(f.title)}</a>${cells(f.seg, 10)}</div></div>`;

// A frame you made on a work stream's graph (look B): a grey area with no line, its name a grey label above it
// that you type in, and Remove frame beside the name (its cards stay where they are). In the Move cards mode its edges size it.
const EDGES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
// The name wraps to the frame's width and grows taller, never cut: its box sits on a hidden copy of the text (data-v) that sizes it.
export const userFrameHtml = (f, on) => `<div class="gfr" data-key="gfr:${esc(f.id)}" data-frame="${esc(f.id)}" style="left:${f.x}px;top:${f.y}px;width:${f.w}px;height:${f.h}px">
  <div class="gfr-head"><div class="gfr-tw ts-${textSize(f.size)}" data-v="${esc(f.title ?? '')}"><textarea class="gfr-t" data-act="gframe:title" data-id="${esc(f.id)}" rows="1" placeholder="Name this frame" aria-label="Frame name" autocomplete="off" spellcheck="false">${esc(f.title ?? '')}</textarea></div>${sizePickHtml(textSize(f.size), `gframe:size:${esc(f.id)}:`)}<button type="button" class="gfr-x" data-act="gframe:del:${esc(f.id)}">Remove frame</button></div>${on ? EDGES.map(d => `<i class="gfr-e ${d}" data-edge="${d}" aria-hidden="true"></i>`).join('') : ''}</div>`;

const NO_MOTION = '(prefers-reduced-motion:reduce)';
const SVG_DEFS = '<defs><marker id="xws-end" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 1.5 L9 5 L0 8.5" class="xws-tip"/></marker></defs>';

// The picked card is lit with its neighbours; `sel` is a class set after the build, so a pick never rebuilds a card.
function select(c, sel) {
  c.sel = sel;
  for (const [id, e] of c.els) e.classList.toggle('sel', c.byId.get(id)?.key === sel);
  c.cam.box._hov = null; // a card still under the pointer is lit again at its next move
  c.light(c.picked());
}

// Draw the graph of one level into #graph-canvas. The picture is built only when something it shows changed: the
// signature holds everything the drawing reads, and NOT the window size (a resize only moves the camera: camera.syncSize)
// and NOT the pick (the class is set on the card that is already there). The callbacks are fresh on every call.
// onUnlink({ from, to }): a click on a line between two outcome cards; onReorder({ moved, col }): a card dragged up or down its column.
// arrange: { on, saved, frames, notes, noted, note } Move cards on this level (the store's state) and its stored layout (with each
// card's note, whether this level keeps notes and the card whose note is being typed); onArrange(id, [x, y], size) is told where a
// drag dropped a card; onGroup({ id: [x, y] }, { id: size }) where a drag dropped several selected cards (input.js); onNote(id) a
// double-click on a card's note; onFrame({ id, dx, dy } | { id, rect }) a frame dragged or sized in the Move cards mode.
export function drawGraph(root, data, { scope = 'all', sel = null, onPick, onOpen, overlay = null, onLink = null, onUnlink = null, onReorder = null, onArrange = null, onGroup = null, onNote = null, onFrame = null, linkErr = null, linkWhy = null, arrange = null } = {}) {
  const box = root.querySelector('#graph-canvas');
  if (!box || !box.clientWidth) return;
  const { scopes } = graphState;
  const arr = { on: !!arrange?.on }, stored = { saved: arrange?.saved ?? {}, frames: arrange?.frames ?? [] };
  data = { ...data, links: unframedStarts(data.links, stored.frames) }; // no start wire into a frame
  const st = scopes.get(scope) ?? { view: null, fit: String(scope).startsWith('plan:') ? 0.6 : false }; // the Plan tab's framed graph opens zoomed out, text still readable
  scopes.set(scope, st);
  // The first view is placed under the floating tools, and the tools can still change after it (a strip of meters that is there for one draw and gone in the next): a view the pointer has not moved is placed again when that edge moves.
  const edge = String(scope).startsWith('plan:') ? undefined : seenTop(box);
  if (st.view && !st.touched && st.edge !== edge) st.view = null;
  const entering = graphState.lastScope !== scope; graphState.lastScope = scope;
  const byId = new Map(data.nodes.map(n => [n.id, n]));
  attachInput(box); // once per canvas element
  if (box._selScope !== scope || !onGroup) box._sel = null; // a selection belongs to the level it was made on
  box._selScope = scope;

  // Render the cards, measure them, then place them.
  const wired = new Set(data.links.flatMap(l => [l.source, l.target])); // done tickets with no wires show small
  const noteOf = id => ({ text: arrange?.notes?.[id] ?? '', size: arrange?.noteSizes?.[id], edit: arrange?.note === id, can: !!arrange?.noted });
  const model = data.lanes ?? null; // lane rows, each a node graph (lanes.js), when the engine has lanes
  const inner = `${model ? layersHtml(model) : ''}${stored.frames.map(f => userFrameHtml(f, arr.on)).join('')}<svg class="gwires" data-key="wires" width="1" height="1"></svg>${data.nodes.map(n => graphCardHtml(n, !!data.frames || (!!data.columns?.length && n.stage === 'done' && !wired.has(n.id)), noteOf(n.id))).join('')}`;
  // The same picture is not drawn again: a background load that changes nothing leaves every node, wire and open question where it is,
  // so hover and focus survive and nothing flickers. Everything the drawing reads is in the signature.
  const sig = (() => { try { return JSON.stringify([scope, inner, data.links, data.frames, data.columns, data.streams, model, overlay ? [overlay.kind, overlay.node, overlay.cls, overlay.key ?? overlay.html] : null, linkErr, !!onUnlink, data.ws ? data.nodes.map(n => n.order ?? null) : null, arr.on, stored]); } catch { return null; } })();
  if (sig && box._sig === sig && box.firstElementChild && box._g && st.view) { // a level whose view was reset (resetGraph) is drawn again, and fitted
    const c = box._g;
    Object.assign(c, { byId, arr, cb: { onPick, onOpen, onLink, onUnlink, onReorder, onArrange, onGroup, onNote, onFrame } });
    markSel(box);
    if (c.sel !== sel) select(c, sel);
    fillTimes(box);
    const z = root.querySelector('[data-zoom]'), t = `${Math.round(st.view.k * 100)}%`; if (z) { c.cam.zoom = z; if (z.textContent !== t) z.textContent = t; }
    syncSize(box);
    return;
  }
  // A level already on the page is patched in place, never built again: a card or an open question box that stays on the page keeps
  // its node, so no click replays a fade or restarts a light. Only another level builds anew.
  const patch = !entering && !!box._g && !!st.view && box.firstElementChild?.classList.contains('gworld') ? box.firstElementChild : null;
  box._sig = sig;
  const W = box.clientWidth, H = box.clientHeight;
  const world = patch ?? document.createElement('div');
  box.classList.toggle('lanes', !!model);
  // The question box is one node of the world, filled by hand below: the same ticket on the same card keeps it.
  const ovKey = overlay ? `ov:${overlay.kind}:${overlay.node}:${overlay.of ?? ''}` : null;
  const boxWas = !!patch?.querySelector('.qnode');
  const body = localHtml(`${inner}${ovKey ? `<div data-own data-key="${esc(ovKey)}" class="qnode on${overlay.cls ? ` ${overlay.cls}` : ''}"></div>` : ''}`);
  if (patch) {
    // the classes the page set on a card (picked, in focus, lit, kept by an open card beside it) go back before anything is measured, so no filter eases from dimmed again
    const held = [...patch.querySelectorAll('.gn, .pt-row')].map(e => [e, ['sel', 'focus', 'lit', 'oc-keep', 'roomopen'].filter(k => e.classList.contains(k))]);
    morph(patch, body);
    for (const [e, ks] of held) for (const k of ks) e.classList.add(k);
    for (const e of patch.querySelectorAll('.gn.focus')) if (e.dataset.id !== overlay?.node) e.classList.remove('focus');
    for (const e of box.querySelectorAll('.gmini, .glinkerr')) e.remove();
  } else {
    world.className = 'gworld';
    world.innerHTML = body;
    box.replaceChildren(world);
  }
  if (overlay) for (const e of world.querySelectorAll('.gn')) if (e.dataset.id === overlay.node) e.classList.add('focus');
  fillTimes(box);
  if (entering && !matchMedia(NO_MOTION).matches) { box.classList.remove('enter'); void box.offsetWidth; box.classList.add('enter'); setTimeout(() => box.classList.remove('enter'), ENTER_MS); }
  const els = new Map([...world.querySelectorAll('.gn')].map(e => [e.dataset.id, e]));
  for (const [id, e] of els) e.style.width = `${data.frames ? NEST_W : CARD[byId.get(id).kind]}px`;
  // A start or stream label grows to its whole name on one line, so no work stream name draws outside its pill.
  for (const e of els.values()) if (e.classList.contains('start')) { const w = parseFloat(e.style.width); e.style.width = 'max-content'; e.style.width = `${Math.max(w, Math.ceil(e.offsetWidth))}px`; }
  // Measured at rest: a card under the pointer hides its cell row while its rows pop out, so it would measure short (graph.css .gmeasure).
  // The flow and the saved spots use each card at 100%; zoomed out, its note is measured again at the zoom in use for the room it takes
  // there (makeRoom, below).
  box.classList.add('gmeasure');
  const gk = world.style.getPropertyValue?.('--gk') || '';
  if (gk) world.style.setProperty('--gk', '1');
  const size = new Map([...els].map(([id, e]) => [id, { w: e.offsetWidth, h: e.offsetHeight }]));
  if (gk) world.style.setProperty('--gk', gk);
  const zoomed = gk && gk !== '1' ? new Map([...els].map(([id, e]) => [id, { w: e.offsetWidth, h: e.offsetHeight }])) : size;
  box.classList.remove('gmeasure');
  if (data.nodes.length) { box.classList.add('painted'); firstCard({ view: 'graph' }); } // the first card is there: the placeholders behind it go (graph.css .gskel)
  stored.frames = fitFrames(stored.frames, stored.saved, size); // a frame fitted round a card kept open gives the room back when it closes
  // In lane mode each lane is its own node graph, laid out by the same flow as one outcome's tickets.
  // A lane stays a wide band: each group of outcomes joined by wires is its own flow, and the groups sit side by
  // side, biggest first; outcomes with no wire fill a grid after them, no taller than the tallest group.
  const laneFlowOf = ids => laneFlow(ids, data.links, byId, size);
  const plan = model ? planLanes(model, size, laneFlowOf) : null;
  const { pos, heads, frames = [], quiet } = plan ? { pos: plan.pos, heads: [] } : layout({ ...data, nodes: data.nodes.filter(n => !n.out) }, size, W); // an `out` stub is placed after every card (outStubSpots)
  // Unplaced work never runs: it has no wire, and sits to the left of the workstream's root label, top-aligned with it.
  const r0 = pos.get('__start');
  if (r0) { let y = r0.y; for (const n of data.nodes) if (n.parked && n.kind !== 'start' && pos.has(n.id)) { pos.set(n.id, { x: r0.x - (size.get(n.id)?.w ?? 300) - 40, y }); y += (size.get(n.id)?.h ?? 80) + 16; } }
  // An outcome graph you edit lays out afresh when its waits or its slot order change, so each card goes to its new column or place at once.
  const shape = onUnlink ? JSON.stringify([data.links.map(l => `${l.source}>${l.target}`), data.ws ? data.nodes.map(n => n.order ?? null) : null]) : null;
  if (st.shape !== shape) { st.mem = null; st.shape = shape; }
  if (!plan && !frames.length) { const kept = stablePositions(st.mem, pos, size, heads); st.mem = kept.mem; for (const [id, p] of kept.pos) pos.set(id, p); } // every card already on the page keeps its place
  if (plan) paintLanes(world, plan, els);
  else for (const [id, e] of els) { const p = pos.get(id) ?? { x: 0, y: 0 }; e.style.left = `${p.x}px`; e.style.top = `${p.y}px`; }
  for (const n of data.nodes) if (n.out && stored.saved[n.id]) pos.set(n.id, { x: 0, y: 0 }); // a stub you moved is placed with the cards you moved
  // The cards you moved stay where you put them while the spot is clear; the rest stay where the flow put them, clear of every frame.
  for (const [id, p] of placeSaved(new Map([...pos].filter(([id]) => els.has(id))), size, stored)) { pos.set(id, p); const e = els.get(id); e.style.left = `${p.x}px`; e.style.top = `${p.y}px`; }
  // Another work stream's stub sits left of the first card it feeds, wherever that card now is, unless you moved the stub.
  if (data.ws) for (const [id, p] of stubSpots(data, pos, size, stored.saved)) { pos.set(id, p); const e = els.get(id); e.style.left = `${p.x}px`; e.style.top = `${p.y}px`; }
  if (data.ws) for (const [id, p] of outStubSpots(data, pos, size, stored.saved)) { pos.set(id, p); const e = els.get(id); e.style.left = `${p.x}px`; e.style.top = `${p.y}px`; }
  // Nothing overlaps: not a card that grew, not a place you saved. Cards inside outcome frames are laid by the frame.
  // A signed card counts the post above it, so no card sits on the post; the card itself keeps its row (design C).
  const posted = id => !!byId.get(id)?.card?.signed;
  // A card in a frame you drew is left to makeRoom (below), which grows its frame and moves the rows below as a whole.
  const framed = new Set(stored.frames.flatMap(f => f.members));
  const sepPos = new Map([...pos].filter(([id]) => els.has(id) && !framed.has(id)).map(([id, p]) => [id, posted(id) ? withPost(p, size.get(id)).p : p]));
  const sepSize = new Map([...size].map(([id, z]) => [id, posted(id) ? withPost(pos.get(id) ?? { x: 0, y: 0 }, z).z : z]));
  // The held zones' cards keep the zone's room clear of every other card (its stripes, its name, its edge).
  const signNodes = data.nodes.map(n => ({ id: n.id, signed: !!n.card?.signed, holdsWork: !!n.card?.holdsWork }));
  const ownLinks = data.links.filter(l => l.kind !== 'cross'); // a sign's zone holds cards of this graph, never another stream's stub
  const held = new Map(), room = { l: ZONE.pad + ZONE.gap, t: ZONE.top, r: ZONE.pad + ZONE.gap, b: ZONE.bottom };
  for (const z of signZones(signNodes, ownLinks, pos, size)) for (const c of z.cards) held.set(c, { key: z.id, ...room });
  if (!frames.length) for (const [id, q] of separate(sepPos, sepSize, held)) if (q !== sepPos.get(id)) { const p = posted(id) ? { x: q.x, y: q.y + SIGN_ROOM } : q; pos.set(id, p); const e = els.get(id); e.style.left = `${p.x}px`; e.style.top = `${p.y}px`; }
  // Room at this zoom: a frame grows to hold its cards, and the rows under a note or a frame's name move down by what they take more
  // than at 100% (makeRoom). The cards were measured at this zoom (the world keeps its --gk); camera.js draws again when it changes.
  let shownFrames = stored.frames;
  if (!plan && (stored.frames.length || world.querySelector('.gnote[data-note]'))) {
    const head = Object.fromEntries([...world.querySelectorAll('.gfr')].map(e => [e.dataset.frame, e.querySelector('.gfr-head')?.offsetHeight ?? 0]));
    // A frame's name keeps clear of a held zone round a card above it and of the row under a card where its note's buttons show.
    const keep = {};
    for (const [id, e] of els) {
      const slot = [...e.children].some(c => c.classList.contains('tsz') || c.matches('.gnote.add')) ? NOTE_SLOT : 0;
      if (held.has(id)) keep[id] = { l: ZONE.pad, t: ZONE.top + (posted(id) ? SIGN_ROOM : 0), r: ZONE.pad, b: Math.max(ZONE.bottom, slot) };
      else if (slot) keep[id] = { l: 0, t: 0, r: 0, b: slot };
    }
    const room = makeRoom(new Map([...pos].filter(([id]) => els.has(id))), zoomed, stored.frames, head, keep);
    for (const [id, z] of zoomed) size.set(id, z); // the wires and the moves read each card as it is drawn
    for (const [id, p] of room.pos) { pos.set(id, p); const e = els.get(id); e.style.left = `${p.x}px`; e.style.top = `${p.y}px`; }
    const fel = new Map([...world.querySelectorAll('.gfr')].map(e => [e.dataset.frame, e]));
    for (const f of (shownFrames = room.frames)) { const e = fel.get(f.id); if (e) Object.assign(e.style, { top: `${f.y}px`, height: `${f.h}px` }); }
  }
  box._roomK = parseFloat(world.style.getPropertyValue?.('--gk')) || 1;
  for (const f of frames) { const ns = data.nodes.filter(n => n.frame === f.id); f.seg = segOfStages(ns.map(n => n.stage), ns.map(n => n.why), ns.map(n => n.reading)); }
  // Each stop sign's held zone: a striped area behind the signed card and the cards it holds after it (design C).
  const zones = signZones(signNodes, ownLinks, pos, size);
  const zoneHtml = zones.flatMap(z => z.rects.map((r, i) => `<div class="gsignz${z.tight ? ' tight' : ''}" data-key="sign:${esc(z.id)}:${i}" data-sign="${esc(z.id)}" style="left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px">${i ? '' : `<b${z.tight ? '' : ` style="margin:${z.corner.y - r.y}px 0 0 ${z.corner.x - r.x}px"`}>${z.holds ? 'Held: holds work now' : 'Held by your sign'}</b>`}</div>`)).join('');
  world.insertAdjacentHTML('afterbegin', zoneHtml + frames.map(frameHtml).join('') + heads.map((h, i) => `<div class="ghead" data-key="head:${i}" style="left:${h.x}px;width:${h.w}px">${esc(h.text)}</div>`).join(''));

  // Wires: out port (right of the header) to in port (left of the next), a cubic curve.
  // Into a ticket that needs you: the accent wire. Every other wire is neutral; running work's wire moves.
  const svg = world.querySelector('.gwires');
  // Where a node's out port (right edge) or in port (left edge) sits in world pixels: the wires and the link drag both use it.
  const portAt = (id, side) => { const p = pos.get(id), z = size.get(id); return [p.x + (side === 'out' ? z.w : 0), p.y + (byId.get(id)?.card ? 20 : 13)]; };
  // A line back to a card on its left goes around the cards: wireD reads where every card is now (a drag moves them).
  const cardsNow = () => [...els.keys()].filter(id => pos.has(id)).map(id => ({ ...pos.get(id), ...size.get(id) }));
  const wireD = (a, b, cards = cardsNow()) => curveD(portAt(a, 'out'), portAt(b, 'in'), cards);
  const cards = cardsNow(), outcomeLinks = n => (n > 1 ? `, ${n} outcome links` : ''); // n: the outcome links the line stands for (folded outcomes add more)
  const drawn = quiet?.size ? data.links.filter(l => l.kind !== 'start' || !quiet.has(l.target)) : data.links; // a staggered card has no start wire
  svg.innerHTML = SVG_DEFS + drawn.filter(l => pos.has(l.source) && pos.has(l.target)).map(l => {
    const a = byId.get(l.source), b = byId.get(l.target);
    const cls = b.stage === 'waiting' ? 'ask' : '';
    const cross = ((data.frames && a.frame !== b.frame) || l.kind === 'proposed' ? ' cross' : '') + (l.kind === 'start' ? ' start' : '') + (l.kind === 'cross' ? ' xws' : ''); // a wait between two outcomes, or a proposed one; xws: between two workstreams
    return `<path class="${cls}${cross}" d="${wireD(l.source, l.target, cards)}" data-a="${esc(l.source)}" data-b="${esc(l.target)}" stroke-width="1.5"${l.kind === 'cross' ? ' marker-end="url(#xws-end)"' : ''}/>`;
  }).join('') + (onUnlink ? data.links.filter(l => pos.has(l.source) && pos.has(l.target) && byId.get(l.source).kind === 'outcome' && byId.get(l.target).kind === 'outcome' && l.kind !== 'proposed')
    // A wider, unseen line over each wait between two outcomes takes the click that removes it.
    .map(l => `<path class="whit" d="${wireD(l.source, l.target, cards)}" data-a="${esc(l.source)}" data-b="${esc(l.target)}"><title>${esc(`Remove: ${byId.get(l.target).key} waits on ${byId.get(l.source).key}${outcomeLinks(l.n)}`)}</title></path>`).join('') : '');
  for (const l of drawn) { els.get(l.source)?.classList.add('po'); els.get(l.target)?.classList.add('pi'); }
  // One start line to each frame that waits on nothing outside it, ending at the middle of its left edge. The frame as drawn,
  // grown to hold its cards; a parked work stream starts nothing.
  const startNode = data.nodes.find(n => n.kind === 'start' && n.id === '__start');
  const fromStart = startNode && !startNode.parked && pos.has(startNode.id) ? startFrames(data.links, shownFrames) : [];
  const frameD = f => curveD(portAt(startNode.id, 'out'), [f.x, f.y + f.h / 2]);
  if (fromStart.length) { svg.insertAdjacentHTML('beforeend', fromStart.map(f => `<path class="start fr" d="${frameD(f)}" data-a="${esc(startNode.id)}" data-f="${esc(f.id)}" stroke-width="1.5"/>`).join('')); els.get(startNode.id)?.classList.add('po'); }

  // A question opens as its own node to the right of the node that asks, joined by an amber wire; the rest dims.
  // It lives in the world, so it pans and zooms with it.
  let fresh = false; // a question box drawn for the first time
  let fitQ = null; // sets the question box to the room the canvas has now (below)
  if (overlay && pos.has(overlay.node)) {
    const p = pos.get(overlay.node), s0 = size.get(overlay.node);
    const ov = world.querySelector('.qnode');
    const key = overlay.key ?? askKey(overlay.html);
    fresh = ov._askKey == null;
    if (ov._askKey !== key) { // new words, a pick or a note: patch what differs, so focus, scroll and typed text stay
      if (ov._askKey == null && boxWas) ov.classList.add('still'); // one box takes another's place: no second fade in
      morph(ov, overlay.html); ov._askKey = key; fillTimes(ov);
    }
    const qx = p.x + s0.w + 70, qy = p.y;
    Object.assign(ov.style, { left: `${qx}px`, top: `${qy}px` });
    const [x1, y1] = [p.x + s0.w, p.y + 13];
    svg.insertAdjacentHTML('beforeend', `<path class="askw" d="M${x1} ${y1}C${x1 + 35} ${y1} ${qx - 35} ${qy + 13} ${qx} ${qy + 13}"/>`);
    box.classList.add('dim');
    els.get(overlay.node)?.classList.add('focus');
    if (!ov._held) { ov._held = true; ov.addEventListener('pointerdown', e => e.stopPropagation()); ov.addEventListener('wheel', e => e.stopPropagation()); }
    // Beside the outcome pane the box is no taller than the canvas under the floating tools, so it shows whole at its real size;
    // its choices scroll inside it (graph.css .qopts).
    const Wv = seenW(box); ov.style.maxHeight = Wv < W ? `${Math.max(320, H - seenTop(box) - 80)}px` : '';
    pos.set('__q', { x: qx, y: qy }); size.set('__q', { w: ov.offsetWidth, h: ov.offsetHeight });
    // The box's height limit is the room under the tools: a canvas or tools of another height give it again (camera.reaim), so the card rests the same whichever came first.
    fitQ = () => { ov.style.maxHeight = seenW(box) < box.clientWidth ? `${Math.max(320, box.clientHeight - seenTop(box) - 80)}px` : ''; size.set('__q', { w: ov.offsetWidth, h: ov.offsetHeight }); };
  } else box.classList.remove('dim');

  // Bounds, first view (fit, never above 100%) and the minimap.
  const bb = boundsOf([...pos].map(([id, p]) => [p.x, p.y, p.x + size.get(id).w, p.y + size.get(id).h]), frames.map(f => [f.x, f.y, f.x + f.w, f.y + f.h]).concat(stored.frames.map(f => [f.x, f.y - 32, f.x + f.w, f.y + f.h]), zones.flatMap(z => z.rects.map(r => [r.x, r.y, r.x + r.w, r.y + r.h])), plan ? [plan.box] : [])); // a frame's name sits above it; a held zone holds its sign's post
  // The level's first view at a canvas size; camera.syncSize places it again on a resize while nothing has moved it.
  const place = (W, H) => {
    // A big graph opens where the work is: on a card that runs, else on one that waits for you.
    let focus = null;
    const inPlan = String(scope).startsWith('plan:');
    if (!inPlan) {
      const hot = [...pos].filter(([id]) => byId.get(id)?.stage && STATE[byId.get(id).stage] === 'working');
      const at = hot.length ? hot : [...pos].filter(([id]) => STATE[byId.get(id)?.stage] === 'waiting');
      focus = focusOf(at.map(([id, p]) => ({ x: p.x, y: p.y, ...size.get(id) })));
    }
    return firstView(bb, W, H, st.openFit, focus, inPlan ? undefined : seenTop(box), [...pos].map(([id, p]) => ({ x: p.x, y: p.y, h: size.get(id).h }))).view;
  };
  if (!st.view) { st.openFit = st.fit; st.view = st.first = place(W, H); st.fit = false; st.touched = false; st.edge = edge; } // first view keeps card text at its real size; Fit shows it all
  const mm = document.createElement('div');
  mm.className = 'gmini';
  const ms = Math.min(150 / (bb.x1 - bb.x0 || 1), 90 / (bb.y1 - bb.y0 || 1));
  mm.innerHTML = [...pos].filter(([id]) => byId.has(id)).map(([id, p]) => `<i class="${STATE[byId.get(id).stage] ?? ''}" style="left:${6 + (p.x - bb.x0) * ms}px;top:${6 + (p.y - bb.y0) * ms}px;width:${Math.max(3, size.get(id).w * ms)}px;height:${Math.max(2, size.get(id).h * ms)}px"></i>`).join('') + '<b class="vw"></b>';
  mm.style.width = `${(bb.x1 - bb.x0) * ms + 12}px`; mm.style.height = `${(bb.y1 - bb.y0) * ms + 12}px`;
  box.append(mm);
  const cam = { fitQ, st, place, pos, size, bb, W, H, world, box, ms, vw: mm.querySelector('.vw'), zoom: root.querySelector('[data-zoom]'), pinH: [...world.querySelectorAll('.lhead')], t: graphState.cam?.box === box ? graphState.cam.t : 0, overlayNode: overlay?.kind === 'ask' ? overlay.node : null, frames: shownFrames }; // frames: as drawn, which the frame rules judge (ctl/graph.js)
  graphState.cam = cam;
  // The canvas can change height with no redraw and no window resize (a card docks under the header just after the graph opens), and the floats over it can change height too: both are watched, so a view nothing has moved is placed for the room it really has.
  if (!box._sized && globalThis.ResizeObserver) { box._sized = new ResizeObserver(() => { syncSize(box) || refit(box); }); box._sized.observe(box); }
  for (const f of box.closest?.('.graph')?.querySelectorAll('.gfloat, .gmtrs') ?? []) if (!f._sized && box._sized) { f._sized = true; box._sized.observe(f); }
  reaim(cam); // the canvas changed size while this draw was built: a card flown to is centred for the size it has now
  apply(cam);
  // A question box the outcome pane covers (a new box, or the pane just opened beside it) glides left of the pane with its card,
  // so the box shows whole and the pane sits beside it, never over it. A box the eye already sees whole stays where it is.
  const Wv = cam.overlayNode && pos.has('__q') ? seenW(box) : null, was = box._seenW; box._seenW = Wv ?? undefined;
  if (Wv != null && (fresh || Wv < (was ?? W))) {
    const v = st.view, q = pos.get('__q'), p = pos.get(overlay.node), Ht = seenTop(box);
    if (Math.min(p.x, q.x) * v.k + v.x < 0 || (q.x + size.get('__q').w) * v.k + v.x > Wv || Math.min(p.y, q.y) * v.k + v.y < Ht) aimAt(c => flyView({ ...c, Wv: seenW(box), Ht: seenTop(box), st: { view: { ...v, k: Math.max(v.k, 1) } } }, overlay.node)); // at its real size when the room holds it
  }

  // The context the canvas listeners (input.js) act on: replaced on every draw, the listeners stay.
  const light = id => {
    if (!id) { box.classList.remove('focus'); return; }
    const keep = new Set([id]);
    for (const p of svg.children) { const on = p.dataset.a === id || p.dataset.b === id; p.classList.toggle('lit', on); if (on) { keep.add(p.dataset.a); keep.add(p.dataset.b); } }
    for (const [k, e2] of els) e2.classList.toggle('lit', keep.has(k));
    box.classList.add('focus');
  };
  // A moved card redraws its own lines, and every line that runs back around the cards (the moved card may now lie in its way).
  // A start line to a frame follows the frame.
  const rewire = id => { const now = cardsNow(); for (const w of svg.querySelectorAll('path[data-a]')) { const { a, b, f } = w.dataset; if (f) { if (a === id) w.setAttribute('d', frameD(shownFrames.find(x => x.id === f))); } else if (a === id || b === id || portAt(b, 'in')[0] < portAt(a, 'out')[0]) w.setAttribute('d', wireD(a, b, now)); } };
  // A frame moved or sized by a drag: its start line follows the rect as it is drawn now.
  const rewireFrame = f => { const w = startNode && [...svg.querySelectorAll('path[data-f]')].find(p => p.dataset.f === f.id); if (w) w.setAttribute('d', frameD(f)); };
  const ctx = { cam, pos, size, byId, els, svg, world, arr, frames: shownFrames, cb: { onPick, onOpen, onLink, onUnlink, onReorder, onArrange, onGroup, onNote, onFrame }, light, rewire, rewireFrame, portAt, sel: null, picked: () => world.querySelector('.gn.sel')?.dataset.id ?? null };
  box._g = ctx;
  // Every card was laid at its resting place: the card the pointer holds open (roomopen, kept above) opens its room again, so its lines,
  // the cards below it and the grid under the pointer stay where they were before this draw.
  box._room = null;
  const open = world.querySelector('.gn.roomopen');
  if (open) openRoom(box, ctx, open);
  if (onUnlink) lightWire(box); // the lines were drawn again: the one under a still pointer stays lit
  select(ctx, sel);
  markSel(box);
  box.classList.toggle('arranging', arr.on);
  box.classList.toggle('reorder', !!onReorder);

  if (linkErr) { const m = document.createElement('div'); m.className = 'gfloat glinkerr'; m.setAttribute('role', 'alert'); if (linkWhy) m.dataset.why = linkWhy; m.textContent = localTimes(linkErr); box.append(m); }
}
