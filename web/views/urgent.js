// The urgent-fix looks: the fast lane on Home, the slot meter in the bar and its list, and the words the
// dimmed streams and the card mark share. Pure: the model's answer (model/urgent.js urgentFixes) in, markup out; no list of its own.
import { esc } from '../ui/html.js';
import { BOLT, urgentMarkHtml } from '../ui/urgent-mark.js';
export { BOLT, urgentMarkHtml };
import { rel } from '../ui/time.js';
import { makeHash } from '../model/route.js';
import { wsName } from '../model/words.js';
import { fixesWord, ticketsWord } from '../model/urgent.js';

const plain = t => String(t ?? '').replace(/\s*\[[^\]]*\]\s*$/, '');
const link = id => makeHash({ view: 'ticket', ticket: id });

// When the rest resumes: a clock time while a fix still waits for a slot, else as the running fixes finish.
export const resumes = u => (u.ready ? `The rest resumes about ${rel(u.resumeMs, 'eta')}` : 'The rest resumes as they finish');
export const waitLine = u => (u.pushedBack ? `${ticketsWord(u.pushedBack)} ${u.pushedBack === 1 ? 'waits' : 'wait'}` : 'Nothing waits');

// B. The fast lane: one Urgent fixes row above the work streams on Home, one line for each fix.
export function laneHtml(u) {
  return `<div class="hrow ug-lane" role="group" aria-label="${esc(fixesWord(u.count))}"><div class="ug-hd"><span class="ug-run" aria-hidden="true"></span>${BOLT(16)}<span class="ug-nm">Urgent fixes</span><span class="ug-sp"></span>
    <span class="ug-o">${u.count} ${u.count === 1 ? 'runs' : 'run'} first · ${esc(waitLine(u))}</span><span class="ug-eta">${resumes(u)}</span></div>
    ${u.fixes.map(f => `<a class="ug-fx" href="${esc(link(f.id))}"><span class="ug-id">${esc(f.id)}</span><span class="ug-t">${esc(plain(f.title))}</span><span class="ug-s">${esc(wsName(f.stream))}</span><span class="ug-j">${f.stage === 'running' ? 'running now' : f.jumped.length ? `went ahead of ${ticketsWord(f.jumped.length)}` : 'starts next'}</span></a>`).join('')}</div>`;
}

// D. A stream with an urgent fix says how many; the others dim, and the row above says when they resume. The row's questions stay in full strength.
export const hotChip = (u, id) => { const k = u.fixes.filter(f => f.stream === id).length; return `<span class="ug-hchip" title="${fixesWord(k)} first" aria-label="${fixesWord(k)} first">${BOLT(12)}${k}</span>`; };

// E. The bar's slot meter: a cell for each slot, the ones on urgent fixes filled in the accent, the other running ones plain; a click opens the list.
export function meterHtml(u, open) {
  const total = Math.max(u.slots.total ?? 0, u.running, 1), used = Math.max(u.slots.used, u.running);
  const cells = Array.from({ length: Math.min(total, 10) }, (_, i) => `<i class="ug-cell${i < u.running ? ' on' : i < used ? ' use' : ''}"></i>`).join('');
  const label = `${fixesWord(u.count)} ${u.count === 1 ? 'runs' : 'run'} first: ${u.running} of ${total} ${total === 1 ? 'slot' : 'slots'} on urgent fixes`;
  return `<button type="button" class="ug-meter" id="ug-btn" data-act="ugopen" aria-haspopup="true" aria-expanded="${open ? 'true' : 'false'}" aria-label="${esc(label)}" title="${esc(label)}">${BOLT(12)}<span class="ug-cells" aria-hidden="true">${cells}</span><span class="ug-n">${u.count}</span></button>`;
}
// The list the meter opens: each fix, what waits, when the rest resumes. It sits under the bar on every view.
export function popHtml(u) {
  return `<div class="ug-pop" id="ug-pop" role="dialog" aria-label="${esc(fixesWord(u.count))}"><h4>${BOLT(13)}${esc(fixesWord(u.count))} ${u.count === 1 ? 'runs' : 'run'} first</h4>
    ${u.fixes.map(f => `<a class="ug-r" href="${esc(link(f.id))}"><span class="ug-id">${esc(f.id)}</span><span class="ug-t">${esc(plain(f.title))}</span></a>`).join('')}
    <div class="ug-f">${esc(waitLine(u))}. ${resumes(u)}.</div></div>`;
}

