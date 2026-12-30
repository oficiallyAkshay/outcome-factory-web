// The factory's pauses as the engine reports them: pauses: [{ way, who, at, why }] on GET /api/config and /api/stats.
// A pause with no author reads `unknown`; one with no reason says so. way is how it was set: owner, guard or capacity.
import { when } from './words.js';

const WAY = { owner: 'Manual', guard: 'Guard', capacity: 'Capacity' };
const NO_WHY = 'No reason given';

// pauses -> [{ way, label, who, known, when, why, line }]; line is "Guard pause · Who: engine · Today 09:14 · Why: three runs failed".
export function pauseLines(pauses, now = Date.now()) {
  return (Array.isArray(pauses) ? pauses : []).map(p => {
    const known = !!String(p?.who ?? '').trim(), who = known ? String(p.who).trim() : 'unknown', why = String(p?.why ?? '').trim();
    const at = Number.isFinite(p?.at) ? when(p.at, now) : '', way = WAY[p?.way] ? p.way : 'owner', label = WAY[way];
    return { way, label, who, known, when: at, why, line: [`${label} pause`, `Who: ${who}`, at, `Why: ${why || NO_WHY}`].filter(Boolean).join(' · ') };
  });
}

// The lines joined for a tooltip.
export const pauseTitle = (pauses, now) => pauseLines(pauses, now).map(l => l.line).join('\n');

// One card for each pause: its way (a tinted tag) and when on top, then who and why. Cards sit side by side when there is room, else one under the other.
export const pauseHead = n => (n === 1 ? 'Factory paused' : `Factory paused · ${n} reasons`);
export const pauseListHtml = (pauses, now, esc, { head = true, stack = false } = {}) => {
  const ls = pauseLines(pauses, now);
  return ls.length ? `<div class="pause-box" role="group" aria-label="Why the factory is paused">${head ? `<b class="pause-head">${pauseHead(ls.length)}</b>` : ''}<ul class="pause-by${stack ? ' stack' : ''}">${ls.map(l => `<li data-way="${esc(l.way)}"><div class="pc-top"><span class="pw">${esc(l.label)}</span><span class="pat">${esc(l.when)}</span></div><div class="pwho${l.known ? '' : ' none'}" data-k="Who">${esc(l.who)}</div><div class="pwhy${l.why ? '' : ' none'}" data-k="Why">${esc(l.why || NO_WHY)}</div></li>`).join('')}</ul></div>` : '';
};


// The graph's title card: a summary line you can tap or reach with Tab, and under it the same table (stacked, the card is narrow).
export const pauseDetailsHtml = (pauses, now, esc) => {
  const n = pauseLines(pauses, now).length;
  return n ? `<details class="gpause" data-keep-open><summary><span>${esc(pauseHead(n))}</span><svg class="gp-chev" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></summary>${pauseListHtml(pauses, now, esc, { head: false, stack: true })}</details>` : '';
};
