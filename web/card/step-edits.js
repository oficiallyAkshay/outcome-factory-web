// The log of changes to a proof's rule: the last and quietest block of the step panel. Closed it is one line. Pure markup from the
// engine's edits ({ by, at, changes: [{ field, from, to }] }). A date is Eastern, so it is the same at any clock.
import { esc } from '../ui/html.js';
import { shareIcon } from '../ui/icons.js';
import { loosens, toEastern } from '../model/proof-edit.js';
import { plural, cap } from '../model/words.js';

const etAt = t => new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const WHO = { owner: 'You', 'proof-tune': 'Proof tuner', 'proof-questions': 'Proof writer' };
const who = by => WHO[by] ?? (/filing-session$/.test(by) ? 'Filing session' : cap(String(by).replace(/-/g, ' ')));

// A daily or weekly time is the engine's UTC HH:MM, said in Eastern; `at` (the edit's time) picks summer or winter time.
function every(t, at) {
  if (!t) return 'never';
  if (t.every) return `every ${t.every} ${t.every === 1 ? t.unit.replace(/s$/, '') : t.unit}`;
  if (!t.at) return `on ${t.event ?? 'an event'}`;
  const e = toEastern(t.at, t.day ? cap(t.day.toLowerCase()) : null, at), [h, m] = e.at.split(':').map(Number);
  return `${e.day ? `every ${e.day}` : 'daily'} at ${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
const CMP = { '>=': 'at least ', '<=': 'at most ', '>': 'more than ', '<': 'under ', '!=': 'not ' };
const goal = t => (t === 'yes' ? 'yes or no' : t == null ? 'not set' : `${CMP[t.comparison] ?? ''}${t.number}${t.unit && t.unit !== 'count' ? ` ${t.unit}` : ''}`);
const place = v => (v == null ? 'not set' : v === 'engine Mac' ? 'the engine Mac' : String(v));
const sourceText = s => s?.read ?? s?.question ?? s?.text ?? s?.query ?? 'a new source';

// The order inside one edit: the goal, then how it is read, then how often, then where.
const RANK = { target: 0, source: 1, trigger: 2, window: 3, readOn: 4 };
const SAY = {
  target: ['Goal is now', goal], trigger: ['Checked', every], readOn: ['Read on', place],
  window: ['Counts over', v => (v ? `${v.count} ${v.unit}` : 'all time')],
};
// An edit that loosened the target or the window says so when it was the owner's own.
const side = (e, k) => Object.fromEntries((e.changes ?? []).map(c => [c.field, c[k]]));
const loosened = e => (e.by === 'owner' ? loosens(side(e, 'from'), side(e, 'to')) : {});

function change(c, e) {
  if (c.field === 'source') return `<span class="lx-ech lx-src">${c.to?.type === 'judged-text' ? 'Asks' : 'Reads'} <b>${esc(sourceText(c.to))}</b></span>`;
  // The same window with another reason changes only why.
  if (c.field === 'window' && c.from && c.to && c.from.count === c.to.count && c.from.unit === c.to.unit) return `<span class="lx-ech">Why ${esc(SAY.window[1](c.to))} <b>${esc(c.to.reason)}</b></span>`;
  const [words, say] = SAY[c.field] ?? [cap(c.field), String];
  return `<span class="lx-ech">${esc(words)} <b>${esc(say(c.to, e.at))}</b> <span class="lx-was">Was ${esc(say(c.from, e.at))}</span>${loosened(e)[c.field] ? ' <span class="lx-loose">Looser</span>' : ''}</span>`;
}

const fold = (cls, k, label, body) => `<details class="${cls}" data-k="${esc(k)}" data-keep-open><summary>${label}${shareIcon('right', 12)}</summary>${body}</details>`;
function entry(e) {
  const all = [...(e.changes ?? [])].sort((a, b) => (RANK[a.field] ?? 9) - (RANK[b.field] ?? 9));
  const shown = all.length > 2 ? 2 : all.length, rest = all.slice(shown), say = c => change(c, e);
  return `<span class="lx-ed"><span class="lx-when2">${esc(who(e.by))} • ${esc(etAt(e.at))}</span>${all.slice(0, shown).map(say).join('')}${rest.length ? fold('lx-more', `edits-more:${e.at}`, `${rest.length} more`, rest.map(say).join('')) : ''}</span>`;
}

export function editsHtml(edits) {
  if (!edits?.length) return '';
  const all = [...edits].sort((a, b) => b.at - a.at), older = all.slice(3);
  return `<span class="lc-sec lx-edwrap" data-key="edits"><details class="lx-edits" data-k="edits" data-keep-open>`
    + `<summary><span>Edits ${all.length}</span><span class="lx-last">Last ${esc(etAt(all[0].at))}</span>${shareIcon('right', 12)}</summary>`
    + `<span class="lx-eds">${all.slice(0, 3).map(entry).join('')}${older.length ? fold('lx-older2', 'edits-older', plural(older.length, 'earlier edit'), `<span class="lx-eds">${older.map(entry).join('')}</span>`) : ''}</span></details></span>`;
}
