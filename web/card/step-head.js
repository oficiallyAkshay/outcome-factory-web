// The head of the step panel: the fingerprint and the step's title, then the tabs Work, Proof and Timeline, each with a sub line.
// Pure markup from model/step-panel.js (panelModel): the same HTML at any clock. The panes under the tabs are the panel's own.
import { esc } from '../ui/html.js';
import { markHtml } from '../ui/marks.js';
import { shareIcon } from '../ui/icons.js';

// The fingerprint, with the golden ring of running work while a check reads it (ui/marks.js). `icon`: a step with no proof wears its own mark.
export const stepMark = (mark, ring = null) => markHtml({ proof: mark }, ring);

// The Chat button at the head's top right: amber while the chat is open, lines in its bubble when a chat exists, no count.
export const chatButtonHtml = ({ open = false, has = false, act = 'pchat:toggle', id = '' }) => {
  const own = id ? ` data-id="${esc(id)}"` : '';
  return `<button type="button" class="lc-chatb${open ? ' on' : ''}" data-act="${act}"${own} aria-pressed="${open}" aria-label="Chat" title="Chat">${shareIcon(has ? 'chat-lines' : 'chat', 14)}<span>Chat</span></button>`;
};
export const headHtml = ({ mark, ring = null, title, icon = null, n = null, chat = null }) => {
  const num = n != null ? `<span class="lc-n">Proof ${esc(n)}</span>` : '';
  return `<span class="lc-h${chat ? ' lc-hc' : ''}">${icon ?? stepMark(mark, ring)}<span>${num}<b>${esc(title)}</b></span>${chat ? chatButtonHtml(chat) : ''}</span>`;
};

// Edit belongs to the proof: an icon button on the Proof tab, seen while the pointer or the keyboard is on that tab.
const EDIT = `<button type="button" class="lx-editb" data-act="pedit:open" aria-label="Edit proof" title="Edit proof">${shareIcon('pen', 14)}</button>`;
// A sub line is words, or words and a day: { text: 'Since', at }. The day is Eastern, so it is the same at any clock.
const etDay = t => new Date(t).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' });
const subHtml = s => (typeof s === 'string' ? esc(s) : `${esc(s.text)} ${esc(etDay(s.at))}`);
// data-tab is what a press and the arrow keys read (card/hover.js).
// disabled: the proof editor shows the tabs and takes no press on them.
export function tabsHtml({ tabs, selected, canEdit = false, disabled = false }) {
  const tab = ({ id, label, sub }) => {
    const on = id === selected;
    const attrs = `id="lc-tab-${id}" data-tab="${id}" aria-selected="${on}" aria-controls="lc-pane" tabindex="${on ? 0 : -1}"${disabled ? ' disabled' : ''}`;
    const button = `<button type="button" role="tab" class="lc-sg${on ? ' sel' : ''}" ${attrs}><b>${esc(label)}</b>${subHtml(sub)}</button>`;
    return `<span class="lx-tabw" role="presentation">${button}${canEdit && id === 'proof' ? EDIT : ''}</span>`;
  };
  return `<span class="lc-trk lx-tabs" role="tablist" aria-label="Parts of this step" style="grid-template-columns:repeat(${tabs.length},minmax(0,1fr))">${tabs.map(tab).join('')}</span>`;
}
