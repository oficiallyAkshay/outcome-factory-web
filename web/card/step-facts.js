// The facts at the top of the Proof tab: the big answer, the dot line under it (checked, how often, what the check does now) and
// Check now. Pure markup from model/step-panel.js: a time is a rel() span the page fills.
import { esc } from '../ui/html.js';
import { rel } from '../ui/time.js';

export const answerHtml = ({ num, unit = '', tone = '' }) => `<span class="lx-big${tone ? ` ${tone}` : ''}"><b>${esc(num)}</b>${unit ? ` ${esc(unit)}` : ''}</span>`;

// What the check does now, in the fewest words. A wait with no time says nothing: the event is already named.
const since = t => (t == null ? '' : ` ${rel(t, 'sfor')}`);
const DOING = {
  wait: a => (a.at == null ? '' : rel(a.at, 'soon')),
  queued: a => `<span class="lx-queued">Queued${since(a.since)}</span>`,
  held: a => `<span class="lx-queued">Held${since(a.since)}</span>`,
  running: a => `<span class="lx-now">Checking now${since(a.since)}</span>`,
  asked: a => `<span class="lx-now">Running your check${since(a.since)}</span>`,
  none: () => '',
};
// meta: { met, checkedAt, every, event }. What holds a held check is said last, in the engine's own words.
export function metaHtml(meta, act) {
  const items = [meta.met && '<b class="lx-met">Met</b>', meta.checkedAt != null && `Checked ${rel(meta.checkedAt, 'sago')}`, meta.every && esc(meta.every), meta.event && esc(meta.event),
    DOING[act.mode]?.(act), act.why && esc(act.why)].filter(Boolean);
  return items.length ? `<span class="lx-meta">${items.map(i => `<span>${i}</span>`).join('')}</span>` : '';
}

// A round arrow with a solid head, no outline. It rests while a check waits or runs, and is not there when none can be asked.
const ARROW = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">'
  + '<path d="M12.6 9.6A5 5 0 1 1 11.3 4.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>'
  + '<path d="M13.9 1.7v5.1H8.8z" fill="currentColor" stroke="currentColor" stroke-width=".8" stroke-linejoin="round"/></svg>';
export function checkButtonHtml(act, can) {
  if (!can.check) return '';
  const free = act.mode === 'wait' || act.mode === 'none';
  return `<button type="button" class="lx-icb" data-act="pcheck:run" aria-label="Check now" title="${free ? 'Check now' : 'A check is on its way'}"${free ? '' : ' disabled'}>${ARROW}</button>`;
}
