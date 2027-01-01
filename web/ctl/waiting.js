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
read(); setInterval(read, 30_000);

// A ticket hovered on a pill also lights its cell among the card's lines.
const light = (e, on) => {
  const tk = e.target.closest?.('.oc-wt [data-tk]');
  if (!tk) return;
  for (const c of tk.closest('.oc, .oc-pop')?.querySelectorAll(`.tks [data-tk="${CSS.escape(tk.dataset.tk)}"]`) ?? []) c.classList.toggle('wt-lit', on);
};
document.addEventListener('mouseover', e => light(e, true)); document.addEventListener('mouseout', e => light(e, false));
