// A question's chat: the Chat button in the question's header opens the one chat panel (chatpanel.js) joined to the question's box, in the
// graph and on the Needs page (over the box in a narrow window). While it is open the answer is locked: the views draw the options as
// plain text and "Close the chat to answer" in place of the tools, every key but Tab stops at the window, and a capture guard stops any
// click, submit, paste or drop on the answer. The pick and the note live in the page's state, so they are as they were when the chat closes.
// The state is S.qchat: { id, from }. The start and the end of each press reach the engine through the question's contract.
import { S, invalidate } from '../core/store.js';
import { register } from '../core/dispatch.js';
import { mountPanel } from '../chatpanel.js';
import { placeChat, swallows } from '../model/pchat.js';
import { head } from './pchat.js';
import { offerSpot } from './spot.js';
import { focusAfterPaint } from '../core/mount.js';

const root = () => document.getElementById('qchat');
let off = null;
const buttonOf = id => [...document.querySelectorAll('[data-act="qchat:toggle"]')].find(b => b.dataset.id === id) ?? null;
const boxOf = id => buttonOf(id)?.closest('.qnode, .pane') ?? null;

function place() {
  const c = S.qchat; if (!c) return;
  const el = root(), box = boxOf(c.id);
  if (!el || !box) return closeChat({ focus: false }); // the question left the page
  const r = box.getBoundingClientRect(), p = placeChat(r, { width: window.innerWidth || 1440, height: window.innerHeight || 900 });
  el.dataset.mode = p.mode; box.inert = false;
  Object.assign(el.style, { left: `${p.left}px`, top: `${p.top}px`, width: `${p.width}px`, height: `${p.height}px` });
  el.style.setProperty('--pc-hh', `${box.querySelector('.dq .id')?.offsetHeight ?? 0}px`);
}
export function openChat(id) {
  if (S.qchat || !id) return false;
  S.qchat = { id, from: document.activeElement ?? null };
  const el = document.createElement('aside'); el.id = 'qchat'; el.className = 'oc-chatp'; el.setAttribute('role', 'complementary'); el.setAttribute('aria-label', 'Chat about this question');
  el.innerHTML = `${head(id, 'qchat:close')}<div class="pc-body" data-pc-body></div>`;
  el.popover = 'manual'; document.body.append(el); try { el.showPopover(); } catch { /* a browser without popovers keeps the fixed place the style gives it */ }
  off = mountPanel(el.querySelector('[data-pc-body]'), 'question', id);
  invalidate(); // the answer is drawn locked
  requestAnimationFrame(() => { place(); root()?.querySelector('[data-cp-text]')?.focus(); });
  place();
  return true;
}
export function closeChat({ focus = true } = {}) {
  const c = S.qchat; if (!c) return;
  off?.(); off = null; root()?.remove(); S.qchat = null;
  invalidate(); // the answer is drawn open again, with the pick and the note as they were
  if (focus) requestAnimationFrame(() => (buttonOf(c.id) ?? (c.from?.isConnected ? c.from : null))?.focus?.());
}
register('qchat', ({ e, arg, el }) => {
  e.preventDefault();
  if (arg === 'close') return closeChat();
  if (arg.startsWith('note:')) { // Add note while the chat is open: the chat closes, the note opens (with a spot offered on a picture)
    const id = arg.slice(5); closeChat({ focus: false }); S.noteOpen[id] = true;
    if (!offerSpot(id, e.detail === 0 ? `gnote:${id}` : '')) focusAfterPaint(() => document.querySelector(`[data-id="${id}"] .qnote`));
    return;
  }
  if (arg === 'toggle') return S.qchat ? closeChat() : openChat(el.dataset.id);
  return false;
});

// While the chat is open every key but Tab stops here, before any shortcut of the app sees it (j, k, the numbers and Command+Enter included).
// A key typed in the chat field still types, since nothing cancels its default.
const inPanel = e => !!e.target?.closest?.('#qchat');
// And nothing reaches the answer by pointer, paste or drop: a click on an option or a tool, a submit of the form, files pasted or dropped.
const ANSWER = 'form[data-act="answer"], form[data-act="ganswer"], .qans, .qopts';
const guard = e => {
  if (!S.qchat || inPanel(e)) return;
  if (e.target?.closest?.('[data-act^="qchat:note:"]')) return; // Add note is open to the person while the chat is
  if (!e.target?.closest?.(ANSWER) && !['paste', 'drop', 'dragover'].includes(e.type)) return;
  e.stopPropagation();
  if (!e.target.closest?.('a[href]')) e.preventDefault();
};
if (typeof window !== 'undefined') {
  document.addEventListener('qchatplace', place);
  window.addEventListener('resize', place);
  window.addEventListener('keydown', e => { if (S.qchat && swallows(e)) e.stopPropagation(); }, true);
  for (const type of ['click', 'pointerdown', 'submit', 'change', 'paste', 'drop', 'dragover', 'input']) window.addEventListener(type, guard, true);
}
