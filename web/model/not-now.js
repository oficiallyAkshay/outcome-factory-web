// The Not now list: what you put off with Not now (the npm card's row), kept in the page's preview state as `npm:<ticket>` = { later, at }.
// It shows under the open questions of Needs you only while the setting cards.commands is on; it ships off. It adds nothing to the Needs you
// number: that number counts open questions (vm.asks) and never reads this list. Pure: the state and the details come in, the rows go out.
import { openQuestion } from './questions.js';
import { npmRaw } from './npm-card.js';

const KEY = /^npm:(.+)$/;
// One entry for each put-off thing, the newest first: { id, title, at, start } (start: the button that starts it).
export function notNowList(preview = {}, detail = {}, { on = false } = {}) {
  if (!on) return [];
  const out = [];
  for (const [k, v] of Object.entries(preview)) {
    const id = KEY.exec(k)?.[1];
    if (!id || !v?.later) continue;
    const pkg = String(npmRaw(openQuestion(detail[id]?.entries ?? []))?.package ?? '').trim();
    out.push({ id, title: pkg ? `Set up ${pkg} on npm` : `Set up npm for ${id}`, at: Number(v.at) || 0, start: 'Set up npm' });
  }
  return out.sort((a, b) => b.at - a.at);
}
