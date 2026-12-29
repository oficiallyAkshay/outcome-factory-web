import { esc } from '../ui/html.js';
import { npmCardOf } from '../model/npm-card.js';
import { settings } from '../model/owner-settings.js';
import { cellHtml } from '../ui/cells.js';

export const isPhone = () => !!globalThis.matchMedia?.('(max-width: 700px) and (hover: none)').matches;
// The npm setup card (model/npm-card.js): the question's own head (title, text, ticket id), the steps as a row list marked with the ticket cell,
// the commands in the question's fold and command block, and Not now as a settings row. Its buttons live in the answer footer.
// The card for a question, or null: the setting is off, the question has no npm field, or the page put it away (st.off, st.later).
export const npmCard = (a, preview = {}) => npmCardOf(a.q, { on: settings()['cards.npm'] === true, phone: isPhone(), st: preview[`npm:${a.t.id}`] });
const CELL_NAME = { d: 'done', r: 'running', x: 'failed', n: 'not started' };
// A repository or package name stays on one line (it breaks inside only when it is wider than the line), never at its hyphen.
const nameRx = n => esc(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// the mark after a name goes with it, so a full stop never starts a line
const named = (t, names) => {
  const alt = [...new Set(names)].filter(Boolean).sort((a, b) => b.length - a.length).map(nameRx).join('|');
  return alt ? esc(t).replace(new RegExp(`(?:${alt})[.,;:]?`, 'g'), m => `<span class="qname">${m}</span>`) : esc(t);
};
export function npmBodyHtml(a, c, cmds) {
  const word = s => `<span class="vh">${s.word[0].toUpperCase()}${s.word.slice(1)}</span>`;
  const why = s => (s.why ? `<p class="qwhy">${esc(s.why)}</p>` : '');
  const row = s => `<li class="qstep" data-step="${s.word}">${cellHtml(s.letter, { label: CELL_NAME[s.letter] })}<span>${esc(s.label)}</span>${word(s)}${why(s)}</li>`;
  const steps = c.steps.length ? `<ul class="qsteps" aria-label="Steps">${c.steps.map(row).join('')}</ul>` : '';
  const toks = h => h.replace(/<code>([^<]*)<\/code>/g, (m, t) => `<code>${t.split(' ').map(w => `<span class="qtok">${w}</span>`).join(' ')}</code>`); // a word of a command never breaks inside
  cmds = toks(cmds);
  const fold = !c.commands.length ? '' : c.commandsOpen ? cmds : `<details class="qd"><summary>Show the commands</summary>${cmds}</details>`;
  const p = (cls, t) => (t ? `<p class="qtext${cls}">${t}</p>` : '');
  const lead = p('', c.text && named(c.text, c.names).replace(/\n/g, '<br>')) + p(' qaway', c.away && esc(c.away)) + p(' qwhere', c.where && named(c.where, c.names));
  return `${lead}<div class="qnpm" data-npm="${c.id}">${steps}${c.say ? `<p class="f" role="status">${esc(c.say)}</p>` : ''}${fold}</div>`;
}

