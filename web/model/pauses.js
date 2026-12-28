// The factory's pauses as the engine reports them: pauses: [{ way, who, at, why }] on GET /api/config and /api/stats.
// A pause with no author reads `unknown`. way is how it was set: owner, guard or capacity.
import { when } from './words.js';

const WAY = { owner: 'Manual', guard: 'Guard', capacity: 'Capacity' };

// pauses -> [{ way, who, when, why, line }]; line is "Guard pause by engine · Today 09:14 · Why: three runs failed".
export function pauseLines(pauses, now = Date.now()) {
  return (Array.isArray(pauses) ? pauses : []).map(p => {
    const who = String(p?.who ?? '').trim() || 'unknown', why = String(p?.why ?? '').trim(), at = Number.isFinite(p?.at) ? when(p.at, now) : '';
    const head = `${WAY[p?.way] ?? WAY.owner} pause`;
    return { way: p?.way ?? 'owner', who, when: at, why, line: [`${head} by ${who}`, at, why ? `Why: ${why}` : ''].filter(Boolean).join(' · ') };
  });
}

// The lines joined for a tooltip.
export const pauseTitle = (pauses, now) => pauseLines(pauses, now).map(l => l.line).join('\n');

export const pauseListHtml = (pauses, now, esc) => {
  const ls = pauseLines(pauses, now);
  return ls.length ? `<div class="pause-box"><b class="pause-head">${ls.length === 1 ? 'Pause' : 'Pauses'}</b><ul class="pause-by">${ls.map(l => `<li data-way="${esc(l.way)}">${esc(l.line)}</li>`).join('')}</ul></div>` : '';
};
