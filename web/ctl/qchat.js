// A question's chat: the Chat button in the question's header opens the one chat panel (chatpanel.js) joined to the question's box, in the
// graph and on the Needs page (over the box in a narrow window). While it is open the answer is locked: the views draw the options as
// plain text and "Close the chat to answer" in place of the tools, every key but Tab stops at the window, and a capture guard stops any
// click, submit, paste or drop on the answer. The pick and the note live in the page's state, so they are as they were when the chat closes.
// The state is S.qchat: { id, from }. The start and the end of each press reach the engine through the question's contract.
import { S, invalidate } from '../core/store.js';
import { register } from '../core/dispatch.js';
import { mountPanel } from '../chatpanel.js';
import { placeAny, placeNeeds, swallows } from '../model/pchat.js';
import { head } from './pchat.js';

const root = () => document.getElementById('qchat');
let off = null;
const buttonOf = id => [...document.querySelectorAll('[data-act="qchat:toggle"]')].find(b => b.dataset.id === id) ?? null;
const boxOf = id => buttonOf(id)?.closest('.qnode, .pane') ?? null;

function place() {
  const c = S.qchat; if (!c) return;
  const el = root(), box = boxOf(c.id);
  if (!el || !box) return closeChat({ focus: false }); // the question left the page
  const view = { width: window.innerWidth || 1440, height: window.innerHeight || 900, sheetFrac: 0.43 }; // a question sheet holds a header, the lock line, a short empty state and a composer: the options stay above it
  const pane = box.classList.contains('pane');
  // On the Needs page the question has no box of its own: the panel docks to the page's right edge (a wide window) or under the question (a narrow one),
  // and the page keeps that room free so the question and its footer stay whole beside or above it.
  const p = pane ? placeNeeds(box.getBoundingClientRect(), view) : placeAny(box.getBoundingClientRect(), view);
  if (pane) { box.dataset.qdock = p.mode; box.style.setProperty('--chat-room', `${p.mode === 'side' ? p.width : Math.max(0, Math.round((box.parentElement?.getBoundingClientRect().bottom ?? view.height) - p.top))}px`); }
  const r = pane ? box.getBoundingClientRect() : box.getBoundingClientRect();
  el.dataset.mode = p.mode; box.inert = false;
  Object.assign(el.style, { left: `${p.left}px`, top: `${p.top}px`, width: `${p.width}px`, height: p.mode === 'below' ? 'auto' : `${p.height}px`, maxHeight: `${p.height}px` }); // a panel under its card ends with its box: no empty area below the composer
  // The panel's header is as tall as the question's header: from the box's top to the foot of the title band (its hairline included).
  const h1 = box.querySelector('.dq h1'), dq = box.querySelector('.dq');
  if (pane && dq && p.mode === 'side') { // on the Needs page the panel starts at the header's top, so its header and the question's are one line
    const t = Math.max(Math.round(p.top), Math.round(dq.getBoundingClientRect().top)); el.style.top = `${t}px`; el.style.height = `${p.top + p.height - t}px`;
    el.style.setProperty('--pc-hh', `${h1 ? Math.round(h1.getBoundingClientRect().bottom - t) : 0}px`); return;
  }
  el.style.setProperty('--pc-hh', `${h1 ? (h1.getBoundingClientRect().bottom - r.top - 1).toFixed(2) : 0}px`);
}
export function openChat(id) {
  if (S.qchat || !id) return false;
  // A phone has no room for a graph card beside a sheet: the question opens on its own page (Needs), where its options stand above the sheet.
  if ((window.innerWidth || 1440) < 760 && !/^#\/needs/.test(location.hash)) {
    location.hash = `#/needs/${encodeURIComponent(id)}`;
    let tries = 0; const wait = () => { const b = buttonOf(id); if (b) b.click(); else if (++tries < 40) setTimeout(wait, 100); }; setTimeout(wait, 200);
    return true;
  }
  S.qchat = { id, from: document.activeElement ?? null };
  const el = document.createElement('aside'); el.id = 'qchat'; el.className = 'oc-chatp'; el.setAttribute('role', 'complementary'); el.setAttribute('aria-label', 'Chat about this question');
  const title = boxOf(id)?.querySelector('.dq h1')?.textContent ?? '';
  el.innerHTML = `${head(title, 'qchat:close')}<div class="pc-body" data-pc-body></div>`;
  el.popover = 'manual'; document.body.append(el); try { el.showPopover(); } catch { /* a browser without popovers keeps the fixed place the style gives it */ }
  off = mountPanel(el.querySelector('[data-pc-body]'), 'question', id);
  invalidate(); // the answer is drawn locked
  requestAnimationFrame(() => { place(); root()?.querySelector('[data-cp-text]')?.focus(); if ((window.innerWidth || 1440) < 760) { const q = boxOf(id)?.querySelector('.qans'), sh = root(); if (q && sh) { q.style.scrollMarginBottom = `${sh.getBoundingClientRect().height + 8}px`; q.scrollIntoView({ block: 'end' }); } } }); // on a phone the lock line and the answer buttons stand above the sheet
  place(); const follow = () => { if (!S.qchat) return; place(); requestAnimationFrame(follow); }; requestAnimationFrame(follow);
  return true;
}
export function closeChat({ focus = true } = {}) {
  const c = S.qchat; if (!c) return;
  off?.(); off = null; root()?.remove(); S.qchat = null;
  for (const pane of document.querySelectorAll('.pane[data-qdock]')) { delete pane.dataset.qdock; pane.style.removeProperty('--chat-room'); }
  invalidate(); // the answer is drawn open again, with the pick and the note as they were
  if (focus) requestAnimationFrame(() => (buttonOf(c.id) ?? (c.from?.isConnected ? c.from : null))?.focus?.());
}
register('qchat', ({ e, arg, el }) => {
  e.preventDefault();
  if (arg === 'close') return closeChat();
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
