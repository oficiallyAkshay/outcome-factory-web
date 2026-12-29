// The compare line of a question picture, moved by a pointer, a finger or the arrow keys.
// The press listens first (capture) and keeps the press to itself, since the graph's own handlers would pan the canvas or swallow it.
// A pointer event serves the mouse, a pen and a finger alike; the compare's CSS sets touch-action:none so a finger drags the line and does not scroll.
import { S, invalidate } from '../core/store.js';
import { on } from '../core/dispatch.js';
import { lineAt, moveLine } from '../model/page-card.js';
import { isDrag } from '../model/spot.js';
import { idOf, markAt, dragSpot, lineMoved, lineShown } from './spot.js';

const LINE_GRAB_PX = 12; // a press this close to the line takes the line, never marks a spot

const setLine = (c, v) => {
  S.split = v;
  if (c.closest) { lineMoved(idOf(c)); lineShown(idOf(c), v, c); }
  c.style.setProperty('--split', `${v}%`);
  if (c.getAttribute('role') === 'slider') c.setAttribute('aria-valuenow', String(Math.round(v)));
};

// A press on the picture that does not drag the line marks a spot (ctl/spot.js); a press on the line itself, or one that moves across
// more than a few pixels, drags the line. A press on the open spot's box drags the box.
on('pointerdown', e => {
  const c = e.target.closest?.('.qbody .cmp'); if (!c) return;
  e.preventDefault(); e.stopPropagation();
  const id = idOf(c), box = e.target.closest?.('[data-spot="open"]');
  const w = e.target.ownerDocument?.defaultView ?? globalThis;
  const rect = c.getBoundingClientRect(), lineX = rect.left + (rect.width * Number(S.split ?? 50)) / 100;
  const onLine = !!e.target.closest?.('.hdl') || Math.abs(e.clientX - lineX) <= LINE_GRAB_PX;
  if (box) box.focus?.({ preventScroll: true }); else if (onLine) c.focus?.({ preventScroll: true }); // a press that marks a spot leaves the focus to the note
  let drag = onLine && !box, last = { x: e.clientX, y: e.clientY };
  const mv = ev => {
    last = { x: ev.clientX, y: ev.clientY };
    if (box) return dragSpot(c, id, ev.clientX, ev.clientY);
    if (!drag && isDrag(ev.clientX - e.clientX)) drag = true;
    if (drag) { setLine(c, lineAt(ev.clientX, c.getBoundingClientRect())); lineMoved(id); }
  };
  const up = ev => {
    for (const t of ['pointermove', 'pointerup', 'pointercancel']) w.removeEventListener(t, t === 'pointermove' ? mv : up);
    if (ev?.type === 'pointercancel') return;
    const x = Number.isFinite(ev?.clientX) ? ev.clientX : last.x, y = Number.isFinite(ev?.clientY) ? ev.clientY : last.y;
    if (box) return dragSpot(c, id, x, y, true);
    if (drag) return invalidate(); // the line moved: the spot may have changed picture
    markAt(c, id, x, y);
  };
  w.addEventListener('pointermove', mv); w.addEventListener('pointerup', up); w.addEventListener('pointercancel', up);
}, { capture: true });

on('keydown', e => {
  const c = e.target.closest?.('.cmp[role="slider"]'); if (!c || e.target !== c) return;
  const v = moveLine(Number(S.split ?? 50), e.key, e.shiftKey);
  if (v === null) return;
  e.preventDefault();
  setLine(c, v);
});
