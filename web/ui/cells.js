// The cell markup: one cell, a row of cells, the running cell's light.
import { esc } from './html.js';
import { CELLS, CELL_WORD } from '../model/cells.js';

// The running cell's light, one copy for every page. The markup holds no clock: the same cell is the same string on every
// draw, so a draw never replaces what has not changed. The phase is set in the browser after the cell is in the page:
// every trace animation takes the document timeline's zero as its start, so every light on the page turns in step.
export const trace = () => '<svg class="trace" aria-hidden="true"><rect pathLength="100"/></svg>';

// One cell, the same string everywhere: the letter (model/cells.js CELLS) is its class, a running cell, a reading cell and a GitHub cell hold the light. A label makes it
// a named image; with none it is decoration (the row beside it says the state in words). num is text inside (a place in line).
// holder ({key, word}, from model/cells.js holderOf) makes a running cell the holder's logo tile (cells.css) with the light turning outside it and names it on hover.
// asked marks a done ticket that asked the owner. A surface that makes the cell a link passes tag 'a', its attributes (attrs, built and
// escaped by the caller), its own hook classes (cls) and what sits inside it (inner); then the cell is not marked as decoration.
export const cellHtml = (letter, { label = null, num = null, asked = false, tag = 'i', cls = '', attrs = '', inner = '', holder = null } = {}) => {
  const tip = holder && !inner && !/\btitle=/.test(attrs) ? ` title="${esc(`Running: ${holder.word}`)}"` : '';
  const role = label ? ` role="img" aria-label="${esc(label)}"` : attrs ? '' : ' aria-hidden="true"';
  return `<${tag} class="c ${letter}${asked ? ' asked' : ''}${holder ? ` h-${holder.key}` : ''}${cls ? ` ${cls}` : ''}"${tip}${role}${attrs ? ` ${attrs}` : ''}>${num ?? ''}${'rag'.includes(letter) ? trace() : ''}${inner}</${tag}>`;
};

// Progress as square cells, one per ticket, done first: filled green done, a travelling light for running, ember for needs you,
// red for failed, an empty well for not started. Past `max` cells the tail folds into a count.
// ids (one per letter) name each cell's ticket (data-t); holders (one per letter, from model/cells.js holderOf) make a running cell its holder's logo; act names the action a click on the row runs (core/dispatch.js).
export const cells = (s, max = 30, { ids = null, act = null, holders = null } = {}) => {
  if (!s) return '';
  const count = c => [...s].filter(x => x === c).length;
  const label = [...CELLS].filter(count).map(c => `${count(c)} ${CELL_WORD[c]}`).join(', ');
  const more = s.length > max ? `<em>+${s.length - max}</em>` : '';
  const one = (c, i) => cellHtml(c, { ...(ids?.[i] ? { attrs: `data-t="${esc(ids[i])}" aria-hidden="true"` } : {}), holder: holders?.[i] ?? null });
  return `<span class="cells" role="img" aria-label="${label}"${act ? ` data-act="${esc(act)}"` : ''}>${[...s].slice(0, max).map(one).join('')}${more}</span>`;
};

const NAMES = new Set(['trace', 'lap', 'hrove', 'hbreath']);
// Put every trace animation in phase with the document timeline. Returns how many it moved.
export function syncTraces(doc = globalThis.document) {
  let n = 0;
  for (const a of doc.getAnimations?.() ?? []) if (NAMES.has(a.animationName) && a.startTime !== 0) { a.startTime = 0; n++; }
  return n;
}
// After a write that may have added running cells (a draw, the graph's cards, a card pop): their phase is set one frame later,
// once for any number of calls in that frame. Nothing watches the document.
let queued = false;
export function syncTracesSoon(doc = globalThis.document) {
  if (queued || !doc?.getAnimations) return;
  queued = true; (globalThis.requestAnimationFrame ?? (f => setTimeout(f, 16)))(() => { queued = false; syncTraces(doc); });
}
