// The compare line of a question picture, moved by a pointer, a finger or the arrow keys.
// The press listens first (capture) and keeps the press to itself, since the graph's own handlers would pan the canvas or swallow it.
// A pointer event serves the mouse, a pen and a finger alike; the compare's CSS sets touch-action:none so a finger drags the line and does not scroll.
import { S } from '../core/store.js';
import { on } from '../core/dispatch.js';
import { lineAt, moveLine } from '../model/page-card.js';

const setLine = (c, v) => {
  S.split = v;
  c.style.setProperty('--split', `${v}%`);
  if (c.getAttribute('role') === 'slider') c.setAttribute('aria-valuenow', String(Math.round(v)));
};

on('pointerdown', e => {
  const c = e.target.closest?.('.qbody .cmp'); if (!c) return;
  e.preventDefault(); e.stopPropagation();
  c.focus?.({ preventScroll: true });
  const w = e.target.ownerDocument?.defaultView ?? globalThis;
  const mv = ev => setLine(c, lineAt(ev.clientX, c.getBoundingClientRect()));
  mv(e);
  const up = () => { for (const t of ['pointermove', 'pointerup', 'pointercancel']) w.removeEventListener(t, t === 'pointermove' ? mv : up); };
  w.addEventListener('pointermove', mv); w.addEventListener('pointerup', up); w.addEventListener('pointercancel', up);
}, { capture: true });

on('keydown', e => {
  const c = e.target.closest?.('.cmp[role="slider"]'); if (!c || e.target !== c) return;
  const v = moveLine(Number(S.split ?? 50), e.key, e.shiftKey);
  if (v === null) return;
  e.preventDefault();
  setLine(c, v);
});
