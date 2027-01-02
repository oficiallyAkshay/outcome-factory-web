// A work stream graph's layout, kept in the engine (GET and PUT /api/streams/:id/layout): read once per work stream on this page,
// written one card or note at a time as each edit is made, and read again when the engine refuses one, when its live stream says
// the layout changed elsewhere, or when that stream comes back after a drop. An engine without the route leaves
// the layout in this browser, as before. A layout this browser kept for a work stream the engine has none for moves there once.
import { get, post, fail } from '../core/api.js';
import { S, invalidate, pressed } from '../core/store.js';
import { readLayout, writeLayout, layoutScopes, remove, KEYS, local, oldTextSizes, dropTextSizes } from '../core/persist.js';
import { savedLayout } from '../core/model.js';
import { streamOf, outcomeOf, isStreamNote, nextStreamNoteId, joinStreamNotes, streamNoteRaw, streamNoteLen, STREAM_NOTE_MAX, STREAM_NOTE_W, STREAM_NOTE_H, isEmpty, unframed, noteText, storedFrame, textSize, nodeScope, KEPT_W, toKept, fromKept } from '../model/stream-layout.js';
import { CARD } from '../graph/layout.js';
import { union } from '../model/frames.js';
import { viewModel } from '../core/vm.js';
import { graphState } from '../graph/camera.js';
import { LINK_ERR_MS, LAYOUT_RETRY_MS, LAYOUT_WAIT_MS } from '../core/timing.js';

const enc = encodeURIComponent;
const CARD_H = 80; // a card's height when the edit did not measure it (the engine needs a size)
const reading = new Map(), writes = new Map(), held = new Map(); // held: the last layout the engine answered, per work stream
const CARDS = 'cards', NOTE_H = 32; // a note's height when the edit did not measure it

// A layout from the engine takes the page's place. An outcome whose frame is gone while its card is off the graph loses its stored
// spot, so it comes back in its automatic spot.
function setLayout(ws, next) {
  held.set(ws, next);
  const was = S.layouts[ws], shown = new Set((viewModel().graph?.nodes ?? []).map(n => outcomeOf(n.id)).filter(Boolean));
  S.layouts[ws] = Object.fromEntries(['cards', 'frames', 'notes'].map(k => [k, fromKept(next[k], CARD.outcome)])); // the page's own units
  // The first read: a graph drawn before it (the plain #/graph address settles on its stream only once the outcomes are read) fixed
  // its first view on the automatic spots. Drop it, so the next draw opens on the running card where the cards really are.
  if (was === undefined) for (const [scope, st] of graphState.scopes) if (streamOf(scope) === ws) st.view = null;
  invalidate();
  untracked = true;
  try { for (const o of unframed(was, next)) if (!shown.has(o) && next.cards?.[o]) send(ws, o, null); } finally { untracked = false; }
}

// Read the work stream's layout once (again only after a failed write). An engine with no layout route, or no such work stream: null;
// another failure is read again a moment later, until the engine answers (it may be starting again).
export function ensureLayout(ws, again = false) {
  if (!ws || (!again && S.layouts[ws] !== undefined) || reading.has(ws)) return reading.get(ws);
  const p = get(`streams/${enc(ws)}/layout`)
    .then(l => (isEmpty(l) && S.layouts[ws] === undefined ? moveOld(ws, l) : l))
    .then(l => moveSizes(ws, l))
    .then(l => (S.layouts[ws] && busy(ws) ? layoutChanged(ws) : setLayout(ws, l)), e => {
      if (e?.status === 404 || e?.status === 405) { S.layouts[ws] = null; invalidate(); return; }
      setTimeout(() => ensureLayout(ws, again), LAYOUT_RETRY_MS);
    })
    .finally(() => reading.delete(ws));
  reading.set(ws, p);
  return p;
}

// The engine's live stream says a work stream's layout changed (ws), or the stream is back after a drop and may have missed one
// (null: each layout this page holds). It is read again once the person's drag and this page's unsent writes are done, so nothing
// they hold moves and no answer older than their edit is drawn over it. An engine that sends no such event: nothing changes.
const stale = new Set();
let waiting = null;
const busy = ws => pressed() || (writes.get(ws) ?? 0) > 0;
export function layoutChanged(ws) {
  for (const w of ws ? [ws] : Object.keys(S.layouts)) if (S.layouts[w]) stale.add(w);
  readStale();
}
function readStale() {
  clearTimeout(waiting); waiting = null;
  for (const w of stale) if (!busy(w) && !reading.has(w)) { stale.delete(w); ensureLayout(w, true); }
  if (stale.size) { waiting = setTimeout(readStale, LAYOUT_WAIT_MS); waiting.unref?.(); }
}

// This browser's layout for the work stream (each filter of its graph kept one; the shown filter wins) goes to the engine, card by
// card, then leaves this browser. Only when the engine holds no layout for it, so it is moved once.
async function moveOld(ws, empty) {
  const scopes = layoutScopes().filter(sc => streamOf(sc) === ws).sort((a, b) => (b === `all:${ws}:${S.gfilter}`) - (a === `all:${ws}:${S.gfilter}`));
  const old = Object.assign({}, ...scopes.reverse().map(sc => readLayout(local(), sc)));
  let l = empty;
  for (const [id, xy] of Object.entries(old)) {
    const o = outcomeOf(id);
    if (o && Array.isArray(xy)) l = await post(`streams/${enc(ws)}/layout/${CARDS}/${enc(o)}`, { x: xy[0], y: xy[1], w: KEPT_W, h: CARD_H }, 'PUT');
  }
  for (const sc of scopes) remove(KEYS.layout(sc));
  return l;
}

// The text sizes an older page kept in this browser for the work stream go to the engine, each on the frame or note it belongs to,
// only where the engine keeps none (it answers M), then leave this browser, so they move once. A failed write leaves them for the next read.
async function moveSizes(ws, l) {
  const old = oldTextSizes(ws);
  for (const kind of ['frames', 'notes']) for (const [id, sz] of Object.entries(old[kind])) {
    const item = l[kind]?.[id];
    if (item && textSize(item.size) === 'M' && textSize(sz) !== 'M') l = await post(`streams/${enc(ws)}/layout/${kind}/${enc(id)}`, { ...item, size: textSize(sz) }, 'PUT');
  }
  dropTextSizes(ws);
  return l;
}

// One item of the layout (a card, a frame or a note) written (an object) or taken out (null). The page shows it at once; the writes
// of a work stream go out one after another, in the order made, since the engine checks each against the layout the ones before it
// left (a frame never smaller than its cards). The engine's answer, once no other write of this work stream is on its way, takes the
// page's place. A refusal loads the layout the engine sends with it; any other failure (the engine stopped, its database failed) puts
// back the last layout the engine answered and reads it again. Either way the graph says why and draws what the engine keeps.
const chains = new Map(), fails = new Map(); // fails: failed writes per work stream; a write queued before one failed is dropped, so no edit lands in part
const say = msg => { S.linkErr = msg; S.linkWhy = 'layout_failed'; setTimeout(() => { if (S.linkErr === msg) { S.linkErr = null; invalidate(); } }, LINK_ERR_MS); };
const redraw = () => { const b = graphState.cam?.box; if (b) b._sig = null; invalidate(); }; // the canvas may still show the drag
let untracked = false; // an undo, or a spot cleared for a card off the graph: no change of this page's to take back
function put(ws, kind, id, item) {
  const l = S.layouts[ws], top = S.garr.undo.at(-1);
  if (!untracked && top?.snap && streamOf(top.scope) === ws) (top.touched ??= new Set()).add(`${kind}/${id}`); // what Cmd+Z takes back
  l[kind] = { ...l[kind] };
  if (item) l[kind][id] = item; else delete l[kind][id];
  writes.set(ws, (writes.get(ws) ?? 0) + 1);
  const left = () => { const n = writes.get(ws) - 1; writes.set(ws, n); return n; };
  const n = fails.get(ws) ?? 0;
  const p = (chains.get(ws) ?? Promise.resolve()).then(() => (fails.get(ws) ?? 0) === n ? post(`streams/${enc(ws)}/layout/${kind}/${enc(id)}`, toKept(item, CARD.outcome), item ? 'PUT' : 'DELETE') : null)
    .then(next => { if (!next) { left(); return; } if (!left()) setLayout(ws, next); else held.set(ws, next); }, err => {
      left(); fails.set(ws, (fails.get(ws) ?? 0) + 1);
      say(`${fail('save the layout', err.status ? err : { message: 'Outcome Factory is not answering' })} The graph shows what it keeps.`);
      if (err?.details?.layout) { setLayout(ws, err.details.layout); return redraw(); }
      if (held.has(ws)) setLayout(ws, held.get(ws));
      redraw(); return ensureLayout(ws, true);
    });
  chains.set(ws, p.catch(() => {}));
  return p;
}
// One card's spot written (an [x, y], with the size just measured, else the stored one) or taken out (null).
function send(ws, oid, xy, size = null) {
  const z = size ?? S.layouts[ws].cards[oid] ?? { w: CARD.outcome, h: CARD_H };
  return put(ws, 'cards', oid, xy ? { x: xy[0], y: xy[1], w: z.w || CARD.outcome, h: z.h || CARD_H } : null);
}
// A frame written ({ id, title, x, y, w, h, members: [cardId] }) or taken out (null, by its id): its cards keep their spots.
export const sendFrame = (ws, id, f) => put(ws, 'frames', id, f ? storedFrame(f) : null);

// The note under an outcome card of a work stream's graph (card id `o:<id>`): its text kept (noteText: at most 80 characters), with
// the size it takes under the card, or taken out when the text is empty. Returns whether the graph level keeps notes.
export function writeNote(scope, id, raw, size = null) {
  const ws = streamOf(scope), oid = outcomeOf(id), text = noteText(raw);
  if (!ws || !oid || !S.layouts[ws]) return false;
  const n = S.layouts[ws].notes[oid], was = n?.text ?? '';
  // A kept note keeps its text size; a removed note's size goes with it, so a new one starts at M.
  if (text !== was) { rememberLayout(scope); put(ws, 'notes', oid, text ? { text, w: size?.w || CARD.outcome, h: size?.h || NOTE_H, ...(was && n.size ? { size: n.size } : {}) } : null); }
  return true;
}

// The note about the whole work stream: one text, kept in the first of its stored notes (`stream:<n>`, the lowest n; the next n when none is
// stored). No change of the graph, so never on the undo list. Several stored notes show as one (joinStreamNotes); a save writes the joined
// text to the first, then removes the others, in that order, so a save that stops half way loses no words. Cleared text is saved as empty
// text, never deleted, so the size stays. Says whether the engine kept it; a refusal leaves the typed text with the caller, and `why` is
// what the graph said. Text over STREAM_NOTE_MAX characters is refused with a reason, never cut.
export const streamNoteIds = ws => Object.keys(S.layouts[ws]?.notes ?? {}).filter(isStreamNote).sort((a, b) => +a.slice(7) - +b.slice(7));
export const streamNoteOf = ws => joinStreamNotes(streamNoteIds(ws).map(id => S.layouts[ws].notes[id]?.text));
export async function writeStreamNote(ws, raw) {
  if (!ws || !S.layouts[ws]) return { ok: false, why: '' };
  const text = streamNoteRaw(raw), len = streamNoteLen(text);
  if (len > STREAM_NOTE_MAX) return { ok: false, why: `The note is ${len - STREAM_NOTE_MAX} characters over the ${STREAM_NOTE_MAX} it can hold. Nothing was cut.` };
  const ids = streamNoteIds(ws), first = ids[0] ?? nextStreamNoteId(S.layouts[ws].notes), body = text.trim() ? text : '';
  if (!ids.length && !body) return { ok: true };
  const n = fails.get(ws) ?? 0, bad = () => ((fails.get(ws) ?? 0) === n ? { ok: true } : { ok: false, why: S.linkErr ?? '' });
  const quiet = (id, item) => { untracked = true; try { return put(ws, 'notes', id, item); } finally { untracked = false; } }; // untracked only while the write is queued
  if (body !== (S.layouts[ws].notes[first]?.text ?? '')) { await quiet(first, { text: body, w: STREAM_NOTE_W, h: STREAM_NOTE_H }); if (!bad().ok) return bad(); }
  for (const id of ids.slice(1)) { await quiet(id, null); if (!bad().ok) return bad(); }
  return { ok: true };
}

// Cmd+Z on a graph level: the layout before each change (a card move, a frame made, moved, sized, named or removed, a note kept)
// goes on one undo list, newest last, so each Cmd+Z takes one more change back. On a work stream's graph the whole layout is kept
// (`snap`: cards, frames and notes) with the items this page then wrote (`touched`, filled by put), else the stored spots (`prev`).
export function rememberLayout(scope) {
  const { ws, saved } = savedLayout(scope), l = ws && S.layouts[ws], at = Date.now();
  S.garr.undo.push(l ? { snap: { cards: { ...l.cards }, frames: { ...l.frames }, notes: { ...l.notes } }, nodes: readLayout(local(), nodeScope(scope)), at, scope } : { prev: saved, at, scope });
}
// The work stream's layout becomes `snap` again: each item that differs is written back to the engine, one at a time. A frame that
// goes or loses a card is written first, so no card is in two frames; then the cards; then the frames that come back or gain
// cards, so a frame is never smaller than its cards; then the notes. An undone frame removal brings the frame back with its cards.
// Only the items the change wrote (`touched`), and the cards of a frame it wrote, go back: what another app or browser wrote since stays.
export function restoreLayout(ws, snap, touched = new Set()) {
  const now = S.layouts[ws];
  if (!now) return false;
  const mine = new Set(touched);
  for (const t of touched) if (t.startsWith('frames/')) for (const m of [...(snap.frames[t.slice(7)]?.members ?? []), ...(now.frames[t.slice(7)]?.members ?? [])]) mine.add(`cards/${m}`);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const diff = kind => [...new Set([...Object.keys(now[kind]), ...Object.keys(snap[kind])])].filter(id => mine.has(`${kind}/${id}`) && !same(now[kind][id], snap[kind][id]));
  const loses = id => !snap.frames[id] || (now.frames[id]?.members ?? []).some(m => !snap.frames[id].members.includes(m));
  const frames = diff('frames'), first = frames.filter(loses), last = frames.filter(id => !loses(id)), cards = diff('cards'), notes = diff('notes');
  untracked = true;
  try {
    for (const id of first) put(ws, 'frames', id, snap.frames[id] ?? null);
    // A frame that goes back to another spot with its cards first covers both spots, so it holds its cards while they move one at a time.
    for (const id of last) if (now.frames[id] && cards.length && ['x', 'y'].some(k => now.frames[id][k] !== snap.frames[id][k])) put(ws, 'frames', id, { ...now.frames[id], ...union(now.frames[id], snap.frames[id]) });
    for (const id of cards) put(ws, 'cards', id, snap.cards[id] ?? null);
    for (const id of last) put(ws, 'frames', id, snap.frames[id]);
    for (const id of notes) put(ws, 'notes', id, snap.notes[id] ?? null);
  } finally { untracked = false; }
  return true;
}
// A kept note's text size (S, M, L or XL), saved in the engine with the note like any layout edit (Cmd+Z takes it back); its text is left as it is.
// Says whether the size changed.
export function writeNoteSize(scope, id, sz) {
  const ws = streamOf(scope), oid = outcomeOf(id), n = ws && oid && S.layouts[ws]?.notes[oid];
  if (!n?.text || textSize(n.size) === textSize(sz)) return false;
  rememberLayout(scope);
  put(ws, 'notes', oid, { ...n, size: textSize(sz) });
  return true;
}

// The graph level's stored spots become `next` ({ cardId: [x, y] }): each card that changed is written, in the engine for a work
// stream it keeps, else in this browser. moved: { cardId: size } the measured size of each card just moved.
export function writeSaved(scope, next, moved = null) {
  const { ws, saved } = savedLayout(scope);
  if (!ws) return writeLayout(local(), scope, next);
  writeLayout(local(), nodeScope(scope), Object.fromEntries(Object.entries(next).filter(([id]) => !outcomeOf(id))));
  const same = (a, b) => a?.[0] === b?.[0] && a?.[1] === b?.[1];
  // A card whose kept size is not the size it is drawn at (kept by an older page) is written again: the engine checks a frame
  // against its cards' kept sizes.
  const kept = id => S.layouts[ws]?.cards?.[outcomeOf(id)], stale = id => moved?.[id] && kept(id) && ['w', 'h'].some(k => Math.round(kept(id)[k]) !== Math.round(moved[id][k]));
  const sent = [];
  for (const [id, xy] of Object.entries(next)) if ((!same(saved[id], xy) || stale(id)) && outcomeOf(id)) sent.push(send(ws, outcomeOf(id), xy, moved?.[id] ?? null));
  for (const id of Object.keys(saved)) if (!(id in next) && outcomeOf(id)) sent.push(send(ws, outcomeOf(id), null));
  return Promise.all(sent);
}
