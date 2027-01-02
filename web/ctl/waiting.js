import { optional } from '../core/api.js';
import { invalidate, asleep } from '../core/store.js';
import { setWaiting } from '../model/waiting.js';

// What each proof line that is not met waits on: the engine's GET /api/waiting, read like every other engine route, on its own slow clock
// apart from the full read. An engine older than the route answers 404 once and is not asked again (api.optional): nothing shows.
// A failed read keeps the last rows. Nothing is read while the page is hidden or asleep.
export const WAITING_MS = 30_000;
let seen = '';
export async function readWaiting(doc = globalThis.document) {
  if (doc?.visibilityState === 'hidden' || asleep()) return;
  let got;
  try { got = await optional('waiting', { poll: true }); } catch { return; }
  const lines = got && typeof got.lines === 'object' ? got.lines : null, text = JSON.stringify(lines);
  if (text === seen) return;
  seen = text; setWaiting(lines); invalidate('all');
}

// A ticket hovered on a pill also lights its cell among the card's lines.
const light = (e, on) => {
  const tk = e.target.closest?.('.oc-wt [data-tk]');
  if (!tk) return;
  for (const c of tk.closest('.oc, .oc-pop')?.querySelectorAll(`.tks [data-tk="${CSS.escape(tk.dataset.tk)}"]`) ?? []) c.classList.toggle('wt-lit', on);
};
if (typeof document !== 'undefined') { document.addEventListener('mouseover', e => light(e, true)); document.addEventListener('mouseout', e => light(e, false)); }

// Hovering or focusing a part number under "Waiting on" lights that part in the list.
const lightPart = (e, on) => { const a = e.target.closest?.('[data-part-link]'); if (a) for (const el of document.querySelectorAll(`[data-part="${a.dataset.partLink}"]`)) el.classList.toggle('part-lit', on); };
// Outside a page (a test that loads every controller) there is nothing to read or listen to.
const page = typeof document !== 'undefined';
// Started by app.js after the first read (like the meters): a read at import ran before the demo or the engine setup, so it asked the wrong engine.
export function startWaiting() { readWaiting(); return setInterval(readWaiting, WAITING_MS); }
for (const [type, on] of [['mouseover', true], ['focusin', true], ['mouseout', false], ['focusout', false]]) if (page) document.addEventListener(type, e => lightPart(e, on));

// A time with data-tip opens a small table of what is known about it, beside the pointer's element.
let tip = null;
export const closeTip = () => { tip?.remove(); tip = null; };
// A tip is a table only when it holds a list of [name, value] pairs; any other data-tip is plain words and opens no table.
export const tipRows = text => {
  if (typeof text !== 'string' || text[0] !== '[') return null;
  try { const rows = JSON.parse(text); return Array.isArray(rows) && rows.every(r => Array.isArray(r) && r.length === 2) ? rows : null; } catch { return null; }
};
export const openTip = e => {
  const at = e.target.closest?.('[data-tip]');
  if (!at) return;
  closeTip();
  const rows = tipRows(at.dataset.tip);
  if (!rows) return;
  tip = document.createElement('div');
  tip.className = 'lx-tip';
  tip.setAttribute('role', 'tooltip');
  for (const [k, v] of rows) for (const [tag, text] of [['em', k], ['b', v]]) { const el = document.createElement(tag); el.textContent = text; tip.append(el); }
  document.body.append(tip);
  const r = at.getBoundingClientRect(), t = tip.getBoundingClientRect(), left = r.left - t.width - 10;
  tip.style.left = `${Math.max(8, left > 8 ? left : Math.min(r.right + 10, innerWidth - t.width - 8))}px`;
  tip.style.top = `${Math.max(8, Math.min(r.top - 6, innerHeight - t.height - 8))}px`;
};
const leaveTip = e => { const at = e.target.closest?.('[data-tip]'); if (at && !at.contains(e.relatedTarget)) closeTip(); };
if (page) {
  document.addEventListener('mouseover', openTip);
  document.addEventListener('focusin', openTip);
  document.addEventListener('mouseout', leaveTip);
  document.addEventListener('focusout', leaveTip);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeTip(); });
}
