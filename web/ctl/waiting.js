import { invalidate } from '../core/store.js';
import { setWaiting } from '../model/waiting.js';

let seen = '';
async function read() {
  try {
    const text = await (await fetch(new URL(`../waiting.json?t=${Date.now()}`, import.meta.url))).text();
    if (text === seen) return;
    seen = text; setWaiting(JSON.parse(text).lines); invalidate('all');
  } catch { /* no file yet */ }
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
if (page) { read(); setInterval(read, 30_000); }
for (const [type, on] of [['mouseover', true], ['focusin', true], ['mouseout', false], ['focusout', false]]) if (page) document.addEventListener(type, e => lightPart(e, on));

// A time with data-tip opens a small table of what is known about it, beside the pointer's element.
let tip = null;
const closeTip = () => { tip?.remove(); tip = null; };
const openTip = e => {
  const at = e.target.closest?.('[data-tip]');
  if (!at) return;
  closeTip();
  tip = document.createElement('div');
  tip.className = 'lx-tip';
  tip.setAttribute('role', 'tooltip');
  for (const [k, v] of JSON.parse(at.dataset.tip)) for (const [tag, text] of [['em', k], ['b', v]]) { const el = document.createElement(tag); el.textContent = text; tip.append(el); }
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
