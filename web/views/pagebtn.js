import { pagesOf } from '../model/questions.js';
import { esc } from '../ui/html.js';
import { button, card, pill, settingRow } from '../ui/parts.js';
import { PRESS_ROUTE, pressKey } from '../model/pagepress.js';
// Open page: one press opens the question's page in the Mac's default browser (a link out: the app's webview hands it to the system;
// the page holds no engine token). The question and the typed answer stay as they are.
// With the engine's press route (the preview map holds its flag) the control is a button: it asks the engine first, says it is opening,
// and on a reason shows one sentence with Open again. An engine without the route keeps the plain link. data-open-page stays on both.
// The card: one shared card with one row for each page. Its title is the page's title, its sentence the state (ready, opening, opened,
// or the engine's reason), its one control the action. No address and no file name is drawn; the address stays in the control's data.
// Every state draws the same two lines: the title and its action, then one badge with one sentence. The card never changes height.
const BADGE = { ready: ['neutral', 'Ready'], opening: ['warn', 'Opening'], opened: ['', 'Opened'], failed: ['bad', 'Failed'] };
const WORDS = { ready: 'Opens in your browser.', opening: 'Waiting for the page to answer.', opened: 'Check your browser.' };
const line = (state, text) => `${pill(BADGE[state][0], 'role="status"', BADGE[state][1])}<span class="qsay${state === 'failed' ? ' msg-err' : ''}" title="${esc(text)}">${esc(text)}</span>`;
export const pageBtnHtml = (q, api = '', { id = '', preview = {} } = {}) => pagesOf(q, api).map(p => {
  const name = esc(p.title), title = `title="${name}"`;
  if (!id || !preview[PRESS_ROUTE]?.on) return card('qpage', settingRow(p.title, line('ready', WORDS.ready), button('sm acc', `data-open-page href="${esc(p.href)}" target="_blank" rel="noopener" ${title}`, 'Open', { tag: 'a' })));
  const st = preview[pressKey(id, p.href)] ?? {}, at = `data-open-page data-act="pageopen" data-id="${esc(id)}" data-href="${esc(p.href)}" ${title}`;
  const state = st.busy ? 'opening' : st.err ? 'failed' : st.opened ? 'opened' : 'ready';
  const say = line(state, state === 'failed' ? st.err : WORDS[state]);
  const act = state === 'opening' ? button('sm', `${at} disabled aria-busy="true"`, 'Opening…') : state === 'ready' ? button('sm acc', at, 'Open') : button('sm', at, state === 'failed' ? 'Try again' : 'Open again');
  return card(`qpage qpage-${state}`, settingRow(p.title, say, act));
}).join('');
