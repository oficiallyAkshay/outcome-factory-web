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

const ET = { month: 'short', day: 'numeric' };
const etDay = t => new Date(t).toLocaleDateString('en-US', ET);
const etAt = t => new Date(t).toLocaleString('en-US', { ...ET, hour: 'numeric', minute: '2-digit' }).replace(' at ', ', '); // one wording in every browser
// A note and its date. A goal date is a day; a sentence that ends on the word before its date reads on, else a dot parts them.
function noteHtml({ text, at }) {
  if (at == null) return `<span>${esc(text)}</span>`;
  const day = /^Goal date/.test(text) ? etDay(at) : etAt(at);
  return `<span>${esc(text)}${/(since|date|passed|^Met)$/.test(text) ? ' ' : ' \u2022 '}${esc(day)}</span>`;
}
const alertHtml = (a, slot = false) => (a || slot ? `<span class="lx-alert" role="alert" data-key="alert">${esc(a)}</span>` : '');
// The proof pane keeps one line for a message from the check, empty or not, so a failed check moves nothing under it.
const alertSlot = a => alertHtml(a || '', true);

// What the step needs and what it unlocks, one step a row, each with its mark.
const depsHtml = (label, ls) => (ls.length ? `<span class="lc-dl">${label}</span><span class="lc-deps">${ls.map(d => `<span>${markHtml(d)}<span>${esc(d.text)}</span></span>`).join('')}</span>` : '');
function workPane(p, l) {
  // A step with no proof has no Proof tab: where it stands and why it needs none stand over its tickets.
  const top = p.type === 'plain' ? `<span class="lc-sec lx-proof">${answerHtml(p.answer)}<span class="lx-desc"><span class="lc-say">${esc(p.goal)}</span></span></span>` : '';
  const rows = l.cells.map(c => ticketRow({ id: c.id, title: c.title, state: c.c })).join('');
  const deps = p.needs.length || p.unlocks.length ? `<span class="lc-sec lx-deps">${depsHtml('Needs', p.needs)}${depsHtml('Unlocks', p.unlocks)}</span>` : '';
  return `${top}<span class="lc-sec">${rows ? `<span class="lc-tks">${rows}</span>` : '<span class="lc-nx">No tickets yet</span>'}</span>${deps}`;
}
// One order for every kind: the answer, when it was checked, the picture, then the words.
function proofPane(p, pick) {
  if (p.type === 'pick') return pickPanelHtml(pick) || `<span class="lc-sec lx-proof">${answerHtml(p.answer)}${p.pick.at ? `<span class="lx-meta"><span>You picked it ${rel(p.pick.at, 'sago')}</span></span>` : ''}</span>`;
  const chart = chartHtml(p.chart, p.title);
  return `<span class="lc-sec lx-proof"><span class="lx-hero">${answerHtml(p.answer)}${checkButtonHtml(p.act, p.can)}</span>`
    + `${p.mark === 'locked' ? '' : metaHtml(p.meta, p.act)}${alertSlot(p.alert)}${chart ? `<span class="lx-viz" data-key="viz">${chart}</span>` : ''}`
    + `<span class="lx-desc" data-key="desc"><span class="lc-say">${esc(p.goal)}</span>${p.detail ? `<span class="lx-full">${esc(p.detail)}</span>` : ''}</span>`
    + `${p.notes.length ? `<span class="lx-notes" data-key="notes">${p.notes.map(noteHtml).join('')}</span>` : ''}</span>`;
}
const timelinePane = (p, icon) => `${timelineHtml(p.timeline, { node: icon ?? stepMark(p.mark, p.ring), side: checkButtonHtml(p.act, p.can), meta: p.mark === 'locked' ? '' : metaHtml(p.meta, p.act) })}${p.alert ? `<span class="lc-sec">${alertHtml(p.alert)}</span>` : ''}`;

// The tab the panel shows: the one chosen, when the step has it, else the step's first.
export const tabOf = (p, tab) => (p.tabs.some(t => t.id === tab) ? tab : p.first);
// l: a line of the card model. chat: { open, has } of its chat button (ctl/pchat.js). check: its Check now ask (S.pcheck). pick: model/pick.js pickOf, for a step his answer met.
export function stepPanelHtml(l, { check = null, tab = null, pick = null, chat = null } = {}) {
  const p = panelModel(l, { check }), at = tabOf(p, tab), icon = p.type === 'plain' ? markHtml(l) : null;
  const pane = at === 'work' ? workPane(p, l) : at === 'proof' ? proofPane(p, pick) : timelinePane(p, icon);
  // Each tab's content has its own key, so a change of tab draws new nodes and a redraw of one tab keeps them.
  return `${headHtml({ ...p, icon, chat: p.type === 'plain' ? null : chat })}${tabsHtml({ tabs: p.tabs, selected: at, canEdit: p.can.edit })}`
    + `<span class="lc-pane" id="lc-pane" role="tabpanel" aria-labelledby="lc-tab-${at}"><span class="lx-in" data-key="pane-${at}">${pane}</span></span>${editsHtml(p.edits)}`;
}
