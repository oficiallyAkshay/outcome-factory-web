// Marking a spot on a question's picture. A click or a tap on the picture (a press that does not drag the line) marks a box and opens
// the note; the box moves by drag or by the arrow keys; Escape or an empty note removes it. One note has one spot. The words
// that say where go in front of the note when it is sent (model/spot.js); the place is kept in percent, so it holds at any width.
import { S, invalidate } from '../core/store.js';
import { on, register } from '../core/dispatch.js';
import { openCompareZoom, syncZoom, closeZoom, onZoomOpen } from '../ui/zoom.js';
import { sendNote } from './notes.js';
import { writeErr } from '../core/api.js';
import { focusAfterPaint, focusAfterDraw } from '../core/mount.js';
import { setSpotSource, spotAt, middleSpot, moveSpot, resideSpot, noteWithSpot, withOpen, keepSent, emptySpots } from '../model/spot.js';

setSpotSource(id => S.spots[id] ?? null);
// The zoom view always has a spot to write about: with none marked, one is offered at the middle.
onZoomOpen(id => { if (!S.spots[id]?.open) { S.spots[id] = withOpen(S.spots[id], middleSpot(Number(S.split ?? 50))); S.noteOpen[id] = true; invalidate(); } });

const doc = () => globalThis.document;
const sel = id => `[data-id="${String(id).replace(/"/g, '')}"]`;
export const idOf = el => el?.closest?.('[data-id]')?.dataset.id ?? '';
const pictureOf = id => doc()?.querySelector(`${sel(id)} .cmp`) ?? null;
// The page's picture, and the zoom view of it when that is open: either shows the same state (ui/zoom.js syncZoom).
const zoomed = () => doc()?.querySelector('.zoom.zcmp');
const focusSpot = () => focusAfterPaint(() => zoomed()?.querySelector('[data-spot="open"]') ?? doc().getElementById('spot-open'));
const focusNote = id => focusAfterDraw(() => zoomed()?.querySelector('.qnote') ?? doc().querySelector(`${sel(id)} .qnote`)); // after the draw that shows the field: typing lands in it
const changed = id => { invalidate(); syncZoom(doc(), id); };

// The place of the line now, for a spot's picture side.
const splitNow = () => Number(S.split ?? 50);

// A click or tap that did not drag: mark a spot there, open the note, and put the cursor in it.
export function markAt(c, id, clientX, clientY) {
  if (!id) return;
  S.spots[id] = withOpen(S.spots[id], spotAt(clientX, clientY, c.getBoundingClientRect(), splitNow()));
  S.noteOpen[id] = true;
  changed(id); focusNote(id);
}
// Add note on a question with a picture offers a spot at the middle for the keyboard; the box takes the focus.
// act: the Add note button when it was pressed with a key (the focus stays on it, and the arrow keys move the spot from there); empty for a mouse click, which puts the cursor in the note.
export function offerSpot(id, act = '') {
  if (!pictureOf(id)) return false;
  if (!S.spots[id]?.open) S.spots[id] = withOpen(S.spots[id], { ...middleSpot(splitNow()), ...(act ? { kbd: true } : {}) });
  changed(id);
  if (act) focusAfterPaint(() => doc().querySelector(`[data-act="${act}"]`)); else focusNote(id);
  return true;
}
// The box dragged to a place (the page redraws on the release, so the pointer's own moves write the box's style).
export function dragSpot(c, id, clientX, clientY, commit = false) {
  const s = spotAt(clientX, clientY, c.getBoundingClientRect(), splitNow()), box = c.querySelector('[data-spot="open"]');
  if (box) { box.style.left = `${s.x - 6}%`; box.style.top = `${s.y - 8.5}%`; }
  if (commit) { S.spots[id] = withOpen(S.spots[id], s); changed(id); }
}
export function dropSpot(id) {
  if (!S.spots[id]?.open) return false;
  S.spots[id] = withOpen(S.spots[id], null); changed(id);
  return true;
}
// The line moved: the open spot may now be on the other picture.
export const lineMoved = id => { const st = S.spots[id]; if (st?.open) st.open = resideSpot(st.open, splitNow()); };
// Every compare of the question (the page's and the zoom view's) shows the one line.
export const lineShown = (id, v, except) => { for (const o of doc().querySelectorAll(`${sel(id)} .cmp`)) if (o !== except) { o.style.setProperty('--split', `${v}%`); if (o.getAttribute('role') === 'slider') o.setAttribute('aria-valuenow', String(Math.round(v))); } };

// The note's words with the place in front, for a send; with no words the spot is dropped, and the send goes on without it.
export function spotNote(id, text) {
  const st = S.spots[id];
  if (!st?.open) return text;
  if (!String(text ?? '').trim()) { S.spots[id] = withOpen(st, null); return text; }
  return noteWithSpot(text, st.open);
}
// The note was sent: its spot stays on the picture, numbered, and a new one may be marked.
export const spotSent = (id, text = '') => {
  const o = S.spots[id]?.open;
  if (o) { const im = pictureOf(id)?.querySelectorAll('img'); const el = o.side === 'before' ? im?.[0] : im?.[1]; if (el?.getAttribute('src')) o.pic = el.getAttribute('src'); }
  if (o) { S.spots[id] = keepSent(S.spots[id], text); syncZoom(doc(), id); } };
// The question's round closed with its answer: its spots go (a spot belongs to a picture of that round).
export const spotEnd = id => { delete S.spots[id]; syncZoom(doc(), id); };
export const spotsFor = id => (S.spots[id] ??= emptySpots());

// Escape removes the open spot (from the box or from the note); an empty note removes it too.
on('keydown', e => {
  const id = idOf(e.target), st = id && S.spots[id];
  if (!st?.open) return;
  if (e.key === 'Escape') {
    e.preventDefault(); e.stopPropagation();
    const back = e.target.closest?.('[data-act]')?.dataset.act;
    dropSpot(id); focusAfterPaint(() => doc().querySelector(`${sel(id)} [data-act^="gnote:"], ${sel(id)} [data-act^="pcard:note:"]`) ?? (back ? doc().querySelector(`[data-act="${back}"]`) : null));
    return;
  }
  const fromAdd = !!st.open.kbd && !!e.target.closest?.('[data-act^="gnote:"], [data-act^="pcard:note:"]');
  if (e.target.dataset?.spot !== 'open' && !fromAdd) return;
  const next = moveSpot(st.open, e.key, e.shiftKey, splitNow());
  if (!next) return;
  e.preventDefault(); e.stopPropagation();
  S.spots[id] = withOpen(st, st.open.kbd ? { ...next, kbd: true } : next); changed(id);
  if (fromAdd) { const act = e.target.closest('[data-act]').dataset.act; focusAfterPaint(() => doc().querySelector(`[data-act="${act}"]`)); } else focusSpot();
}, { capture: true });
on('input', e => {
  const t = e.target, id = idOf(t), st = id && S.spots[id];
  if (!st?.open || t.name !== 'text') return;
  if (String(t.value ?? '').trim()) { st.typed = true; return; }
  if (st.typed) { dropSpot(id); }
});

// The Zoom button (a phone) and the Close button of the zoom view.
const clearField = id => { for (const t of doc().querySelectorAll(`${sel(id)} .qnote`)) t.value = ''; S.draft[id] = ''; };
// Remove: the spot and the words go. Send: the note, with its place in front, goes to the ticket as one note; its spot stays, numbered.
async function sendSpotNote(id) {
  const raw = String(S.draft[id] ?? '').trim(), text = spotNote(id, raw);
  if (!raw) { closeZoom(doc()); changed(id); return; } // no words: no note, and the spot is dropped
  try { await sendNote(id, text); spotSent(id, raw); clearField(id); S.noteOpen[id] = false; } // after Send the rail shows the chip and the sent line only; the next spot is marked by a click
  catch (err) { S.sent = { id, err: true, msg: writeErr(err) }; }
  closeZoom(doc()); invalidate();
}
register('spot', ({ args: [kind, id], e }) => {
  const args0 = id;
  e.preventDefault();
  if (kind === 'cancel') { dropSpot(id); clearField(id); S.noteOpen[id] = false; closeZoom(doc()); invalidate(); return; }
  if (kind === 'jump') { const z = doc().querySelector('.zoom .zpic'); z?.scrollTo?.({ left: args0 === 'before' ? 0 : z.scrollWidth, behavior: 'smooth' }); return; }
  if (kind === 'remove') { dropSpot(id); clearField(id); closeZoom(doc()); invalidate(); return; }
  if (kind === 'send') return sendSpotNote(id);
  if (kind === 'zoom') { const c = pictureOf(id); if (c) openCompareZoom(doc(), c); return; }
  if (kind === 'close') { closeZoom(doc()); invalidate(); return; }
  return false;
});
