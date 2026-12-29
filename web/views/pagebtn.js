import { pagesOf } from '../model/questions.js';
import { esc } from '../ui/html.js';
import { button } from '../ui/parts.js';
import { PRESS_ROUTE, pressKey } from '../model/pagepress.js';
// Open page: one press opens the question's page in the Mac's default browser (a link out: the app's webview hands it to the system;
// the page holds no engine token). The question and the typed answer stay as they are.
// With the engine's press route (the preview map holds its flag) the control is a button: it asks the engine first, says it is opening,
// and on a reason shows one sentence with Open again. An engine without the route keeps the plain link. data-open-page stays on both.
export const pageBtnHtml = (q, api = '', { id = '', preview = {} } = {}) => pagesOf(q, api).map(p => {
  const label = /^open\b/i.test(p.title) ? esc(p.title) : `Open ${esc(p.title)}`, title = `title="${esc(p.title)}"`;
  if (!id || !preview[PRESS_ROUTE]?.on) return button('sm', `data-open-page href="${esc(p.href)}" target="_blank" rel="noopener" ${title}`, `${label} ↗`, { tag: 'a' });
  const st = preview[pressKey(id, p.href)] ?? {}, at = `data-open-page data-act="pageopen" data-id="${esc(id)}" data-href="${esc(p.href)}" ${title}`;
  if (st.busy) return button('sm', `${at} disabled aria-busy="true"`, 'Opening…');
  return `${button('sm', at, st.err ? 'Open again ↗' : `${label} ↗`)}${st.err ? `<span class="msg-err" role="status">${esc(st.err)}</span>` : ''}`;
}).join('');
