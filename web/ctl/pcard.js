// The web page card: a press for each change, back, a note, Something else, the large view and the one answer.
import { S, invalidate } from '../core/store.js';
import { register } from '../core/dispatch.js';
import { openQuestion } from '../model/questions.js';
import { changesOf, initCard, press, back, pageAnswer } from '../model/page-card.js';
import { submitAnswer } from './answer.js';
import { base } from '../core/api.js';
import { openZoom, openCompareZoom } from '../ui/zoom.js';
import { offerSpot, spotNote, spotSent } from './spot.js';

const cardOf = id => (S.pcard[id] ??= initCard());
const changesFor = id => { const q = openQuestion(S.detail[id]?.entries ?? []); return { q, cs: q ? changesOf(q, base?.() ?? '') : null }; };

register('pcard', ({ args, el }) => {
  const [kind, id, pick] = args;
  const { q, cs } = changesFor(id);
  if (kind === 'else') { S.pcardElse[id] = true; return invalidate(); }
  if (kind === 'note') { S.noteOpen[id] = true; if (offerSpot(id)) return; return invalidate(); }
  if (!cs) return;
  if (kind === 'back') { S.pcard[id] = back(cardOf(id)); return invalidate(); }
  if (kind === 'zoom') {
    const big = document.querySelector(`.pgcard[data-id="${id}"] .cmp`);
    if (big && openCompareZoom(document, big)) return;
    const p = cs[Math.min(cardOf(id).at, cs.length - 1)].pairs[0], set = [{ src: p.before, alt: 'Before' }, { src: p.after, alt: 'After' }];
    return openZoom(document, p.after, 'After', 'img', set, 1);
  }
  if (kind === 'press') {
    const st = press(cardOf(id), cs.length, pick);
    S.pcard[id] = st;
    if (!st.send) return invalidate();
    const words = S.draft[id] ?? '';
    const made = pageAnswer(q, cs, st, spotNote(id, S.draft[id] ?? ''));
    if (made.error) return invalidate();
    return submitAnswer(id, S.draft[id] ?? '', { where: 'page', made }).then(() => { if (!S.sent?.err) { delete S.pcard[id]; spotSent(id, words); } else S.pcard[id] = { ...st, send: false }; });
  }
});
register('pgform', ({ el, e }) => { S.draft[el.dataset.id] = e.target.value; }, 'input');
register('pgform', () => {}, 'submit');
