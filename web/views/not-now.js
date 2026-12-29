import { esc } from '../ui/html.js';
import { rel } from '../ui/time.js';
import { button, card as stCard, settingRow } from '../ui/parts.js';

// The Not now list (model/not-now.js): a folded row with its count; open, one settings row for each thing: what it is, what was chosen and
// when, and the button that starts it. Empty list: no row at all. Only the page's existing parts: the fold of a question and the settings row.
export const notNowHtml = list => {
  if (!list.length) return '';
  const rows = list.map(e => stCard('', settingRow(e.title, `You chose Not now ${e.at ? rel(e.at, 'day', 'qnnday') : 'earlier'}. Outcome Factory does not ask again.`,
    button('sm', `data-act="notnowopen" data-id="${esc(e.id)}"`, esc(e.start))))).join('');
  return `<details class="qd qnn" data-key="not-now"><summary>Not now <small>${list.length}</small></summary><div class="qnnrows">${rows}</div></details>`;
};
