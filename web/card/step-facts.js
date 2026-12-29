// The facts at the top of the Proof tab: the big answer, the dot line under it (checked, how often, what the check does now) and
// Check now. Pure markup from model/step-panel.js: a time is a rel() span the page fills.
import { esc } from '../ui/html.js';
import { rel } from '../ui/time.js';

export const answerHtml = ({ num, unit = '', tone = '', stale = false }) => `<span class="lx-big${tone ? ` ${tone}` : ''}${stale ? ' stale' : ''}"><b>${esc(num)}</b>${unit ? ` ${esc(unit)}` : ''}</span>`;

// What the check does now, in the fewest words. A wait with no time says nothing: the event is already named.
const since = t => (t == null ? '' : ` ${rel(t, 'sfor')}`); // empty for the first seconds: "Check running 0s" says nothing
// A check that waits for an account or a pause says so in the engine's words (act.why); it is the same line the running state uses.
const DOING = {
  wait: a => (a.at == null ? '' : rel(a.at, 'soon')),
  queued: a => `<span class="lx-queued">Queued${since(a.since)}</span>`,
  held: a => `<span class="lx-queued">Held${since(a.since)}</span>`,
  running: a => `<span class="lx-now">Check running${since(a.since)}</span>`,
  asked: a => `<span class="lx-now">Check running${since(a.since)}</span>`,
  none: () => '',
};
// meta: { checkedAt, every, event }. The facts stand on one line; what the check does now stands on a line of its own, whose room is kept
// whenever a check can be asked, so the card keeps its size from idle to running to done. What holds a held check is in the engine's words.
export function metaHtml(meta, act, can = { check: true }, alert = '', alertText = '') {
  const items = [meta.checkedAt != null && `Checked ${rel(meta.checkedAt, 'sago')}`, meta.every && esc(meta.every), meta.event && esc(meta.event)].filter(Boolean);
  const doing = [DOING[act.mode]?.(act), act.why && esc(act.why)].filter(Boolean).join(' <span class="lx-sep">\u2022</span> ');
  const row = doing || can.check ? `<span class="lx-doing">${doing}</span>` : '';
  // A failure's real reason has a line of its own under the state line, kept at three lines of room and never cut, so it reads in full
  // without a hover (the tooltip repeats it) and the card keeps one size while a check runs and after it ends.
  const why = alert || can.check ? `<span class="lx-why"${alertText ? ` title="${esc(alertText)}"` : ''}>${alert}</span>` : '';
  return items.length || row || why ? `<span class="lx-meta">${items.map(i => `<span>${i}</span>`).join('')}${row}${why}</span>` : '';
}

// Check now is one labelled button in one place in every state: it is switched off (dimmed, disabled, titled) while a check runs, waits
// or is held, so its size and place never change. It is not there when none can be asked.
const ARROW = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">'
  + '<path d="M12.6 9.6A5 5 0 1 1 11.3 4.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>'
  + '<path d="M13.9 1.7v5.1H8.8z" fill="currentColor" stroke="currentColor" stroke-width=".8" stroke-linejoin="round"/></svg>';
export function checkButtonHtml(act, can) {
  if (!can.check) return '';
  const free = act.mode === 'wait' || act.mode === 'none';
  return `<button type="button" class="lx-chk" data-act="pcheck:run" aria-label="Check now" title="${free ? 'Check now' : 'Check now is off until this check ends'}"${free ? '' : ' disabled'}>${ARROW}<span>Check now</span></button>`;
}
