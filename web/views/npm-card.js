import { esc } from '../ui/html.js';
import { npmCardOf } from '../model/npm-card.js';
import { settings } from '../model/owner-settings.js';
import { cellHtml } from '../ui/cells.js';
import { button, card as stCard, settingRow } from '../ui/parts.js';

export const isPhone = () => !!globalThis.matchMedia?.('(max-width: 700px) and (hover: none)').matches;
// The npm setup card (model/npm-card.js): the question's own head (title, text, ticket id), the steps as a row list marked with the ticket cell,
// the commands in the question's fold and command block, and Not now as a settings row. Its buttons live in the answer footer.
// The card for a question, or null: the setting is off, the question has no npm field, or the page put it away (st.off, st.later).
export const npmCard = (a, preview = {}) => npmCardOf(a.q, { on: settings()['cards.npm'] === true, phone: isPhone(), st: preview[`npm:${a.t.id}`] });
const CELL_NAME = { d: 'done', r: 'running', x: 'failed', n: 'not started' };
export function npmBodyHtml(a, c, cmds) {
  const steps = c.steps.length ? `<ul class="qsteps" aria-label="Steps">${c.steps.map(s => `<li class="qstep" data-step="${s.word}">${cellHtml(s.letter, { label: CELL_NAME[s.letter] })}<span>${esc(s.label)}</span><span>${s.word[0].toUpperCase()}${s.word.slice(1)}</span></li>`).join('')}</ul>` : '';
  const fold = !c.commands.length ? '' : c.commandsOpen ? cmds : `<details class="qd"><summary>Show the commands</summary>${cmds}</details>`;
  const later = c.later ? stCard('', settingRow('Not now', 'Show this as a plain question, with the commands to copy.', button('sm', `data-act="npmlater" data-id="${esc(a.t.id)}"`, 'Not now'))) : '';
  return `<p class="qtext">${esc(c.text)}</p><p class="qtext qwhere">${esc(c.where)}</p><div class="qnpm" data-npm="${c.id}">${steps}${c.say ? `<p class="f" role="status">${esc(c.say)}</p>` : ''}${fold}${later}</div>`;
}

