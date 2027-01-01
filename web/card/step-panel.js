// The step panel: the one card a hovered or focused Done-when line opens. It draws panelModel (model/step-panel.js): the head, the
// tabs Work, Proof and Timeline, the chosen tab, and the edits last. Pure markup: the same HTML at any clock (an age is a rel() span;
// a date is the reader's own day), so a draw changes nothing that did not change and an open fold stays open.
import { esc } from '../ui/html.js';
import { rel } from '../ui/time.js';
import { markHtml } from '../ui/marks.js';
import { panelModel } from '../model/step-panel.js';
import { headHtml, tabsHtml, stepMark } from './step-head.js';
import { answerHtml, metaHtml, checkButtonHtml } from './step-facts.js';
import { timelineHtml, ticketRow } from './step-timeline.js';
import { editsHtml } from './step-edits.js';
import { chartHtml } from './proof-chart.js';
import { pickPanelHtml } from './pick-panel.js';
import { cellHtml } from '../ui/cells.js';
import { checkBack } from '../model/waiting.js';

const ET = { month: 'short', day: 'numeric' };
const etDay = t => new Date(t).toLocaleDateString('en-US', ET);
const etAt = t => new Date(t).toLocaleString('en-US', { ...ET, hour: 'numeric', minute: '2-digit' });
// A note and its date. A goal date is a day; a sentence that ends on the word before its date reads on, else a dot parts them.
function noteHtml({ text, at }) {
  if (at == null) return `<span>${esc(text)}</span>`;
  const day = /^Goal date/.test(text) ? etDay(at) : etAt(at);
  return `<span>${esc(text)}${/(since|date|passed|^Met)$/.test(text) ? ' ' : ' \u2022 '}${esc(day)}</span>`;
}
const alertHtml = a => (a ? `<span class="lx-alert" role="alert" data-key="alert">${esc(a)}</span>` : '');

// What the step needs and what it unlocks, one step a row, each with its mark.
const depsHtml = (label, ls) => (ls.length ? `<span class="lc-dl">${label}</span><span class="lc-deps">${ls.map(d => `<span>${markHtml(d)}<span>${esc(d.text)}</span></span>`).join('')}</span>` : '');
function workPane(p, l) {
  // A step with no proof has no Proof tab: where it stands and why it needs none stand over its tickets.
  const top = p.type === 'plain' ? `<span class="lc-sec lx-proof">${answerHtml(p.answer)}<span class="lx-desc"><span class="lc-say">${esc(p.goal)}</span></span></span>` : '';
  const rows = l.cells.map(c => ticketRow({ id: c.id, title: c.title, state: c.c, holder: c.holder })).join('');
  const deps = p.needs.length || p.unlocks.length ? `<span class="lc-sec lx-deps">${depsHtml('Needs', p.needs)}${depsHtml('Unlocks', p.unlocks)}</span>` : '';
  return `${top}<span class="lc-sec">${rows ? `<span class="lc-tks">${rows}</span>` : '<span class="lc-nx">No tickets yet</span>'}</span>${deps}`;
}
const CLOCK = '<svg class="lx-clock" viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" role="img" aria-label="Fixed schedule"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
const every = t => (t?.type === 'clock' ? `every ${t.every} ${t.unit}` : null);
// What is known about one time, as label and value pairs: shown when the time is hovered or focused.
const facts = (r, trigger) => [
  ['Runs on', r.runsOn], ['Job', r.job], ['Schedule', r.schedule],
  ['Next', `${r.exact ? '' : 'about '}${stamp(r.expected)}`],
  ['Last run', Number.isFinite(r.lastRun) ? stamp(r.lastRun) : null],
  ['Last result', r.lastError ? `failed, ${r.lastError}` : r.lastOk === true ? 'passed' : r.lastOk === false ? 'failed' : null],
  ['Proof reads', every(trigger)],
].filter(([, v]) => v);
const timeHtml = (r, trigger) => `<span class="lx-when" tabindex="0" data-tip="${esc(JSON.stringify(facts(r, trigger)))}">${r.exact ? `${CLOCK} ${rel(r.expected, 'when')}` : `~${rel(r.expected, 'when')}`}</span>`;
// A fixed time for a hover's table; a time on the page is rel(t, 'when'), which the page's ticker fills.
const stamp = t => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
// The one answer first: when to look again, and why.
function answerOf(card, rows) {
  if (card.waiting.pending) return ['Working out what is left', 'What this proof still waits on shows here in a few minutes.'];
  const back = checkBack(card);
  if (back?.due) return [`Check back ${back.exact ? '' : '~'}${rel(back.at, 'when')}`, `First proof check after ${letter(rows.findIndex(r => r.expected === back.due))}.`];
  return null; // no time to give: the rows below say what it waits on
}
const letter = i => String.fromCharCode(65 + i);
const tagHtml = t => `<i class="lx-tag">${t}</i>`;
// Each part in the list takes the letters of the waiting-on rows that resolve it.
const partId = (l, items, name) => { const i = items.findIndex(x => x.name === name); return i < 0 ? null : `${l.n}.${i + 1}`; };
function lettered(chart, l) {
  const card = l.card, rows = card?.waiting?.rows ?? [];
  if (!rows.length || !chart?.items?.length) return chart;
  return { ...chart, items: chart.items.map(i => { const tag = rows.map((r, j) => (r.resolves?.includes(i.name) ? letter(j) : '')).join(''); return { ...i, no: partId(l, chart.items, i.name), ...(tag && i.ok !== true ? { tag } : {}) }; }) };
}
// What a row waits on, at its right end: the ticket, or the time.
function rightOf(r, card) {
  if (!r.ticket) return Number.isFinite(r.expected) ? timeHtml(r, card.spec?.trigger) : '';
  const cell = cellHtml(r.cell?.c ?? r.state ?? 'n', { cls: 'lc-sq', holder: r.cell?.holder }), line = r.line ? ` line ${r.line}` : '';
  return `<a class="lx-wt" href="#/ticket/${esc(r.ticket)}" data-oc-go data-tk-link="${esc(r.ticket)}">${cell}${esc(r.ticket)}${line}</a>`;
}
function resolved(l, items, name) {
  const no = partId(l, items, name);
  return no ? `<a class="lx-res" tabindex="0" data-part-link="${no}" title="${esc(name)}">${no}</a>` : esc(name);
}
// The answer's own hover: what is known about the time it names.
function tipOf(card, rows) {
  const at = checkBack(card)?.due, r = rows.find(x => x.expected === at);
  return r ? ` tabindex="0" data-tip="${esc(JSON.stringify(facts(r, card.spec?.trigger)))}"` : '';
}
function waitingHtml(l, items) {
  const card = l.card, w = card?.waiting;
  if (!w) return '';
  const answer = answerOf(card, w.rows);
  const rows = w.rows.map((r, j) => {
    const what = r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.what)}</a>` : esc(r.what);
    const res = r.resolves?.length ? `<em>Resolves: ${r.resolves.map(name => resolved(l, items, name)).join(' ')}</em>` : '';
    return `<span class="lx-wr lx-wl">${tagHtml(letter(j))}<span>${what}</span><b>${rightOf(r, card)}</b>${res}</span>`;
  }).join('');
  // The review is listed only when it is the one thing left.
  const check = !w.pending && !w.rows.length ? checkBack(card)?.at : null;
  const review = check ? `<span class="lx-wr"><span>Conditional outcome review</span><b>~${rel(check, 'when')}</b><em>10 minutes after the next proof check. Not run by the engine yet.</em></span>` : '';
  const head = answer ? `<span class="lx-wa"${tipOf(card, w.rows)}><b>${answer[0]}</b><em>${esc(answer[1])}</em></span>` : '';
  return `<span class="lc-sec lx-waiting" data-key="waiting">${head}${rows || review ? `<span class="lx-wh">Waiting on</span>${rows}${review}` : ''}</span>`;
}
// One order for every kind: the answer, when it was checked, the picture, then the words.
function proofPane(p, pick, l) {
  if (p.type === 'pick') return pickPanelHtml(pick) || `<span class="lc-sec lx-proof">${answerHtml(p.answer)}${p.pick.at ? `<span class="lx-meta"><span>You picked it ${rel(p.pick.at, 'sago')}</span></span>` : ''}</span>`;
  const chart = chartHtml(lettered(p.chart, l), p.title);
  return `<span class="lc-sec lx-proof"><span class="lx-hero">${answerHtml(p.answer)}${checkButtonHtml(p.act, p.can)}</span>`
    + `${p.mark === 'locked' ? '' : metaHtml({ ...p.meta, met: p.mark === 'met' && p.answer.num !== 'Met' }, p.act)}${alertHtml(p.alert)}${chart ? `<span class="lx-viz" data-key="viz">${chart}</span>` : ''}`
    + `<span class="lx-desc" data-key="desc"><span class="lc-say">${esc(p.goal)}</span>${p.detail ? `<span class="lx-full">${esc(p.detail)}</span>` : ''}</span>`
    + `${p.notes.length ? `<span class="lx-notes" data-key="notes">${p.notes.map(noteHtml).join('')}</span>` : ''}</span>`;
}
const timelinePane = (p, icon) => `${timelineHtml(p.timeline, { node: icon ?? stepMark(p.mark, p.ring), side: checkButtonHtml(p.act, p.can), meta: p.mark === 'locked' ? '' : metaHtml(p.meta, p.act) })}${p.alert ? `<span class="lc-sec">${alertHtml(p.alert)}</span>` : ''}`;

// The tab the panel shows: the one chosen, when the step has it, else the step's first.
export const tabOf = (p, tab) => (p.tabs.some(t => t.id === tab) ? tab : p.first);
// l: a line of the card model. chat: { open, has } of its chat button (ctl/pchat.js). check: its Check now ask (S.pcheck). pick: model/pick.js pickOf, for a step his answer met.
export function stepPanelHtml(l, { check = null, tab = null, pick = null, chat = null } = {}) {
  const p = panelModel(l, { check }), at = tabOf(p, tab), icon = p.type === 'plain' ? markHtml(l) : null;
  const pane = at === 'work' ? workPane(p, l) : at === 'proof' ? proofPane(p, pick, l) : timelinePane(p, icon);
  // Each tab's content has its own key, so a change of tab draws new nodes and a redraw of one tab keeps them.
  // The waiting rows stand above the tab's own content, and stand in for an answer that only says it is waiting.
  const above = at === 'timeline' ? '' : waitingHtml(l, p.chart?.items ?? []);
  const own = pane; // the chart and the measure always show, under what the step waits on
  return `${headHtml({ ...p, icon, chat: p.type === 'plain' ? null : chat })}${tabsHtml({ tabs: p.tabs, selected: at, canEdit: p.can.edit })}`
    + `<span class="lc-pane" id="lc-pane" role="tabpanel" aria-labelledby="lc-tab-${at}"><span class="lx-in" data-key="pane-${at}">${above}${own}</span></span>${editsHtml(p.edits)}`;
}
