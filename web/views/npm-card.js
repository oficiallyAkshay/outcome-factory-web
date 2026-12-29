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
// The package and repository names never break at a hyphen: each is wrapped to stay whole.
const keep = (c, t) => { const names = [c.pkg, c.repo].filter(Boolean).sort((x, y) => y.length - x.length).map(n => esc(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')); return names.length ? esc(t).replace(new RegExp(names.join('|'), 'g'), m => `<span class="nb">${m}</span>`) : esc(t); };
export function npmBodyHtml(a, c, cmds) {
  const row = s => `<li class="qstep" data-step="${s.word}">${cellHtml(s.letter, { label: CELL_NAME[s.letter] })}<span>${esc(s.label)}${s.reason ? ` <small>${esc(s.reason)}</small>` : ''}</span><span>${s.word[0].toUpperCase()}${s.word.slice(1)}</span></li>`;
  const steps = c.steps.length ? `<ul class="qsteps" aria-label="Steps">${c.steps.map(row).join('')}</ul>` : '';
  const fold = !c.commands.length ? '' : c.commandsOpen ? cmds : `<details class="qd"><summary>Show the commands</summary>${cmds}</details>`;
  const later = c.later ? stCard('', settingRow('Not now', 'Show this as a plain question, with the commands to copy.', button('sm', `data-act="npmlater" data-id="${esc(a.t.id)}"`, 'Not now'))) : '';
  return `<p class="qtext">${keep(c, c.text)}</p><p class="qtext qwhere">${keep(c, c.where)}</p><div class="qnpm" data-npm="${c.id}">${steps}${c.say ? `<p class="f" role="status">${esc(c.say)}</p>` : ''}${fold}${later}</div>`;
}

