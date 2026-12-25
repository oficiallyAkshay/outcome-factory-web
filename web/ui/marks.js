// The Done-when line's mark and its tree guides, shared by the outcome card (card/view.js) and the outcome panel (views/outcome.js):
// one look for one thing.
import { icon } from './icons.js';

export const CHECK = '<svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>';

// A row of a line tree: indented 22 px a level (--d), with its guides (card.css .gd): a line that runs on through it for each level
// in `rails`, its elbow in from its parent's mark (on down when a sibling follows), and a line down from its own mark to its children.
const gd = (cls, k) => `<i class="gd ${cls}" style="--k:${k}"></i>`;
export const guides = t => (t ? `${t.rails.map(k => gd('v', k)).join('')}${t.d ? gd(t.more ? 'e more' : 'e', t.d) : ''}${t.down ? gd('dn', t.d + 1) : ''}` : '');

// Each Done-when line has one mark before its words, taken only from the line state the engine returns: a line
// with no Proof row keeps its ring, or the check once the review marked it met (apart from its tickets' ticks); a proof line draws the
// Lucide fingerprint in one look a state. No date or count on the row; the mark's name is for screen readers.
const FP = icon('fingerprint', 18);
// The four states of a typed proof (model/outcomes.js PROOF_STATES): locked in the quiet edge grey, waiting in the text colour, met
// faint with the small check, not met on a red disc.
const PROOF = { locked: ['fp-lock', 'Proof locked'], waiting: ['fp-wait', 'Waiting for proof'], met: ['fp-ok', 'Met with proof'], 'not met': ['fp-bad', 'Proof not met'] };
export const markHtml = l => {
  if (l.loose) return '';
  const p = l.proof && (PROOF[l.proof] ?? PROOF.waiting);
  if (p) return `<span class="oc-fp ${p[0]}" role="img" aria-label="${p[1]}">${FP}${p[0] === 'fp-ok' ? `<i>${CHECK}</i>` : ''}</span>`;
  return l.ok ? `<span class="oc-met" role="img" aria-label="Met at review">${CHECK}</span>` : '<span class="oc-ring" role="img" aria-label="Not met yet"></span>';
};
