// The proof card's chat: a Chat button in the card's header opens the one chat panel (chatpanel.js) joined to the card's right side
// (over the card in a narrow window). The quick actions of the contract stand above the message box; Mark met and Remove ask for a
// reason first. While the chat is open no key of the app or the card acts (model/pchat.js swallows): keys type in the chat field or the
// reason field, and only the send button sends. The state lives in S.pchat: { of, n, from, ask }.
import { S } from '../core/store.js';
import { post, authedFetch } from '../core/api.js';
import { register, on } from '../core/dispatch.js';
import { esc } from '../ui/html.js';
import { button } from '../ui/parts.js';
import { shareIcon } from '../ui/icons.js';
import { mountPanel, store } from '../chatpanel.js';
import { registerContract, contractOf } from '../model/chatpanel.js';
import { chatId, QUICK, placeAny, swallows } from '../model/pchat.js';
import { useChat, lineBox, refreshLineCard } from '../card/hover.js';
import { checkNow, openEdit, setField } from './proof.js';
import { freshen } from './fresh.js';

const enc = encodeURIComponent;
const recOf = (of, n) => (S.tickets?.find(t => t.id === of)?.lines ?? S.detail?.[of]?.lines ?? []).find(l => l.line === n) ?? null;
const isMet = (of, n) => { const r = recOf(of, n); return r?.state === 'met' || r?.typedProof?.state === 'met'; };
const PIN_TOP = 96; // below the page's top bar
const root = () => document.getElementById('pchat');
const open = () => !!S.pchat;

// ---- the quick actions and the reason box, drawn above the message box ----
const aboveHtml = () => {
  const c = S.pchat; if (!c) return '';
  if (c.ask) {
    const q = QUICK.find(x => x.id === c.ask.id);
    return `<div class="pc-ask" role="group" aria-label="${esc(q.label)}"><label for="pc-why">${esc(q.ask)}</label><textarea id="pc-why" data-pc-why rows="2">${esc(c.ask.text)}</textarea>`
      + `<div class="pc-askb">${button('', 'data-act="pchat:cancel"', 'Cancel')}${button('acc', 'data-act="pchat:confirm"', esc(q.label))}</div></div>`;
  }
  const busy = !!S.pcheck?.[chatId(c.of, c.n)]?.busy;
  return `<div class="pc-quick" role="group" aria-label="Quick actions">${QUICK.map(q => `<button type="button" class="pc-q" data-act="pchat:${q.id}"${busy && (q.id === 'check' || q.id === 'count') ? ' disabled' : ''}>${esc(q.label)}</button>`).join('')}</div>`;
};
// The proof chat's contract from the one chat panel's route, with the quick actions above the box; a met proof's chat is read only.
registerContract('proofline', id => {
  const [of, n] = [id.slice(0, id.lastIndexOf(':')), +id.slice(id.lastIndexOf(':') + 1)];
  const base = contractOf('proof', id) ?? {};
  const act = async a => { if (a.id !== 'edit') return base.act?.(a); const { of: o, n: k } = S.pchat ?? { of, n }; closeChat({ focus: false }); if (openEdit(o, k) && a.proposed) setField('measure', a.proposed); }; // the chat closes first, then the form opens with the proposed text
  return { ...base, act, above: () => (isMet(of, n) ? '' : aboveHtml()), closed: isMet(of, n), words: { ...base.words, closed: 'This proof is met. Its chat stays here to read.' } };
});

// ---- the panel ----
let off = null;
export const head = (title, act = 'pchat:close') => `<div class="pc-hd"><b>Chat</b><span class="pc-t" title="${esc(title)}">${esc(title)}</span><button type="button" class="pc-x" data-act="${act}" aria-label="Close the chat" title="Close the chat">${shareIcon('x', 14)}</button></div>`;
function place() {
  const el = root(), box = lineBox(); if (!el || !box) return;
  const r = box.getBoundingClientRect(), p = placeAny(r, { width: innerWidth, height: innerHeight, sheetFrac: 0.48 });
  el.dataset.mode = p.mode; box.classList.add('chatted'); box.classList.toggle('chat-over', p.mode === 'over'); box.inert = p.mode === 'over';
  if (p.mode === 'sheet' && p.top > 0 && r.bottom < p.top) { p.height += p.top - Math.round(r.bottom); p.top = Math.round(r.bottom); } // the sheet starts at the card's foot: no gap, no overlap
  Object.assign(el.style, { left: `${p.left}px`, top: `${p.top}px`, width: `${p.width}px`, height: p.mode === 'below' ? 'auto' : `${p.height}px`, maxHeight: `${p.height}px` });
  Object.assign(box.style, p.mode === 'sheet' && p.top > 0 ? { maxHeight: `${Math.max(120, p.top - r.top)}px`, overflowY: 'auto' } : { maxHeight: '', overflowY: '' }); // above a sheet the card scrolls inside the room it has // a panel under its card ends with its box: no empty area below the composer
  el.style.setProperty('--pc-hh', `${box.querySelector('.lc-h')?.offsetHeight ?? 0}px`);
}
export function openChat(of, n) {
  const box = lineBox(); if (!box || open() || String(box.dataset.n) !== String(n)) return false;
  S.pchat = { of, n, from: document.activeElement?.closest?.('[data-act="pchat:toggle"]') ?? box.querySelector('[data-act="pchat:toggle"]'), ask: null };
  const el = document.createElement('aside'); el.id = 'pchat'; el.className = 'oc-chatp'; el.setAttribute('role', 'complementary'); el.setAttribute('aria-label', 'Chat about this proof');
  el.innerHTML = `${head(box.querySelector('.lc-h b')?.textContent ?? '')}<div class="pc-body" data-pc-body></div>`;
  const r0 = box.getBoundingClientRect(); Object.assign(box.style, { width: `${r0.width}px`, height: `${r0.height}px` }); box.classList.add('chat-fixed'); if (innerWidth < 760) box.style.top = '92px'; else if (innerWidth >= 760) box.style.top = `${Math.max(8, Math.min(PIN_TOP, innerHeight - r0.height - 8))}px`; // one place for the card in every state (open, met, checking), so nothing jumps between them
  // the card keeps its place and size while the chat is open
  document.body.append(el); place(); requestAnimationFrame(follow);
  off = mountPanel(el.querySelector('[data-pc-body]'), 'proofline', chatId(of, n));
  refreshLineCard();
  setTimeout(() => el.querySelector('[data-cp-text]')?.focus(), 0);
  return true;
}
export function closeChat({ focus = true } = {}) {
  const c = S.pchat; if (!c) return;
  off?.(); off = null; root()?.remove(); S.pchat = null;
  const box = lineBox(); if (box) { box.inert = false; box.classList.remove('chatted', 'chat-over', 'chat-fixed'); box.style.height = ''; box.style.minHeight = ''; box.style.maxHeight = ''; box.style.overflowY = ''; }
  refreshLineCard();
  if (focus) (lineBox()?.querySelector('[data-act="pchat:toggle"]') ?? (c.from?.isConnected ? c.from : null))?.focus?.();
}
// The window's keys: with the chat open every key but Tab stops here, before any shortcut of the app or the card sees it.
function keys(e) { if (open() && swallows(e)) e.stopPropagation(); }
if (typeof window !== 'undefined') window.addEventListener('keydown', keys, true);
const redraw = () => off?.redraw?.();
const follow = () => { if (!open()) return; place(); requestAnimationFrame(follow); }; // a card that settles or moves after the press keeps its panel flush

// ---- the quick actions ----
const path = (of, n, what) => `tickets/${enc(of)}/lines/${n}/${what}`;
async function run(id, reason) {
  const c = S.pchat; if (!c) return;
  const { of, n } = c, name = lineBox()?.querySelector('.lc-h b')?.textContent ?? '', say = (t, result = false) => store.get('proofline', chatId(of, n)).messages.push({ id: `q${Date.now()}`, from: 'agent', text: t, result: result ? { label: 'Check', name } : false });
  try {
    if (id === 'check') { if (!await checkNow(of, n)) throw new Error(S.pcheck?.[chatId(of, n)]?.msg ?? 'The check did not start'); }
    else if (id === 'count') await post(path(of, n, 'check'), { count: true });
    else if (id === 'met') await post(path(of, n, 'met'), { reason });
    else if (id === 'remove') await post(path(of, n, 'remove'), { reason });
    freshen([of], { force: true }).then(refreshLineCard, () => {});
    if (id === 'met' || id === 'remove') say(id === 'met' ? 'Marked met.' : 'Removed.', true);
    else say(id === 'count' ? 'Check and count started' : 'Check started', true);
  } catch (err) { say(`Could not do that: ${String(err.message ?? err).replace(/[.\s]+$/, '')}.`); }
  redraw();
}
register('pchat', ({ e, args, el }) => {
  e.preventDefault();
  const what = args[0], c = S.pchat;
  if (what === 'toggle') { const box = el.closest('.oc-lt'); return c ? closeChat() : openChat(box?.dataset.of, +box?.dataset.n); }
  if (!c) return false;
  if (what === 'close') return closeChat();
  if (what === 'cancel') { c.ask = null; redraw(); return root()?.querySelector('[data-cp-text]')?.focus(); }
  if (what === 'confirm') { const { id, text } = c.ask ?? {}; if (!id) return false; c.ask = null; redraw(); return run(id, text.trim()); }
  const q = QUICK.find(x => x.id === what); if (!q) return false;
  if (q.ask) { c.ask = { id: q.id, text: '' }; redraw(); return root()?.querySelector('[data-pc-why]')?.focus(); }
  return run(q.id);
});
on('input', e => { const w = e.target?.closest?.('[data-pc-why]'); if (w && S.pchat?.ask) S.pchat.ask.text = w.value; });

// What the card reads: whether the button shows open, and whether a chat exists (its bubble then holds lines).
const asked = new Set();
useChat({
  active: open,
  state(of, n) {
    const id = chatId(of, n), chat = store.get('proofline', id);
    if (!asked.has(id) && !chat.loaded) { asked.add(id); contractOf('proofline', id)?.history?.().then(m => { if (Array.isArray(m) && m.length && !chat.messages.length) { chat.messages = m.map(x => ({ ...x })); refreshLineCard(); } chat.loaded = true; }, () => asked.delete(id)); }
    return { open: S.pchat?.of === of && S.pchat?.n === n, has: chat.messages.length > 0 };
  },
  place, close: closeChat,
});
