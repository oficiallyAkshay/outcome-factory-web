// The one chat panel, drawn: every state of the design from one function of the chat and its contract. The message box uses the app's
// own attachment, dictation and voice-note parts (views/attach.js, dictate.js, voice.js); no second set.
import { esc } from '../ui/html.js';
import { button } from '../ui/parts.js';
import { attachHeadHtml, attachToolHtml, dropHtml } from './attach.js';
import { micHtml, micNoteHtml } from './dictate.js';
import { voiceToolHtml } from './voice.js';
import { stateOf } from '../model/chatpanel.js';

export const PANEL_WORDS = {
  never: 'Nothing asked yet',
  neverText: 'Ask about this. The reply comes from a separate agent that only reads.',
  reading: 'Reading',
  stop: 'Stop',
  retry: 'Try again',
  failed: 'The reply failed.',
  send: 'Send',
  field: 'Ask a question here',
  closed: 'Closed. The chat stays here to read.',
  done: 'Done',
};

const messageHtml = (m, words) => {
  const a = m.action;
  const press = a && !a.done ? button('', `data-cp-act="${esc(a.id)}"`, esc(a.label)) : '';
  const done = a?.done ? `<span class="cp-done" role="status">${esc(a.doneLabel ?? words.done)}</span>` : '';
  const act = a ? `<div class="cp-act">${done}${press}</div>` : '';
  return `<div class="cp-msg ${m.from === 'owner' ? 'me' : 'agent'}" data-msg="${esc(m.id)}"><p>${esc(m.text)}</p>${act}</div>`;
};

// chat: the object's chat from the store; contract.words overrides the words; attach: the page's attachment state, mic: the dictation state.
export function chatPanelHtml(kind, id, chat, { words = {}, attach = {}, mic = null, above = '' } = {}) {
  const w = { ...PANEL_WORDS, ...words }, state = stateOf(chat), key = `chat:${kind}:${id}`;
  const list = chat.messages.length
    ? chat.messages.map(m => messageHtml(m, w)).join('')
    : `<div class="cp-empty"><b>${esc(w.never)}</b><span>${esc(w.neverText)}</span></div>`;
  const busy = state === 'reading' || state === 'replying';
  const status = state === 'reading' ? `<p class="cp-status" role="status">${esc(w.reading)}</p>`
    : state === 'failed' ? `<div class="cp-fail" role="alert"><span>${esc(chat.error || w.failed)}</span>${button('', 'data-cp-retry', esc(w.retry))}</div>` : '';
  const act = busy && state === 'replying' ? button('', 'data-cp-stop', esc(w.stop)) : button('', 'data-cp-send type="submit"', esc(w.send));
  const foot = state === 'closed' ? `<p class="cp-closed" role="status">${esc(w.closed)}</p>`
    : `${above}<form class="cp-box" data-cp-form>${attachHeadHtml(key, attach)}<textarea data-cp-text rows="2" placeholder="${esc(w.field)}" aria-label="${esc(w.field)}">${esc(chat.draft)}</textarea>
      <div class="cp-ft">${attachToolHtml(key, attach)}${micHtml(key, mic)}${voiceToolHtml(key, attach.voice)}${act}</div>${micNoteHtml(key, mic)}${dropHtml(key, attach)}</form>`;
  return `<section class="cp" data-state="${state}" data-cp-kind="${esc(kind)}" data-cp-id="${esc(id)}"><div class="cp-list">${list}</div>${status}${foot}</section>`;
}
