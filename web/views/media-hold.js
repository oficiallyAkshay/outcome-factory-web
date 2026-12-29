// One part holds the place of every picture, pair, video, page, document and other file of a question, from the first frame:
// the box has the item's real shape (width and height when the engine sends them, else 3:2), says what it is ("Picture 2 of 4"
// and the file's name), and keeps that box when the item arrives, fails or is slow. Used by the graph's question box, the Needs
// page, the full page and a picture inside an option.
import { esc } from '../ui/html.js';

const WORD = { picture: ['picture', 'pictures', 'Picture'], pair: ['before and after', 'before and after', 'Before and after'], video: ['video', 'videos', 'Video'],
  page: ['page', 'pages', 'Page'], document: ['document', 'documents', 'Document'], file: ['file', 'files', 'File'] };
const plural = (n, w) => `${n} ${n === 1 ? w[0] : w[1]}`;

// The head's line: "4 pictures, 1 page". items: [{ kind }] in the order they show.
export const mediaWords = items => {
  const n = {}; for (const i of items) n[i.kind] = (n[i.kind] ?? 0) + 1;
  return Object.keys(WORD).filter(k => n[k]).map(k => plural(n[k], WORD[k])).join(', ');
};
// One chip for each kind, so a narrow screen breaks between chips and never inside one.
export const mediaCountHtml = (items, cls = 'mh-count') => (items.length
  ? `<p class="${cls}" data-mh-count aria-label="${esc(`Holds ${mediaWords(items)}`)}">${mediaWords(items).split(', ').map(w => `<span class="mh-chip">${esc(w)}</span>`).join('')}</p>` : '');

const loaded = new Set(); // hrefs that have arrived: a redraw of the question draws them as arrived, never as a held place again
const shape = ({ w, h }) => (w > 0 && h > 0 ? `${w} / ${h}` : '3 / 2'); // an old engine sends no size: 3:2
// One placeholder. i, n: its place among items of its kind ("Picture 2 of 4"). inner: the real element (an img, a video), drawn
// inside the same box and shown when it has loaded.
export function holdHtml({ kind, name = '', i = 1, n = 1, w, h, inner = '', href = '' }) {
  const word = WORD[kind]?.[2] ?? 'File', label = n > 1 ? `${word} ${i} of ${n}` : word;
  const box = kind === 'document' || kind === 'file' || kind === 'page', st = href && loaded.has(href) ? 'done' : 'load';
  return `<span class="mh${box ? ' mh-row' : ''}" data-kind="${kind}" data-state="${st}"${href ? ` data-href="${esc(href)}"` : ''} style="--mh:${box ? 'auto' : shape({ w, h })}" role="group" aria-busy="${st === 'load'}" aria-label="${esc(`${label}, ${name}`)}">`
    + `<span class="mh-bar skel" aria-hidden="true"></span>${inner}`
    + `<span class="mh-cap"><b>${esc(label)}</b><small>${esc(name)}</small></span>`
    + `<span class="mh-msg" role="status"><span class="mh-slow">Still loading…</span><span class="mh-fail">Could not load ${esc(name)}.</span>`
    + `<span class="mh-retry" role="button" tabindex="0" data-act="mhretry">Try again</span></span></span>`;
}

// States: load -> slow (3 s) -> done | fail. A watcher on the document keeps it in one place (images do not bubble load, so capture).
export function armHold(doc = globalThis.document) {
  if (!doc || doc.__mh) return; doc.__mh = true;
  const of = el => el.closest?.('.mh');
  const set = (f, s) => { f.dataset.state = s; if (s === 'done' && f.dataset.href) loaded.add(f.dataset.href); else if (s === 'fail' && f.dataset.href) loaded.delete(f.dataset.href); f.setAttribute('aria-busy', String(s === 'load' || s === 'slow')); clearTimeout(f.__t); };
  const watch = f => { if (f.__w) return; f.__w = 1; f.__t = setTimeout(() => f.dataset.state === 'load' && set(f, 'slow'), 3000);
    const m = f.querySelector('img, video'); if (m?.complete && m.naturalWidth) set(f, 'done');
    if (!m && f.dataset.href) fetch(f.dataset.href, { method: 'HEAD' }).then(r => set(f, r.ok ? 'done' : 'fail'), () => set(f, 'fail')); };
  const scan = root => root.querySelectorAll?.('.mh[data-state="load"]').forEach(watch);
  doc.addEventListener('load', e => { const f = of(e.target); if (f) set(f, 'done'); }, true);
  doc.addEventListener('loadeddata', e => { const f = of(e.target); if (f) set(f, 'done'); }, true);
  doc.addEventListener('error', e => { const f = of(e.target); if (f && e.target.matches?.('img, video')) set(f, 'fail'); }, true);
  doc.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.mh-retry')) { e.preventDefault(); e.stopPropagation(); e.target.click(); } }, true);
  doc.addEventListener('click', e => { const b = e.target.closest?.('[data-act="mhretry"]'); if (!b) return; e.preventDefault(); e.stopPropagation(); const f = of(b);
    set(f, 'load'); f.__w = 0; f.querySelectorAll('img, video').forEach(m => { const u = new URL(m.getAttribute('src'), doc.baseURI); u.searchParams.set('try', String(Date.now())); m.src = u.href; }); watch(f); });
  new MutationObserver(() => scan(doc)).observe(doc.documentElement, { childList: true, subtree: true });
  scan(doc);
}
