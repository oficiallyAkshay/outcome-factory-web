// The one chat panel's mount. mountPanel(el, kind, id) reads everything else from the kind's contract (model/chatpanel.js):
//   contract.history()            -> messages [{ id, from: 'owner' | 'agent', text, action? }]
//   contract.send({ text, signal }) -> the reply: a string, or an async iterable (a reply on its way) of text pieces or of the reply's
//                                    AI SDK message parts so far (replyParts of the vendored chat reads the engine's stream that way)
//   contract.act(action)          -> the press of an action a reply carries
//   contract.press(event)         -> optional: the start and the end of a press go to the engine
//   contract.words, contract.closed -> optional
// Each object's chat lives in the store by its key. A reply on its way writes into the chat of the object that asked, so after the panel
// moves to another object it shows only that object's chat; the first object's reply is there when the panel comes back.
import { esc } from './ui/html.js';
import { chatPanelHtml } from './views/chatpanel.js';
import { localHtml } from './model/local-time.js';
import { PANEL_VERSION, contractOf, makePresses, makeStore, stateOf } from './model/chatpanel.js';

// The vendored chat module (the AI SDK and AI Elements parts): loaded on first use with its styles. A page that has loaded it draws at once.
let lib = null, loading = null;
export const panelLib = (doc = globalThis.document) => loading ??= (async () => {
  if (doc?.head?.append) doc.head.append(Object.assign(doc.createElement('link'), { rel: 'stylesheet', href: new URL('./vendor/chat/chat.css', import.meta.url).href }));
  lib = await import('./vendor/chat/chat.js');
  return lib;
})().catch(e => { loading = null; throw e; });

export const store = makeStore();
export const presses = makePresses();

const report = (contract, kind, id, event, extra) => {
  const body = { event, kind, id, version: PANEL_VERSION, ...extra };
  try { Promise.resolve(contract?.press?.(body)).catch(() => {}); } catch { /* a press that cannot be reported stays in the log */ }
};

// The design's mic and wave beside the + : dictation types into the chat field, the wave records a voice note into the chat box's files
// (the same two controls as the answer box). The field gets an id and its form a data-id of its own, so a dictation never writes the answer's draft.
function tools(el, kind, id) {
  const t = el.querySelector?.('[data-cp-text]'), at = el.querySelector?.('.attool'); if (!t || !at || el.querySelector('[data-cp-mic]')) return;
  const fid = `cp-text-${kind}`, key = `chat:${kind}:${id}`; t.id = fid; t.closest('form')?.setAttribute('data-id', key);
  at.parentElement.insertAdjacentHTML('beforeend', `<button type="button" class="attb" data-cp-mic data-act="dictate:${fid}" aria-label="Dictate" title="Dictate"><svg class="ico" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button><button type="button" class="attb" data-act="voice:${key}" aria-label="Record a voice note" title="Record a voice note"><svg class="ico" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2"/></svg></button>`);
}
// A message that reports a result (a check started, a proof marked met) draws as the design's result card: a tick and the line, in a box.
function marks(el, chat) {
  const rows = el.querySelectorAll?.('[data-msg]'); if (!rows?.length || rows.length !== chat.messages.length) return;
  chat.messages.forEach((m, i) => {
    if (!m.result || rows[i].classList.contains('is-result')) return;
    rows[i].classList.add('is-result');
    const box = rows[i].firstElementChild; if (!box) return;
    box.insertAdjacentHTML('afterbegin', `<span class="rc-head"><small>${esc(m.result.label ?? '')}</small><b>${esc(m.result.name ?? '')}</b></span>`);
  });
}
export function mountPanel(el, kind, id, { now = Date.now } = {}) {
  if (!lib) { let off = () => {}, gone = false; panelLib().then(() => { if (!gone) off = mountPanel(el, kind, id, { now }); }).catch(() => { if (!gone) el.innerHTML = '<p class="cp-status" role="alert">The chat could not load. Open it again to retry.</p>'; }); const stop = () => { gone = true; off(); }; stop.redraw = () => off.redraw?.(); return stop; } // the first mount waits for the library: its redraw reaches the real panel once it stands
  const contract = contractOf(kind, id);
  if (!contract) { el.innerHTML = '<p class="cp-status" role="alert">This chat has no contract.</p>'; return () => {}; }
  const chat = store.get(kind, id);
  let live = true;
  // The field keeps its focus and its caret through a redraw (the history arriving, a reply, a quick action's box).
  const draw = () => {
    if (!live) return;
    const t = el.querySelector?.('[data-cp-text]'), had = t && el.ownerDocument?.activeElement === t ? [t.selectionStart, t.selectionEnd] : null;
    el.innerHTML = localHtml(chatPanelHtml(lib, kind, id, { ...chat, closed: chat.closed || !!contract.closed }, { words: contract.words, above: contract.above?.(chat) ?? '' }));
    tools(el, kind, id);
    marks(el, chat);
    if (had) { const n = el.querySelector('[data-cp-text]'); n?.focus(); try { n?.setSelectionRange(had[0], had[1]); } catch { /* a field with no caret */ } }
  };
  const redraw = () => draw();
  // The press starts at the open and ends when the field takes text (or, closed, when the history reads).
  presses.start(kind, id, now()); report(contract, kind, id, 'start');
  const ended = ready => { presses.end(kind, id, now(), { ready }); report(contract, kind, id, 'end', { ready }); };

  const run = async (text, again) => {
    chat.phase = 'reading'; chat.error = '';
    if (!again) chat.messages.push({ id: `u${chat.messages.length}-${now()}`, from: 'owner', text });
    redraw();
    const ac = new AbortController(); chat.abort = ac;
    const reply = { id: `a${chat.messages.length}-${now()}`, from: 'agent', text: '' };
    try {
      const out = await contract.send({ text, signal: ac.signal });
      if (typeof out === 'string') reply.text = out;
      else for await (const piece of out) {
        if (chat.phase !== 'replying') { chat.phase = 'replying'; if (!chat.messages.includes(reply)) chat.messages.push(reply); }
        if (typeof piece === 'string') reply.text += piece; else { reply.parts = piece; reply.text = piece.filter(x => x.type === 'text').map(x => x.text).join(''); }
        redraw();
        if (ac.signal.aborted) break;
      }
      if (!chat.messages.includes(reply)) chat.messages.push(reply);
      if (typeof out === 'string' && out.action) reply.action = out.action;
      chat.draft = ''; chat.phase = 'idle'; chat.lastText = '';
    } catch (e) {
      if (ac.signal.aborted) { chat.draft = ''; chat.phase = 'idle'; } else { chat.phase = 'failed'; chat.error = String(e?.message ?? 'The reply failed.'); chat.draft = text; chat.lastText = text; }
    }
    chat.abort = null; redraw();
  };

  el.onclick = async ev => {
    const t = ev.target.closest?.('[data-cp-stop],[data-cp-retry],[data-cp-act]');
    if (!t) return;
    if (t.hasAttribute('data-cp-stop')) chat.abort?.abort();
    else if (t.hasAttribute('data-cp-retry')) await run(chat.lastText ?? '', true);
    else {
      const m = chat.messages.find(x => x.action?.id === t.getAttribute('data-cp-act'));
      if (!m) return;
      try { await contract.act?.(m.action); m.action = { ...m.action, done: true }; } catch (e) { chat.error = String(e?.message ?? 'The action failed.'); }
      redraw();
    }
  };
  el.oninput = ev => { if (ev.target?.hasAttribute?.('data-cp-text')) chat.draft = ev.target.value; };
  el.onsubmit = ev => {
    ev.preventDefault?.();
    const text = (el.querySelector('[data-cp-text]')?.value ?? '').trim();
    if (text && chat.phase !== 'reading' && chat.phase !== 'replying') run(text, false);
  };
  draw();
  (async () => {
    if (!chat.loaded) {
      try { const past = await contract.history?.(); if (Array.isArray(past) && !chat.messages.length) chat.messages = past.map(m => ({ ...m })); chat.loaded = true; } catch { chat.loaded = false; }
    }
    redraw();
    ended(stateOf({ ...chat }) !== 'closed' ? !!el.querySelector('[data-cp-text]') : true);
  })();
  const off = () => { live = false; el.onclick = null; el.onsubmit = null; el.oninput = null; };
  off.redraw = redraw; // the owner of a panel draws it again when what its contract puts above the box changes
  return off;
}
