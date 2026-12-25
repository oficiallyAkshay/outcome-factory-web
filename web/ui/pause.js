// The pause control Home and the graph share: the action as a large bare icon, Play for a paused workstream, Pause for a live one.
// act: the data-act it sends; off: it is paused now; label: the accessible name; title: the tooltip; busy: a write is on its way;
// held: something above it holds the work (the factory pause), so it shows paused and cannot be pressed here.
import { esc } from './html.js';

const PLAY_LG = '<svg viewBox="0 0 12 12" width="18" height="18" aria-hidden="true"><path d="M3.5 2.2v7.6a.6.6 0 0 0 .9.5l6-3.8a.6.6 0 0 0 0-1l-6-3.8a.6.6 0 0 0-.9.5z" fill="currentColor"/></svg>';
const PAUSE_LG = '<svg viewBox="0 0 12 12" width="18" height="18" aria-hidden="true"><rect x="2.5" y="2" width="2.4" height="8" rx=".6" fill="currentColor"/><rect x="7.1" y="2" width="2.4" height="8" rx=".6" fill="currentColor"/></svg>';

// The one mark of a workstream's state, on Home and in the work stream dropdown: Play for a paused one, Pause for a live one
//. size: its width in px.
const mark = (off, size = 18) => (off ? PLAY_LG : PAUSE_LG).replace('width="18" height="18"', `width="${size}" height="${size}"`);
// A workstream's state in a list, not a control: Home's mark, small. group: Home's group of the row (needs and running colour it).
export const stateIcon = (off, group = '') => `<i class="wst${off ? ' off' : ''}${group === 'needs' || group === 'running' ? ' lit' : ''}" title="${off ? 'Paused' : 'Running'}" aria-label="${off ? 'Paused' : 'Running'}">${mark(off, 11)}</i>`;

export function pauseIconBtn({ act, off, label, title, busy = false, held = false }) {
  const rest = `aria-pressed="${!!off}" aria-label="${esc(label)}" title="${esc(title)}">${mark(off)}</button>`;
  if (held) return `<button type="button" class="hstate" disabled ${rest}`; // sends nothing: the factory pause is lifted from Home
  return `<button type="button" class="hstate" data-act="${esc(act)}"${busy ? ' disabled aria-busy="true"' : ''} ${rest}`;
}
