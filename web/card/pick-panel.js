// The pick panel: a step met by his pick. The pick comes first and in full, in the order of every proof: the answer, when, the
// picture, the words. The options not picked are their names or small pictures; hover or focus shows one in full beside the panel.
// Nothing here answers a question. pickPanelHtml is pure (the same HTML at any clock); pickPreview places the preview.
import { esc } from '../ui/html.js';
import { rel } from '../ui/time.js';

const PLAY = '<svg class="lx-pk-play" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="19"/><path d="M16 12.5 28 20 16 27.5z"/></svg>';
// With no length sent, the page fills it from the file and keeps it through a redraw (data-own; an empty one is not drawn: pick-panel.css).
const lengthTag = t => `<span class="lx-pk-len"${t ? '' : ' data-own'}>${esc(t)}</span>`;

const picture = (src, alt) => `<span class="lx-pk-pic"><img src="${esc(src)}" alt="${esc(alt)}"></span>`;
const clip = o => `<span class="lx-pk-pic"><video src="${esc(o.video)}" autoplay muted loop playsinline aria-label="${esc(o.label)}"></video>${lengthTag(o.length)}</span>`;
// A document as a small tall page: its name over drawn lines.
const page = o => `<span class="lx-pk-page"><span>${esc(o.doc)}</span><i></i><i></i><i></i><i></i></span>`;
const rows = o => `<span class="lx-pk-rows">${o.rows.map(([k, v]) => `<span><span>${esc(k)}</span><span>${esc(v)}</span></span>`).join('')}</span>`;
const words = (cls, t) => (t ? `<span class="${cls}">${esc(t)}</span>` : '');

// One option in full.
export function previewHtml(o) {
  switch (o.kind) {
    case 'image': return picture(o.image, o.label);
    case 'video': return clip(o);
    case 'doc': return `<span class="lx-pk-doc">${page(o)}<span>${esc(o.detail)}</span></span>`;
    case 'list': return rows(o);
    default: return words('lx-pk-text', o.detail || o.label);
  }
}

// The small face of a card: a wide frame for a picture or a video, a tall sheet for a document, none for a list or plain words.
function face(o) {
  const thumb = inner => `<span class="lx-pk-thumb" aria-hidden="true">${inner}</span>`;
  if (o.kind === 'image') return thumb(`<img src="${esc(o.image)}" alt="">`);
  if (o.kind === 'video') return thumb(`<video src="${esc(o.video)}" muted playsinline preload="metadata"></video>${PLAY}${lengthTag(o.length)}`);
  if (o.kind === 'doc') return thumb(page(o));
  return '';
}

// One option not picked. In a list of plain names only the name shows; beside other kinds its words show under the name.
function other(o, id, plain) {
  const line = !plain && o.kind !== 'list' ? words('lx-pk-line', o.detail) : '';
  return `<span role="listitem" tabindex="0" class="lx-pk-row" aria-describedby="${esc(id)}">${face(o)}<span class="lx-pk-words"><span class="lx-pk-name">${esc(o.label)}</span>${line}</span>`
    + `<span class="lx-pk-pop ${o.kind}" role="tooltip" id="${esc(id)}">${previewHtml(o)}</span></span>`;
}

// The pick itself, open in the panel: its picture, page or rows, then its own words, never cut.
function own(o) {
  if (o.kind === 'list') return `<span class="lx-pk-own">${rows(o)}</span>`;
  if (o.kind === 'doc') return `<span class="lx-pk-own lx-pk-doc">${page(o)}<span>${esc(o.detail)}</span></span>`;
  if (o.kind === 'video') return `<span class="lx-pk-own">${clip(o)}</span>`;
  return o.kind === 'image' ? `<span class="lx-pk-own">${(o.pictures ?? [o.image]).map(src => picture(src, o.label)).join('')}</span>` : '';
}

// p: model/pick.js pickOf. The body of the panel; the head above it is the panel's own. '' when there is no pick.
export function pickPanelHtml(p) {
  if (!p) return '';
  const mine = p.options.filter(o => o.picked), rest = p.options.filter(o => !o.picked);
  const kind = rest.find(o => o.kind !== 'text')?.kind ?? 'text';
  const meta = [p.at ? `You picked it ${rel(p.at, 'sago')}` : 'You picked it', p.suggested && 'Suggested', p.round > 1 && `Round ${Number(p.round)}`];
  // A list's rows and a document's page already say their words.
  const why = mine.length === 1 && ['list', 'doc'].includes(mine[0].kind) ? '' : words('lx-pk-why', p.text);
  const id = `lx-pk-${p.ticket}-${p.round}`;
  return `<span class="lx-pk"><span class="lc-sec lx-proof"><span class="lx-big ok"><b>${esc(p.choice)}</b></span>`
    + `<span class="lx-meta">${meta.filter(Boolean).map(m => `<span>${m}</span>`).join('')}</span>${mine.map(own).join('')}${why}${words('lx-pk-why', p.note && `Your note: ${p.note}`)}</span>`
    + `<span class="lc-sec lx-pk-q">${words('lx-pk-ask', p.question)}`
    + (rest.length ? `<span class="lx-pk-list ${kind}${rest.length === 1 ? ' one' : ''}" role="list" aria-label="Not picked">${rest.map((o, i) => other(o, `${id}-${i}`, kind === 'text')).join('')}</span>` : '')
    + '</span></span>';
}

// Where the preview goes, in the window's pixels: beside the panel (right, else left), level with the row and kept inside the
// window; with no room on either side, under the row, or over it from above when there is no room under it.
const GAP = 8, WIDE = 320;
export function popPlace({ panel, wrap, row, view }, height) {
  const right = panel.right + GAP + WIDE + GAP <= view.width, left = panel.left - GAP - WIDE - GAP >= 0;
  if (right || left) {
    const top = row.bottom > 0 && row.top < view.height ? Math.max(GAP, Math.min(row.top, view.height - height(WIDE) - GAP)) : row.top;
    return { width: WIDE, left: right ? panel.right + GAP : panel.left - GAP - WIDE, top };
  }
  const width = Math.min(WIDE, wrap.width - 28), h = height(width);
  const under = row.bottom + 4, over = row.top - h - 4;
  return { width, left: wrap.left + 14, top: under + h > view.height && over >= 0 ? over : under };
}

function place(row) {
  const pop = row.querySelector('.lx-pk-pop'), wrap = row.closest('.lx-pk'); if (!pop || !wrap) return;
  const box = wrap.getBoundingClientRect(), html = row.ownerDocument.documentElement;
  const at = popPlace({ panel: (wrap.closest('.oc-tk-tip') ?? wrap).getBoundingClientRect(), wrap: box, row: row.getBoundingClientRect(), view: { width: html.clientWidth, height: html.clientHeight } },
    w => { pop.style.width = `${w}px`; return pop.offsetHeight; });
  pop.style.width = `${at.width}px`;
  pop.style.left = `${at.left - box.left}px`;
  pop.style.top = `${at.top - box.top}px`;
}

// A redraw takes the place off the preview in view: it is placed again.
export const placePreview = box => { const row = box.querySelector('.lx-pk-row:hover, .lx-pk-row:focus'); if (row) place(row); };
const still = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const wired = new WeakSet();
// Once per root, delegated, so a redrawn panel needs nothing new. A video's length is read from the file when the question sent
// none, and no video moves for a reader who asked for less motion.
export function pickPreview(root = document) {
  if (wired.has(root)) return; wired.add(root);
  const show = e => { const row = e.target.closest?.('.lx-pk-row'); if (row) place(row); };
  root.addEventListener('pointerover', show);
  root.addEventListener('focusin', show);
  root.addEventListener('keydown', e => { if (e.key === 'Escape') e.target.closest?.('.lx-pk-row')?.blur(); });
  // Media events do not bubble: they are caught on the way down.
  root.addEventListener('loadedmetadata', e => {
    const v = e.target, tag = v.closest?.('.lx-pk') && v.parentNode.querySelector('.lx-pk-len');
    if (!tag || tag.textContent || !Number.isFinite(v.duration) || v.duration <= 0) return;
    const s = Math.round(v.duration); tag.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }, true);
  root.addEventListener('play', e => { if (still() && e.target.closest?.('.lx-pk')) e.target.pause(); }, true);
}
