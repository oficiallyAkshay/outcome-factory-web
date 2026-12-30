// One work stream's slots, the same control on its graph and in Settings > Work streams: the slots in use of its count as cells,
// the count, and, when the factory holds it below that count, why in a few words next to it (its hover says how many it can use), with − and +.
// ss: model/lanes.js streamSlots(). The count takes a typed number too. Both − and + (and Enter in the count) send POST /api/lanes/:id { slots } (ctl/lanes.js), so both places show one number.
import { cellHtml } from '../ui/cells.js';
import { esc } from '../ui/html.js';
import { wsName } from '../model/words.js';
import { toolButton } from '../ui/parts.js';

const MAXC = 10;
// A cell in use is the running cell, a free one an empty well, and one the factory holds back a dashed well (the words by the count say why).
const cell = (ss, i) => cellHtml(i < Math.min(ss.used, ss.slots) ? 'r' : 'n', { cls: i < ss.can ? '' : 'held', holder: i < ss.used ? ss.holders?.[i] ?? null : null });
// The cells alone: the work stream dropdown shows them on each row; with a label they are one named image.
export const slotCellsHtml = (ss, cls = 'lcells', label = null, max = MAXC) => (ss?.slots > 0
  ? `<span class="cells ${cls}"${label ? ` role="img" aria-label="${esc(label)}" title="${esc(label)}"` : ' aria-hidden="true"'}>${Array.from({ length: Math.min(ss.slots, max) }, (_, i) => cell(ss, i)).join('')}${ss.slots > max ? `<em>+${ss.slots - max}</em>` : ''}</span>` : '');
// The saving mark keeps its place when idle (hidden, never removed), and a save disables no button: a click moves no control
//. A second click while one saves is dropped by the write itself (ctl/lanes.js slotsWrite, ctl/setup.js setupWrite).
export const holdMark = busy => `<span class="st-busy${busy ? '' : ' idle'}" aria-hidden="true"></span>`;
// A count that takes a typed number: Enter saves it (ctl/lanes.js lslotin, ctl/setup.js slotkey and cellkey), in the stepper's range.
export const countInput = (act, n, label, { lo, hi, busy = false, cls = 'st-num' } = {}) => `<input class="${cls}" type="text" inputmode="numeric" role="spinbutton" tabindex="0" data-act="${esc(act)}" value="${esc(n)}" aria-label="${esc(label)}" aria-valuenow="${esc(n)}" aria-valuemin="${esc(lo)}" aria-valuemax="${esc(hi)}"${busy ? ' aria-busy="true"' : ''} maxlength="4" autocomplete="off" spellcheck="false">`;
export function slotStepHtml(ss, pending = {}) {
  if (!ss) return '';
  const busy = !!pending[`slot:${ss.id}`], name = wsName(ss.id);
  const cells = slotCellsHtml(ss);
  const btn = (n, sign, label, ok) => `${toolButton('slstep', `data-act="lslot:${esc(ss.id)}:${n}" aria-label="${label}"${ok ? '' : ' disabled'}`, `${sign}`)}`;
  const count = countInput(`lslotin:${ss.id}`, ss.slots, `Slots of ${name}`, { lo: 0, hi: ss.max, busy, cls: 'slin' });
  return `<span class="slots" role="group" aria-label="${esc(`Slots of ${name}`)}" title="${esc(ss.held || `${ss.used} of ${name}'s ${ss.slots} slots in use`)}">`
    + `${cells}<span class="slnum">${esc(`${ss.used} of `)}${count}${esc(' slots')}</span>${ss.note ? `<span class="slwhy">· ${esc(ss.note)}</span>` : ''}`
    + `${btn(ss.slots - 1, '−', 'One fewer slot', ss.slots > 0)}${btn(ss.slots + 1, '+', 'One more slot', ss.slots < ss.max)}${holdMark(busy)}</span>`;
}
// − and + alone, on the work stream's title card (views/graph-chrome.js): at the card's right edge, so a new cell never moves them.
export function slotBtnsHtml(ss, pending = {}) {
  if (!ss) return '';
  const busy = pending[`slot:${ss.id}`] ? ' aria-busy="true"' : '';
  const btn = (n, sign, label, ok) => toolButton('slstep', `data-act="lslot:${esc(ss.id)}:${n}" aria-label="${esc(`${label} for ${wsName(ss.id)}`)}"${busy}${ok ? '' : ' disabled'}`, sign);
  return `${btn(ss.slots - 1, '−', 'One fewer slot', ss.slots > 0)}${btn(ss.slots + 1, '+', 'One more slot', ss.slots < ss.max)}`;
}
