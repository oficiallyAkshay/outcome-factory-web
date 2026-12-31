// The parts of the step panel's charts that are plain markup (web/card/proof-chart.js puts them in the host and draws the line): the words
// of a reading, the cells of a streak or a yes or no, the bars of a share or a change, and the named items of a list.
import { esc } from '../ui/html.js';

export const etDay = t => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
export const etTime = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const etAt = t => `${etDay(t)}, ${etTime(t)}`;
const SHORT = { seconds: 's', minutes: 'min', hours: 'h', days: 'd' };
const three = n => Number(n.toPrecision(3));
// A value with its unit: the engine's units are shortened, any other word ("files left") follows the number.
export function amount(v, unit) {
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (unit === 'bytes') { const [d, u] = [[1024 ** 3, 'GB'], [1024 ** 2, 'MB'], [1024, 'KB']].find(([d]) => Math.abs(v) >= d) ?? [1, 'B']; return `${three(v / d)} ${u}`; }
  if (unit === 'percent' || unit === '%') return `${v}%`;
  if (unit === 'dollars') return `$${v}`;
  if (!unit || unit === 'count') return `${v}`;
  return `${v} ${SHORT[unit] ?? unit}`;
}
export const LINES = ['fall', 'climb', 'limit'];
export const sorted = c => [...(c.points ?? [])].sort((a, b) => a.t - b.t);
export const skipped = p => p.kind === 'skipped' || p.kind === 'skip';
export const unread = p => p.kind === 'unread' || p.kind === 'un';
export const valued = p => !skipped(p) && !unread(p) && p.v != null;
// A streak or a list with no items is its number over time: names are never invented.
export const formOf = c => (!['streak', 'list'].includes(c.form) || c.items?.length ? c.form : /^>/.test(c.goal?.comparison ?? '') ? 'climb' : c.goal?.number > 0 ? 'limit' : 'fall');
export const cellForm = f => f === 'streak' || f === 'yesno';
// A reading past a limit failed, whether or not work is on the way: the limit is the line it must stay under (or over).
export const failed = (p, form) => valued(p) && (p.kind === 'miss' || p.kind === 'no' || (p.ok === false && (cellForm(form) || form === 'limit')));
export function words(c, p) {
  const form = formOf(c);
  if (!valued(p)) return [skipped(p) ? 'Skipped' : 'Unread', etAt(p.t), p.reason || 'no reason given'].join(' \u2022 ');
  const result = failed(p, form) ? 'Failed' : cellForm(form) && p.ok ? 'Passed' : '';
  return [form === 'yesno' ? amount(!!p.v) : amount(p.v, c.unit ?? c.goal?.unit), etAt(p.t), result, p.manual ? 'You asked' : ''].filter(Boolean).join(' \u2022 ');
}
export const axis = (a, b, pad = '') => `<span class="lx-axis"${pad}><span class="lx-ends"><span>${esc(a)}</span><span>${esc(b)}</span></span></span>`;
export const noteHtml = s => `<span class="lx-note">${esc(s)}</span>`;
export const TIP = '<span class="lx-ct2" aria-live="polite"></span>';
const plotBox = inner => `<span class="pc-plot">${inner}${TIP}</span>`;
// What a chart must say in words: a cut list of readings, and (where no mark shows it) a newest reading that was not read.
export function notes(c, ps, form) {
  const out = [], last = ps.at(-1);
  if (c.cutSince != null) out.push('Earlier readings are not shown');
  if (LINES.includes(form) && ps.length === 1) out.push('One reading so far');
  if ((form === 'streak' || form === 'list' || (LINES.includes(form) && c.items?.length)) && c.itemsCut > 0) out.push(`${c.itemsCut} more not shown`);
  if (!LINES.includes(form) && form !== 'yesno' && last && !valued(last)) out.push(`Newest reading: ${words(c, last)}`);
  return out;
}

// ---- a climb far from its goal ---------------------------------------------------------------------------------------------
// The scale is even until the highest reading would sit under LIFT of the way to the goal (2 of 50 is a line on the floor). Then it
// bends just enough to hold that reading at LIFT: the goal stays at the top, zero at the bottom, and a higher reading is still higher.
const LIFT = .2;
export function climbScale(vals, goal) {
  const top = Math.max(...vals.map(p => +p.v));
  if (!(goal > 0) || !(top > 0) || top >= goal * LIFT || vals.some(p => +p.v < 0)) return {};
  return { type: 'pow', exponent: Math.log(LIFT) / Math.log(top / goal) };
}
// A count starts at nothing, so one that reads the same at every check is drawn up from zero, never as a flat line beside a number
// that is not zero. Not a measure (a time, a share, money, a size), which has no such start, and not a list with earlier readings cut.
const MEASURES = ['seconds', 'minutes', 'hours', 'days', 'percent', '%', 'dollars', 'bytes'];
export const risesFromZero = (c, vals) => vals.length > 1 && c.cutSince == null && !MEASURES.includes(c.unit ?? c.goal?.unit)
  && +vals[0].v > 0 && vals.every(p => +p.v === +vals[0].v);

// ---- cells ------------------------------------------------------------------------------------------------------------------
const CELLS = 35, MANUAL = 3;
// A manual reading (Check now) answers a press and never counts: at most MANUAL of the newest take a cell, so many presses never push the counted ones out.
export const capManual = ps => ps.filter((p, i) => !(p.manual && ps.slice(i + 1).filter(q => q.manual).length >= MANUAL));
const stateOf = p => (valued(p) ? (p.ok === false || p.kind === 'miss' || p.kind === 'no' ? 'miss' : 'ok') : 'gap');
// A streak: a cell an item, oldest first, then a cell for each pass a number target still needs. A yes or no: a cell a reading. The
// passes since the last failure are the run that counts now.
export function cellsOf(c, ps) {
  const streak = formOf(c) === 'streak';
  const past = streak ? c.items.map(i => ({ state: i.ok ? 'ok' : 'miss', mark: '', say: `${i.name} \u2022 ${i.ok ? 'Passed' : 'Failed'}`, end: i.name }))
    : capManual(ps).map(p => ({ state: stateOf(p), mark: unread(p) ? '?' : '', say: words(c, p), at: p.t }));
  let run = 0;
  for (let i = past.length - 1; i >= 0 && past[i].state !== 'miss'; i--) if (past[i].state === 'ok') { past[i].cur = true; run++; }
  const need = streak && c.goal?.unit != null ? Math.max(0, c.goal.number - run) : 0;
  const shown = past.slice(-Math.max(14, CELLS - need)), more = Math.max(0, need - Math.max(0, CELLS - shown.length));
  const to = Array.from({ length: need - more }, (_, i) => ({ state: 'none', mark: '', say: `Pass ${run + i + 1} \u2022 Not yet`, end: `Pass ${run + i + 1}`, future: true }));
  return { cells: [...shown, ...to], cut: past.length - shown.length, more };
}
export function cellsHtml(c, ps) {
  const { cells, cut, more } = cellsOf(c, ps);
  if (!cells.length) return '';
  const ats = cells.filter(x => x.at != null), sameDay = ats.length && etDay(ats[0].at) === etDay(ats.at(-1).at);
  const end = x => (x.at == null ? x.end : sameDay ? etTime(x.at) : etDay(x.at));
  const row = cells.map(x => `<i class="${x.state}${x.cur ? ' cur' : ''}" data-say="${esc(x.say)}">${x.mark}</i>`).join('');
  return `${plotBox(`<span class="lx-days">${row}</span>`)}${axis(end(cells[0]), cells.length > 1 ? end(cells.at(-1)) : '')}`
    + (cut ? noteHtml(formOf(c) === 'streak' ? `${cut} earlier not shown` : 'Earlier readings are not shown') : '') + (more ? noteHtml(`${more} more to go`) : '');
}

// ---- bars and the list ------------------------------------------------------------------------------------------------------
const pct = (v, max) => Number(Math.max(0, Math.min(100, (v / max) * 100)).toFixed(2));
const goalName = c => (/^</.test(c.goal?.comparison ?? '') && c.goal.number > 0 ? 'Limit' : 'Goal');
const bar = (v, max, goal, bad) => `<span class="lx-bar${bad ? ' miss' : ''}"><i style="width:${pct(v, max)}%"></i>${goal == null ? '' : `<b style="left:${pct(goal, max)}%"></b>`}</span>`;
export function shareHtml(c, ps) {
  const last = ps.filter(valued).at(-1); if (!last) return '';
  const g = c.goal?.number;
  return `${plotBox(bar(+last.v, 100, g, failed(last, 'share')))}${axis('0%', g == null ? '100%' : `${goalName(c)} ${g}%`)}`;
}
export function changeHtml(c, ps) {
  const last = ps.filter(valued).at(-1); if (!last) return '';
  const unit = c.unit ?? c.goal?.unit, was = c.baseline, g = c.goal?.number, max = Math.max(+last.v, +(was?.value ?? 0), g ?? 0) || 1;
  const row = (v, name, cls, bad) => `<span class="lx-dl ${cls}"><span>${name}</span>${bar(v, max, g, bad)}<span>${esc(amount(v, unit))}</span></span>`;
  const rows = (was ? row(+was.value, was.beforeWork ? 'Before' : 'First check', 'was') : '') + row(+last.v, 'Now', 'now', failed(last, 'change'));
  const at = g == null ? 0 : pct(g, max);
  return plotBox(`<span class="lx-duel">${rows}${g == null ? '' : `<span class="lx-dg"><span style="left:${at}%;transform:translateX(-${at}%)">${esc(`Goal ${amount(g, c.goal.unit ?? unit)}`)}</span></span>`}</span>`);
}
const WORD = { ok: 'Passed', miss: 'Failed', wait: 'Not checked yet' };
const SIGN = { ok: '<circle class="bg" cx="8" cy="8" r="7"/><path d="M4.8 8.2l2.2 2.2 4.2-4.6"/>', miss: '<circle class="bg" cx="8" cy="8" r="7"/><path d="M5.5 5.5l5 5m0-5l-5 5"/>', wait: '<circle class="bg" cx="8" cy="8" r="6.25"/>' };
function stepsHtml(c) {
  const item = i => {
    const s = i.ok === true ? 'ok' : i.ok === false ? 'miss' : 'wait';
    const name = /^https?:\/\//i.test(i.url ?? '') ? `<a href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">${esc(i.name)}</a>` : `<span>${esc(i.name)}</span>`;
    return `<span class="lx-it ${s}" role="listitem"><svg viewBox="0 0 16 16" width="16" height="16" role="img" aria-label="${WORD[s]}">${SIGN[s]}</svg>${name}</span>`;
  };
  return `<span class="lx-steps" role="list">${c.items.map(item).join('')}</span>`;
}
// The named items: a list's whole picture, or the rows under a line's chart and its time axis.
export const listHtml = c => plotBox(stepsHtml(c));
export const rowsHtml = c => (c.items?.length ? `<span class="pc-rows">${stepsHtml(c)}</span>` : '');
