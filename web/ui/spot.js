// The marked spot on a picture: its box (numbered), the line under the picture that says how to mark one, and the chip that
// names the picture a note is about. Pure markup from the state of model/spot.js (shared by the views and the zoom view).
import { esc } from './html.js';
import { BOX, SIDES, boxesOf, spotsOf, spotWords } from '../model/spot.js';

export const SPOT_HINT = 'Click or tap the picture to mark a spot. Drag the box to move it.';
// The Zoom button shows on a phone only (css): the picture opens large with the line and the spot, as it does by a double click.
export const hintHtml = id => `<p class="spothint"><span>${SPOT_HINT}</span>${id ? `<button type="button" class="qsec spotzoom" data-act="spot:zoom:${esc(id)}">Zoom</button>` : ''}</p>`;

// The boxes inside one compare (.cmp). Sent ones stay, numbered; the open one can be focused, moved with the arrow keys and removed with Escape.
export const spotBoxesHtml = id => boxesOf(spotsOf(id)).map(b => {
  const pos = `left:${b.x - BOX.w / 2}%;top:${b.y - BOX.h / 2}%;width:${BOX.w}%;height:${BOX.h}%`;
  const word = `${SIDES[b.side] ?? SIDES.after} picture`;
  return b.open
    ? `<i class="spot open" id="spot-open" data-spot="open" tabindex="0" role="button" aria-label="Marked spot ${b.n}, ${esc(word)}. Arrow keys move it, Escape removes it" style="${pos}"><b>${b.n}</b></i>`
    : `<i class="spot" data-spot="sent" role="img" aria-label="Spot ${b.n}, ${esc(word)}" style="${pos}"><b>${b.n}</b></i>`;
}).join('');

// The chip over a note's field while a spot is open.
export const spotChipHtml = id => {
  const st = spotsOf(id), s = st?.open;
  return s ? `<span class="spotchip"><b>${(st.sent?.length ?? 0) + 1}</b>${esc(spotWords(s))}</span>` : '';
};
export const spotOpen = id => !!spotsOf(id)?.open;

// The note about a spot, in one bordered card: the chip, the field and Remove (left) and Send (right). With no spot open it is the field alone.
export const spotActionsHtml = id => `<div class="spotact"><button type="button" class="qsec" data-act="spot:remove:${esc(id)}">Remove</button><button type="button" class="qadd" data-act="spot:send:${esc(id)}">Send</button></div>`;
export const spotCardHtml = (id, field) => (spotOpen(id) ? `<div class="spotcard">${spotChipHtml(id)}${field}${spotActionsHtml(id)}</div>` : field);
