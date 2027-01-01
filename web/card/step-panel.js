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
  const rows = l.cells.map(c => ticketRow({ id: c.id, title: c.title, state: c.c })).join('');
  const deps = p.needs.length || p.unlocks.length ? `<span class="lc-sec lx-deps">${depsHtml('Needs', p.needs)}${depsHtml('Unlocks', p.unlocks)}</span>` : '';
  return `${top}<span class="lc-sec">${rows ? `<span class="lc-tks">${rows}</span>` : '<span class="lc-nx">No tickets yet</span>'}</span>${deps}`;
}
const clockAt = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const UNIT = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 };
// The first proof check past the last expected time, plus 10 minutes: the rule asked for. The engine does not run it yet.
function reviewAt(card, rows) {
  const times = rows.map(r => r.expected).filter(Number.isFinite), tr = card.spec?.trigger, every = (tr?.every ?? 0) * (UNIT[tr?.unit] ?? 0);
  const last = card.checkIns?.at(-1)?.made;
  if (!times.length || !every || !Number.isFinite(last)) return null;
  const due = Math.max(...times);
  return { at: last + Math.ceil((due - last) / every) * every + 600_000, due, every: tr.every === 1 ? tr.unit.replace(/s$/, '') : `${tr.every} ${tr.unit}` };
}
// The first proof check at or after a time, stepping from the last one by the proof's own frequency.
function checkAfter(card, t) {
  const tr = card.spec?.trigger, every = (tr?.every ?? 0) * (UNIT[tr?.unit] ?? 0), last = card.checkIns?.at(-1)?.made;
  return every && Number.isFinite(last) ? last + Math.max(1, Math.ceil((t - last) / every)) * every : null;
}
const when = t => (new Date(t).toDateString() === new Date().toDateString() ? '' : `${new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, `) + clockAt(t);
// The one answer first: when to look again, and why.
function answerOf(card, rows) {
  if (card.waiting.pending) return ['Being written', 'The first answer for this proof is not in yet.'];
  const times = rows.map(r => r.expected).filter(Number.isFinite), tickets = rows.filter(r => r.ticket).map(r => r.ticket);
  if (times.length) { const due = Math.max(...times), at = checkAfter(card, due) ?? due; return [`Check back ${when(at)}`, `First proof check after the ${when(due)} event.`]; }
  if (tickets.length) return ['No time yet', `It moves after ${tickets.join(', ')} closes.`];
  if (!rows.length) return ['No time yet', 'Nothing is filed or scheduled to move this proof.'];
  if (card.waiting.blocked) return ['No time yet', 'Nothing with a known schedule will move it.'];
  return ['No time yet', 'What it waits on has no known schedule.'];
}
const letter = i => String.fromCharCode(65 + i);
const tagHtml = t => `<i class="lx-tag">${t}</i>`;
// Each part in the list takes the letters of the waiting-on rows that resolve it.
function lettered(chart, card) {
  const rows = card?.waiting?.rows ?? [];
  if (!rows.length || !chart?.items?.length) return chart;
  return { ...chart, items: chart.items.map(i => { const tag = rows.map((r, j) => (r.resolves?.includes(i.name) ? letter(j) : '')).join(''); return tag && i.ok !== true ? { ...i, tag } : i; }) };
}
function waitingHtml(card) {
  const w = card?.waiting;
  if (!w) return '';
  const [head, why] = answerOf(card, w.rows);
  const rows = w.rows.map((r, j) => {
    const right = r.ticket ? `<a class="lx-wt" href="#/ticket/${esc(r.ticket)}" data-oc-go data-tk-link="${esc(r.ticket)}">${cellHtml(r.state ?? 'n', { cls: 'lc-sq' })}${esc(r.ticket)}${r.line ? ` line ${r.line}` : ''}</a>` : Number.isFinite(r.expected) ? when(r.expected) : '';
    const what = r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.what)}</a>` : esc(r.what);
    return `<span class="lx-wr lx-wl"><span>${what}</span><b>${right}</b>${tagHtml(letter(j))}${r.resolves?.length ? `<em>Resolves: ${r.resolves.map(esc).join(', ')}</em>` : ''}</span>`;
  }).join('');
  const rv = reviewAt(card, w.rows);
  const foot = rv ? `<span class="lx-wr lx-wf"><span>Conditional outcome review</span><b>about ${when(rv.at)}</b><em>10 minutes after the first proof check past ${when(rv.due)}. This proof checks every ${esc(rv.every)}. Not run by the engine yet.</em></span>` : '';
  return `<span class="lc-sec lx-waiting" data-key="waiting"><span class="lx-wa"><b>${esc(head)}</b><em>${esc(why)}</em></span>${rows ? `<span class="lx-wh">Waiting on</span>${rows}` : ''}${foot}</span>`;
}
// One order for every kind: the answer, when it was checked, the picture, then the words.
function proofPane(p, pick, card = {}) {
  if (p.type === 'pick') return pickPanelHtml(pick) || `<span class="lc-sec lx-proof">${answerHtml(p.answer)}${p.pick.at ? `<span class="lx-meta"><span>You picked it ${rel(p.pick.at, 'sago')}</span></span>` : ''}</span>`;
  const chart = chartHtml(lettered(p.chart, card), p.title);
  return `<span class="lc-sec lx-proof"><span class="lx-hero">${answerHtml(p.answer)}${checkButtonHtml(p.act, p.can)}</span>`
    + `${p.mark === 'locked' ? '' : metaHtml(p.meta, p.act)}${alertHtml(p.alert)}${chart ? `<span class="lx-viz" data-key="viz">${chart}</span>` : ''}`
    + `<span class="lx-desc" data-key="desc"><span class="lc-say">${esc(p.goal)}</span>${p.detail ? `<span class="lx-full">${esc(p.detail)}</span>` : ''}</span>`
    + `${p.notes.length ? `<span class="lx-notes" data-key="notes">${p.notes.map(noteHtml).join('')}</span>` : ''}</span>`;
}
const timelinePane = (p, icon) => `${timelineHtml(p.timeline, { node: icon ?? stepMark(p.mark, p.ring), side: checkButtonHtml(p.act, p.can), meta: p.mark === 'locked' ? '' : metaHtml(p.meta, p.act) })}${p.alert ? `<span class="lc-sec">${alertHtml(p.alert)}</span>` : ''}`;

// The tab the panel shows: the one chosen, when the step has it, else the step's first.
export const tabOf = (p, tab) => (p.tabs.some(t => t.id === tab) ? tab : p.first);
// l: a line of the card model. chat: { open, has } of its chat button (ctl/pchat.js). check: its Check now ask (S.pcheck). pick: model/pick.js pickOf, for a step his answer met.
export function stepPanelHtml(l, { check = null, tab = null, pick = null, chat = null } = {}) {
  const p = panelModel(l, { check }), at = tabOf(p, tab), icon = p.type === 'plain' ? markHtml(l) : null;
  const pane = at === 'work' ? workPane(p, l) : at === 'proof' ? proofPane(p, pick, l.card) : timelinePane(p, icon);
  // Each tab's content has its own key, so a change of tab draws new nodes and a redraw of one tab keeps them.
  return `${headHtml({ ...p, icon, chat: p.type === 'plain' ? null : chat })}${tabsHtml({ tabs: p.tabs, selected: at, canEdit: p.can.edit })}`
    + `<span class="lc-pane" id="lc-pane" role="tabpanel" aria-labelledby="lc-tab-${at}"><span class="lx-in" data-key="pane-${at}">${at === 'timeline' ? '' : waitingHtml(l.card)}${pane}</span></span>${editsHtml(p.edits)}`;
}
