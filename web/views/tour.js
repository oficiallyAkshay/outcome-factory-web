// The tour's layer: pure, data in, markup out. It is drawn once when the tour starts; the controller (ctl/tour.js) moves its parts
// and swaps the words. Back to front: the vignette, the spotlight (a halo, four corners and four edges, so it can change shape by
// transform alone), the words, the dots, End tour, and the layer things fly in.
import { esc } from '../ui/html.js';
import { TOUR_TOTAL, buttonsFor } from '../model/tour.js';

const SPOT = '<i class="tour-halo"></i>'
  + ['tl', 'tr', 'bl', 'br'].map(c => `<i class="tour-c ${c}"></i>`).join('')
  + ['t', 'b', 'l', 'r'].map(e => `<i class="tour-e ${e}"></i>`).join('');

export function tourLayerHtml() {
  const dots = Array.from({ length: TOUR_TOTAL + 1 }, () => '<i></i>').join('');
  return `<div class="tour-vig" aria-hidden="true"></div>
    <div class="tour-spot" aria-hidden="true">${SPOT}</div>
    <div class="tour-cap" role="group" aria-labelledby="tour-title" aria-describedby="tour-words"></div>
    <nav class="tour-dots" aria-hidden="true">${dots}</nav>
    <button type="button" class="tour-x" data-tour="end">End tour <kbd>esc</kbd></button>
    <div class="tour-fx" aria-hidden="true"></div>
    <p class="sr" aria-live="polite" id="tour-said"></p>`;
}

// A step's words and buttons. stop: a stop or the end (model/tour.js). Each word of the line is its own span, so it can land on the beat.
export function tourCapHtml(stop) {
  const words = stop.title.split(' ').map(w => `<span class="w">${esc(w)}</span>`).join(' ');
  const place = stop.end ? '' : `<p class="sr">Step ${stop.n} of ${TOUR_TOTAL}</p>`;
  const say = stop.words ? `<p class="tour-say" id="tour-words">${esc(stop.words)}</p>` : '<p class="sr" id="tour-words">The tour is over.</p>';
  const btn = b => `<button type="button" class="tour-b${b.main ? ' main' : ''}" data-tour="${b.act}"${b.main ? ' data-main' : ''}>${esc(b.label)}<kbd>${esc(b.key)}</kbd></button>`;
  return `${place}<h2 class="tour-t${stop.end ? ' big' : ''}" id="tour-title">${words}</h2>${say}
    <div class="tour-btns">${buttonsFor(stop.n).map(btn).join('')}</div>`;
}

// The sample did not load: say why, with the way out.
export const tourErrorHtml = error => `<h2 class="tour-t" id="tour-title">The sample did not load.</h2>
  <p class="tour-say" id="tour-words" role="alert">${esc(error)}. Press Esc, then t to try again.</p>
  <div class="tour-btns"><button type="button" class="tour-b main" data-tour="end" data-main>End tour<kbd>esc</kbd></button></div>`;
