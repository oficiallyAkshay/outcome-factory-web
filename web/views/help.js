// The keyboard dialog: groups with an icon, each row a label and its keys drawn as key caps. `app` shows the Mac keys.
import { icon } from '../ui/icons.js';
import { esc } from '../ui/html.js';
import { button } from '../ui/parts.js';

const keyCap = k => `<kbd class="cap${k.length > 1 && !/^[⌘⇧⌥↩]+$/.test(k) ? ' wide' : ''}">${esc(k)}</kbd>`;
// A key spec: 'a b' is a sequence of caps, 'a|b' is either one ("or"), 'a-b' is a range.
const caps = spec => spec.split('|').map(alt => (alt.includes('…') ? alt.split('…').map(keyCap).join('<i class="to">to</i>') : alt.split(' ').map(keyCap).join(''))).join('<i class="or">or</i>');
export const HELP_GROUPS = app => [
  ['compass', 'Move around', [['Home, Graph, Learning', '1…3'], ['Needs you', 'q'], ['Next or previous', 'j|k'], ['Open', '↩'], ['Close and go back', 'Esc']]],
  ['target', 'Outcomes and tickets', [['New outcome', app ? '⌘ N' : 'c'], ['Write a note', 'n'], ['Send a note or an answer', '⌘ ↩'], ['Refresh', app ? '⌘ R' : 'r']]],
  ['message-circle-question-mark', 'Questions', [['Pick an option', '1…9'], ['Next or previous question', 'j|k']]],
  ['network', 'Graph', [['Find a ticket or outcome', '/'], ['Go to what needs you', 'n'], ['Fit the graph', '0']]],
  ['lightbulb', 'Learning', [['Keep, retire or change a lesson', 'y|x|e']]],
  ['message-circle-question-mark', 'Proof chat: no other shortcut works while it is open', [['New line', '↩'], ['Move between controls', 'Tab']]],
  ['command', 'This window', [['Keyboard shortcuts', '?'], ['Take the tour', 't'], ...(app ? [['Settings', '⌘ ,']] : [])]],
];
const row = ([l, k]) => `<div class="kr"><span>${esc(l)}</span><span class="ks">${caps(k)}</span></div>`;
const group = ([ico, title, rows]) => `<section class="kg"><h3>${icon(ico)}<span>${esc(title)}</span></h3>${rows.map(row).join('')}</section>`;
export function helpHtml({ app = false } = {}) {
  const close = `<button type="button" class="kx" data-help-close aria-label="Close">${icon('x')}</button>`;
  const tourBtn = button('sm', 'data-tour-start', 'Take the tour <kbd>t</kbd>');
  return `<header class="kh">${icon('keyboard', 18)}<h2 id="help-title">Keyboard shortcuts</h2>${tourBtn}${close}</header>
    <div class="kgs">${HELP_GROUPS(app).map(group).join('')}</div>`;
}
