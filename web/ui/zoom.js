// A picture of a question opens full size over the page. The Mac app opens no new window, so a link to a picture did
// nothing there. An opened picture zooms: a click on it toggles fit and full size, scroll or pinch zooms around the pointer,
// a drag moves it, the arrows step through every picture of the same question (all its choices, in page order) or of the same
// answer (a report's linked pictures, a round of the question history), and stop at the first and last,
// and Esc or a click beside it closes.
// A compare (.cmp) keeps its drag; double-click opens its picture.
import { spotBoxesHtml, spotChipHtml, spotActionsHtml } from './spot.js';
import { spotsOf } from '../model/spot.js';
const PICS = '.qpics img, .qpic img, img.oimg, .att img';
const MAX = 10;

// The view of an opened picture is { s, x, y }: a scale and a shift, drawn as translate(x, y) scale(s) from its top left.
// rect: where the picture is drawn now (its client box). Zooming keeps the point under (px, py) where it is.
export function zoomAt(v, s, px, py, rect) {
  const k = Math.min(MAX, Math.max(1, s));
  if (k === 1) return { s: 1, x: 0, y: 0 };
  const f = 1 - k / v.s;
  return { s: k, x: v.x + (px - rect.left) * f, y: v.y + (py - rect.top) * f };
}
// A click: from fit to the picture's own pixels (at least twice the fit, so the step is always seen), and back to fit.
export function toggleAt(v, natural, px, py, rect) {
  if (v.s > 1) return { s: 1, x: 0, y: 0 };
  const full = rect.width && natural > 0 ? natural / rect.width : 0;
  return zoomAt(v, Math.max(full, 2), px, py, rect);
}

// tag 'img' for a picture, 'iframe' for any other stored file, 'video' for a video.
// set: the pictures the arrows step through, [{ src, alt }], and at: this one's place in it.
export function openZoom(doc, src, alt = '', tag = 'img', set = null, at = 0) {
  doc.querySelector('.zoom')?.remove();
  const box = doc.createElement('div');
  box.className = 'zoom';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', alt || 'Picture');
  const el = doc.createElement(tag);
  el.src = src;
  if (tag === 'img') el.alt = alt; else el.setAttribute('title', alt || 'File');
  if (tag === 'video') el.setAttribute('controls', '');
  box.append(el);
  if (tag === 'img') {
    box.zoom = { set: set?.length ? set : [{ src, alt }], at, v: { s: 1, x: 0, y: 0 } };
    const n = box.zoom.set.length, words = [alt, n > 1 ? `${at + 1} of ${n}` : ''].filter(Boolean).join(' · ');
    if (words) { const cap = doc.createElement('span'); cap.className = 'zcap'; cap.textContent = words; box.append(cap); }
  }
  doc.body.append(box);
  return box;
}

// The zoom view of a compare: the same picture, line and spot, large, with the note under it. The line, the box and the note are
// the page's own state (ctl/spot.js writes it), so the two views never differ; syncZoom redraws the box and the chip after a change.
const ZOOM_WORDS = 'Zoom view. The line and the spot work here too.';
const ZOOM_SHORT = 'Zoom view';
let beforeOpen = null; // the page's own state offers a spot when the zoom view opens with none (ctl/spot.js)
export const onZoomOpen = fn => { beforeOpen = fn; };
export function openCompareZoom(doc, c) {
  const id = c?.closest?.('[data-id]')?.dataset.id;
  if (!id) return null;
  beforeOpen?.(id);
  doc.querySelector('.zoom')?.remove();
  const box = doc.createElement('div');
  box.className = 'zoom zcmp qbody'; box.dataset.id = id;
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', ZOOM_WORDS);
  const big = c.cloneNode(true);
  big.classList.add('zbig'); big.removeAttribute('id'); big.querySelectorAll('.spot').forEach(s => s.remove());
  const draft = doc.querySelector(`[data-id="${id}"] .qnote`)?.value ?? '';
  box.innerHTML = `<div class="zhead"><span class="zwide">${ZOOM_WORDS}</span><span class="zshort">${ZOOM_SHORT}</span><button type="button" class="qsec" data-act="spot:close">Close</button></div>`
    + `<div class="zwrap"><div class="zpic"></div><div class="zjump"><button type="button" class="qsec" data-act="spot:jump:before">← Before</button><button type="button" class="qsec" data-act="spot:jump:after">After →</button></div></div>`
    + `<div class="zstrip" aria-hidden="true"><i class="zview"></i><i class="zln"></i><i class="zsp"></i></div><p class="spothint zphone">Drag sideways for the rest.</p>`
    + `<form class="zrail spotcard" data-act="pgform" data-id="${id}" autocomplete="off"><span class="zchip"></span>`
    + `<textarea class="field qnote" name="text" rows="1" aria-label="Note" placeholder="Write a note about this spot"></textarea>${spotActionsHtml(id)}</form>`;
  box.querySelector('.zpic').append(big);
  box.querySelector('textarea').value = draft;
  doc.body.append(box);
  syncZoom(doc, id);
  const pic = box.querySelector('.zpic'), line = big.querySelector('.hdl');
  pic.addEventListener('scroll', () => syncZoom(doc, id));
  if (pic.scrollWidth > pic.clientWidth && line) { // a narrow window: the line and the spot come into view together when they fit, else the line whole
    const sp = box.querySelector('[data-spot="open"]'), w = pic.clientWidth;
    const lo = Math.min(line.offsetLeft, sp ? sp.offsetLeft - 12 : Infinity), hi = Math.max(line.offsetLeft + 12, sp ? sp.offsetLeft + sp.offsetWidth : 0);
    pic.scrollLeft = Math.max(0, hi - lo < w - 24 ? lo - (w - (hi - lo)) / 2 : line.offsetLeft - w / 2);
  }
  return box;
}
export function syncZoom(doc, id) {
  const box = doc?.querySelector?.(`.zoom.zcmp[data-id="${id}"]`);
  if (!box) return;
  const c = box.querySelector('.cmp');
  c.querySelectorAll('.spot').forEach(s => s.remove());
  c.insertAdjacentHTML('beforeend', spotBoxesHtml(id).replace('id="spot-open"', 'id="zspot-open"'));
  box.querySelector('.zchip').innerHTML = spotChipHtml(id);
  // A narrow window: the picture scrolls sideways. The strip shows the window, the line (white) and the spot (ember); the jump buttons and the hint show only then.
  const pic = box.querySelector('.zpic'), strip = box.querySelector('.zstrip'), wide = pic.scrollWidth, scrolls = wide > pic.clientWidth + 1;
  box.classList.toggle('zscroll', scrolls);
  if (scrolls) {
    const sp = spotsOf(id)?.open, ln = parseFloat(c.style.getPropertyValue('--split')) || 50;
    strip.style.setProperty('--vl', `${(pic.scrollLeft / wide) * 100}%`); strip.style.setProperty('--vw', `${(pic.clientWidth / wide) * 100}%`);
    strip.style.setProperty('--ln', `${ln}%`); strip.style.setProperty('--sp', sp ? `${sp.x}%` : '-20%');
  }
  const line = doc.querySelector(`[data-id="${id}"] .cmp:not(.zbig)`);
  if (line) c.style.setProperty('--split', line.style.getPropertyValue('--split'));
}
// Close the zoom view of a compare: the words typed in it go back to the page's own note field.
export function closeZoom(doc) {
  const box = doc.querySelector('.zoom.zcmp');
  if (!box) return false;
  const t = box.querySelector('textarea'), page = doc.querySelector(`[data-id="${box.dataset.id}"] .qnote`);
  if (t && page && page !== t) page.value = t.value;
  box.remove();
  return true;
}

const draw = (box, v) => {
  box.zoom.v = v;
  box.querySelector('img').style.transform = v.s === 1 ? '' : `translate(${v.x}px, ${v.y}px) scale(${v.s})`;
  box.classList.toggle('big', v.s > 1);
};
// The pictures an opened one steps through: every picture of its answer (a report, a round of the history) or of its question (the
// page's pane, the graph's question box), in page order, with the pictures a stored-file link names. A picture outside them steps
// through its own row.
const SCOPE = '.md, .rnd, .pane, [data-act="ganswer"]';
const BLOB = 'a[href*="/api/blobs/"]';
const PIC_NAME = /\.(png|jpe?g|gif|webp|avif|svg|bmp|heic)$/i;
// A stored-file link as a picture: the picture inside it, or a link whose name is a picture file. Else null.
const linkPic = a => {
  const img = a.querySelector('img');
  if (img) return { src: img.getAttribute('src') || a.getAttribute('href'), alt: img.getAttribute('alt') ?? '' };
  const name = a.textContent.trim();
  return PIC_NAME.test(name) || PIC_NAME.test(a.getAttribute('href').split('?')[0]) ? { src: a.getAttribute('href'), alt: name } : null;
};
const itemOf = n => (n.tagName === 'A' ? linkPic(n) : { src: n.getAttribute('src'), alt: n.getAttribute('alt') ?? '' });
export const setOf = el => {
  const row = el.closest?.(SCOPE) ?? el.closest?.('.ogrid, .qpics, .att');
  const items = row ? [...row.querySelectorAll(`${PICS}, ${BLOB}`)]
    .filter(n => !(n.tagName === 'A' && n.querySelector('img')?.matches(PICS))) // the picture inside a link counts once, as itself
    .map(n => ({ n, p: itemOf(n) })).filter(i => i.p) : [];
  const at = items.findIndex(i => i.n === el || i.n.contains?.(el));
  return at < 0 ? { set: [itemOf(el)].filter(Boolean), at: 0 } : { set: items.map(i => i.p), at };
};

// inApp: the Mac app opens no second window, so there a stored file opens over the page too.
export function attachZoom(doc, { inApp = !!globalThis.webkit?.messageHandlers?.of } = {}) {
  let drag = null, moved = false;
  const open = (e, selector) => {
    const img = e.target.closest?.(selector);
    if (!img) return;
    e.preventDefault(); e.stopPropagation(); // a picture inside a choice opens; it does not pick the choice
    const { set, at } = setOf(img);
    openZoom(doc, set[at].src, set[at].alt, 'img', set, at);
  };
  const step = (box, d) => {
    const { set, at } = box.zoom, i = at + d;
    if (i >= 0 && i < set.length) openZoom(doc, set[i].src, set[i].alt, 'img', set, i);
  };
  doc.addEventListener('click', e => {
    const box = e.target.closest?.('.zoom');
    if (box?.classList.contains('zcmp')) { // the compare's zoom view: its controls work, Close or a click beside it shuts it
      if (e.target.closest('[data-act="spot:close"]') || e.target === box) { e.preventDefault(); e.stopPropagation(); closeZoom(doc); }
      return;
    }
    if (box) {
      e.preventDefault(); e.stopPropagation();
      const img = box.zoom && e.target.closest('.zoom img');
      if (!img) { box.remove(); return; }
      if (!moved) draw(box, toggleAt(box.zoom.v, img.naturalWidth, e.clientX, e.clientY, img.getBoundingClientRect()));
      moved = false;
      return;
    }
    open(e, PICS);
    const a = inApp && !e.defaultPrevented && e.target.closest?.('a[href*="/api/blobs/"]');
    if (!a) return;
    e.preventDefault(); e.stopPropagation();
    const name = a.textContent.trim();
    if (linkPic(a)) { const { set, at } = setOf(a); openZoom(doc, set[at].src, set[at].alt, 'img', set, at); return; } // a picture steps through its answer's or question's others
    openZoom(doc, a.getAttribute('href'), name, /\.(mp4|m4v|mov|webm)$/i.test(name) ? 'video' : 'iframe');
  }, true);
  doc.addEventListener('dblclick', e => {
    const c = e.target.closest?.('.qbody .cmp');
    if (c && !c.closest('.zoom') && c.closest('[data-id]')) { e.preventDefault(); e.stopPropagation(); openCompareZoom(doc, c); return; }
    open(e, '.cmp img');
  }, true);
  doc.addEventListener('keydown', e => {
    const box = doc.querySelector('.zoom');
    if (!box) return;
    if (e.key === 'Escape' && box.classList.contains('zcmp') && spotsOf(box.dataset.id)?.open && e.target.closest?.('[data-spot], textarea')) return; // the spot goes first (ctl/spot.js)
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (box.classList.contains('zcmp')) closeZoom(doc); else box.remove(); } else if (box.zoom && /^Arrow(Left|Right)$/.test(e.key)) {
      e.preventDefault(); e.stopPropagation(); step(box, e.key === 'ArrowRight' ? 1 : -1);
    }
  }, true);
  // Scroll zooms; a pinch on a trackpad comes as a scroll with ctrlKey (Chrome) or as gesture events (Safari, the Mac app).
  const zoomBy = (e, f) => {
    const box = e.target.closest?.('.zoom'), img = box?.zoom && box.querySelector('img');
    if (!img) return;
    e.preventDefault();
    draw(box, zoomAt(box.zoom.v, box.zoom.v.s * f, e.clientX, e.clientY, img.getBoundingClientRect()));
  };
  doc.addEventListener('wheel', e => zoomBy(e, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002))), { capture: true, passive: false });
  let pinch = 1;
  doc.addEventListener('gesturestart', e => { pinch = 1; if (e.target.closest?.('.zoom')) e.preventDefault(); }, true);
  doc.addEventListener('gesturechange', e => { zoomBy(e, e.scale / pinch); pinch = e.scale; }, true);
  // A drag moves a zoomed picture; a drag that moved is no click.
  doc.addEventListener('pointerdown', e => {
    const img = e.target.closest?.('.zoom img'), box = img?.closest('.zoom');
    moved = false;
    if (!box?.zoom || box.zoom.v.s === 1) return;
    e.preventDefault();
    drag = { box, x: e.clientX, y: e.clientY, v: box.zoom.v };
    box.classList.add('drag');
  }, true);
  doc.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
    draw(drag.box, { ...drag.v, x: drag.v.x + dx, y: drag.v.y + dy });
  }, true);
  doc.addEventListener('pointerup', () => { drag?.box.classList.remove('drag'); drag = null; }, true);
}
