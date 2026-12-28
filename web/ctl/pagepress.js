// Open page: a press asks the engine first. On ok the page opens once in the Mac's default browser and the end of the press is reported;
// on a reason nothing opens and the card shows the sentence with Open again. While the engine works the control takes no second press;
// no answer in 10 seconds is a reason too. An engine with no route (404 or 405) opens the page as the plain link does.
import { S, invalidate } from '../core/store.js';
import { post, noRoute } from '../core/api.js';
import { register } from '../core/dispatch.js';
import { openQuestion } from '../model/questions.js';
import { PRESS_TIMEOUT_MS, PRESS_ROUTE, canPress, pressKey } from '../model/pagepress.js';

const enc = encodeURIComponent;
// One link out, as the plain Open page link does: the app's webview hands a new-tab link to the system browser.
function openSite(href) {
  const a = globalThis.document?.createElement?.('a');
  if (!a) return false;
  Object.assign(a, { href, target: '_blank', rel: 'noopener' }); a.click(); return true;
}
const set = (key, v) => { if (v) S.preview[key] = v; else delete S.preview[key]; invalidate(); };
// The route flag follows the engine's version (ctl/load.js calls this after it reads the version).
export function notePressRoute() { if (canPress(S.engine)) S.preview[PRESS_ROUTE] = { on: true }; else delete S.preview[PRESS_ROUTE]; }

export async function pressPage(id, href, { open = openSite, timeout = PRESS_TIMEOUT_MS } = {}) {
  const key = pressKey(id, href);
  if (S.preview[key]?.busy) return;
  const round = openQuestion(S.detail[id]?.entries ?? [])?.round ?? null;
  set(key, { busy: true });
  let timer;
  const late = new Promise(res => { timer = setTimeout(() => res({ ok: false, reason: 'The page did not answer in 10 seconds.' }), timeout); });
  try {
    const res = await Promise.race([post(`tickets/${enc(id)}/page/press`, { round, url: href }), late]);
    if (res?.ok !== true) return set(key, { err: String(res?.reason || 'The page did not open.') });
    set(key, { opened: true });
    open(href);
    post(`tickets/${enc(id)}/page/press/end`, { press: res.press ?? null, loaded: true }).catch(() => {});
  } catch (err) {
    if (noRoute(err)) { set(key, null); open(href); return; }
    set(key, { err: 'The page did not open: the engine did not answer.' });
  } finally { clearTimeout(timer); }
}
register('pageopen', ({ el }) => pressPage(el.dataset.id, el.dataset.href));
