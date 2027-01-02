// The Done-when line's mark and its tree guides, shared by the outcome card (card/view.js) and the outcome panel (views/outcome.js):
// one look for one thing.
import { cellHtml } from './cells.js';
import { checkBack } from '../model/waiting.js';
import { icon } from './icons.js';
import { rel } from './time.js';
import { phaseOf, RING as RING_OF } from '../model/step-panel.js';

export const CHECK = '<svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>';

// A row of a line tree: indented 22 px a level (--d), with its guides (card.css .gd): a line that runs on through it for each level
// in `rails`, its elbow in from its parent's mark (on down when a sibling follows), and a line down from its own mark to its children.
const gd = (cls, k) => `<i class="gd ${cls}" style="--k:${k}"></i>`;
export const guides = t => (t ? `${t.rails.map(k => gd('v', k)).join('')}${t.d ? gd(t.more ? 'e more' : 'e', t.d) : ''}${t.down ? gd('dn', t.d + 1) : ''}` : '');

// Each Done-when line has one mark before its words, taken only from the line state the engine returns: a line
// with no Proof row keeps its ring, or the check once the review marked it met (apart from its tickets' ticks); a proof line draws the
// Lucide fingerprint in one look a state. No date or count on the row; the mark's name is for screen readers.
const FP = icon('fingerprint', 18);
// The four states of a typed proof (model/outcomes.js PROOF_STATES): locked in the quiet edge grey, waiting in dim faint grey, met
// bright with the small check, not met on a red disc.
const PROOF = { locked: ['fp-lock', 'Proof locked'], waiting: ['fp-wait', 'Waiting for proof'], met: ['fp-ok', 'Met with proof'], 'not met': ['fp-bad', 'Proof not met'] };
// The golden ring of running work goes round the fingerprint while a check reads it; it is there, grey and still, while one waits
// for its turn. ring: 'run', 'queue' or null. The engine also reads met and not met lines on their own clock: a read running now turns
// the light whatever the line's state, a locked line shows none, and only a waiting line shows its turn in line.
const RING = '<svg class="lx-ring" viewBox="0 0 26 26" aria-hidden="true"><circle class="t" cx="13" cy="13" r="12"/><circle class="p" cx="13" cy="13" r="12" pathLength="100"/></svg>';
export const ringOf = l => {
  if (!l.proof || l.proof === 'locked') return null;
  const phase = phaseOf(l.card?.next);
  return phase === 'running' ? 'run' : l.proof === 'waiting' ? RING_OF[phase] ?? null : null;
};
export const markHtml = (l, ring = ringOf(l)) => {
  if (l.loose) return '';
  const p = l.proof && (PROOF[l.proof] ?? PROOF.waiting);
  if (p) return `<span class="oc-fp ${ring ? `${ring} ` : ''}${p[0]}" role="img" aria-label="${p[1]}">${FP}${p[0] === 'fp-ok' ? `<i>${CHECK}</i>` : ''}${ring ? RING : ''}</span>`;
  return l.ok ? `<span class="oc-met" role="img" aria-label="Met at review">${CHECK}</span>` : '<span class="oc-ring" role="img" aria-label="Not met yet"></span>';
};

// A watched proof on the outcome card: the fingerprint and the time left to its next check, in one pill. Only a proof that waits for a
// known time has one: a check that runs or is in line keeps the fingerprint in its ring, and one that waits for an event keeps the plain mark. So does one with a ticket still open under its line.
const TIMED = new Set(['clock', 'daily', 'due']);
export const watchedAt = l => (!l.loose && l.proof === 'waiting' && !l.card?.waitsFor && TIMED.has(l.card?.next?.kind) && Number.isFinite(l.card.next.at) ? l.card.next.at : null);
const GLASS = '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M5 2h14v2h-2v3a5 5 0 0 1-2 4l-1.500 1 1.500 1a5 5 0 0 1 2 4v3h2v2H5v-2h2v-3a5 5 0 0 1 2-4l1.500-1L9 11a5 5 0 0 1-2-4V4H5z"/></svg>';
const stamp = t => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export const rowMarkHtml = (l, ticketCell = null) => {
  const w = l.card?.waiting;
  const found = l.card?.waitsFor ? null : checkBack(l.card), back = found?.at ?? null;
  // Nothing with a time, only tickets: their cells say what it waits on; past three, two and the count of the rest.
  const tickets = back ? [] : [...new Map((w?.rows ?? []).filter(r => r.ticket).map(r => [r.ticket, r])).values()];
  if (tickets.length) {
    const shown = tickets.length > 3 ? tickets.slice(0, 2) : tickets;
    const cells = shown.map(r => (r.cell && ticketCell ? ticketCell(r.cell) : cellHtml(r.state ?? 'n', { cls: 'lc-sq' }))).join('');
    const rest = tickets.length > shown.length ? `<span>+${tickets.length - shown.length}</span>` : '';
    return `<span class="oc-pill oc-wait oc-wt" role="img" aria-label="Waiting on ${tickets.map(r => r.ticket).join(', ')}">${GLASS}${cells}${rest}</span>`;
  }
  if (back || w?.blocked) {
    const about = back && !found.exact ? '~' : '';
    return `<span class="oc-pill oc-wait" role="img" aria-label="${back ? `Check back ${about}${stamp(back)}` : 'Waiting'}">${GLASS}${back ? `<span>${about}${rel(back, 'when')}</span>` : ''}</span>`;
  }
  const at = watchedAt(l);
  return at == null ? markHtml(l) : `<span class="oc-pill">${markHtml(l)}${rel(at, 'left')}</span>`;
};
