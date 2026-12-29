// The marked spot on a picture: its box (numbered), the line under the picture that says how to mark one, and the chip that
// names the picture a note is about. Pure markup from the state of model/spot.js (shared by the views and the zoom view).
import { esc } from './html.js';
import { BOX, SIDES, boxesOf, spotsOf, chipWords } from '../model/spot.js';

export const SPOT_HINT = 'Click or tap the picture to mark a spot.';
export const SPOT_MOVE_HINT = 'Drag the box to move it. Escape removes it.';
// The Zoom button shows on a phone only (css): the picture opens large with the line and the spot, as it does by a double click.
export const hintHtml = id => `<p class="spothint"><span>${spotsOf(id)?.open ? SPOT_MOVE_HINT : SPOT_HINT}</span>${id ? `<button type="button" class="qsec spotzoom" data-act="spot:zoom:${esc(id)}">Zoom</button>` : ''}</p>`;

// The boxes inside one compare (.cmp). Sent ones stay, numbered; the open one can be focused, moved with the arrow keys and removed with Escape.
export const spotBoxesHtml = id => boxesOf(spotsOf(id)).map(b => {
  const pos = `left:${b.x - BOX.w / 2}%;top:${b.y - BOX.h / 2}%;width:${BOX.w}%;height:${BOX.h}%`;
  const word = `${SIDES[b.side] ?? SIDES.after} picture`;
  return b.open
    ? `<i class="spot open${b.kbd ? ' kbd' : ''}" id="spot-open" data-spot="open" tabindex="0" role="button" aria-label="Marked spot ${b.n}, ${esc(word)}. Arrow keys move it, Escape removes it" style="${pos}"><b>${b.n}</b></i>`
    : `<i class="spot" data-spot="sent" role="img" aria-label="Spot ${b.n}, ${esc(word)}" style="${pos}"><b>${b.n}</b></i>`;
}).join('');

// The chip over a note's field while a spot is open.
export const spotChipHtml = id => {
  const st = spotsOf(id), s = st?.open;
  return s ? `<span class="spotchip"><b>${(st.sent?.length ?? 0) + 1}</b>${esc(chipWords(s, (st.sent?.length ?? 0) + 1))}</span>` : '';
};
export const spotOpen = id => !!spotsOf(id)?.open;

// The note card: one bordered card with the chip, a line for the keyboard, the field, and two quiet buttons: Remove (left) and Send (right) for a
// spot, Cancel and Send for a plain note. The notes already sent show above it as the chip and "Spot N: text". With nothing to show it is the field alone.
const act = (id, name, word) => `<button type="button" class="qsec" data-act="spot:${name}:${esc(id)}">${word}</button>`;
export const spotActionsHtml = (id, plain = false) => `<div class="spotact">${plain ? act(id, 'cancel', 'Cancel') : act(id, 'remove', 'Remove')}${act(id, 'send', 'Send')}</div>`;
// The line for the keyboard shows only when the spot was offered by Add note (a spot marked by a pointer or a tap has none).
export const spotKeysHtml = id => (spotsOf(id)?.open?.kbd ? '<p class="spotkeys">Arrow keys move the spot. Escape removes it.</p>' : '');
export const spotListHtml = id => {
  const sent = spotsOf(id)?.sent ?? [];
  return sent.length ? `<ul class="spotsent" aria-label="Notes sent">${sent.map((s, i) => `<li>${s.pic ? `<span class="spotpic"><img src="${esc(s.pic)}" alt=""><i class="sp" style="left:${s.x}%;top:${s.y}%"></i></span>` : ''}<span class="spotchip"><b>${i + 1}</b>${esc(chipWords(s, i + 1))}</span>${s.pic ? '' : '<span class="spotwhere">on the marked spot</span>'}<span class="spottext"><b>Spot ${i + 1}:</b> ${esc(s.text ?? '')}</span></li>`).join('')}</ul>` : '';
};
export const spotCardHtml = (id, field, { note = false, picture = true } = {}) => {
  const list = picture ? spotListHtml(id) : '', open = picture && spotOpen(id); // a spot belongs to a picture: no picture, no spot
  const card = open ? `<div class="spotcard">${spotChipHtml(id)}${field.replace('rows="3"', 'rows="1"')}${spotKeysHtml(id)}${spotActionsHtml(id)}</div>`
    : note ? `<div class="spotcard notecard">${field.replace('rows="3"', 'rows="1"')}${spotActionsHtml(id, true)}</div>` : field;
  return list || open ? `<div class="spotrail">${list}${card}</div>` : card;
};
