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
    return { way, label, who, known, when: at, why, line: [`${label} pause`, `Who: ${who}`, at, `Why: ${why || NO_WHY.toLowerCase()}`].filter(Boolean).join(' · ') };
  });
}

// The lines joined for a tooltip.
export const pauseTitle = (pauses, now) => pauseLines(pauses, now).map(l => l.line).join('\n');

// One row for each pause: its way, who, when and why in four cells (they stack on a phone, the time never breaks).
export const pauseListHtml = (pauses, now, esc) => {
  const ls = pauseLines(pauses, now);
  return ls.length ? `<div class="pause-box" role="group" aria-label="Why the factory is paused"><b class="pause-head">${ls.length === 1 ? 'Factory paused' : `Factory paused · ${ls.length} reasons`}</b><ul class="pause-by"><li class="phead" aria-hidden="true"><span>Way</span><span>Who</span><span>When</span><span>Why</span></li>${ls.map(l => `<li data-way="${esc(l.way)}"><span class="pw">${esc(l.label)}</span><span class="pwho${l.known ? '' : ' none'}" data-k="Who">${esc(l.who)}</span><span class="pat" data-k="When">${esc(l.when)}</span><span class="pwhy${l.why ? '' : ' none'}" data-k="Why">${esc(l.why || NO_WHY)}</span></li>`).join('')}</ul></div>` : '';
};
