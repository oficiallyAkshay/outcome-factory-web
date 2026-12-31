// The one chat panel, drawn: every state of the design from one function of the chat and its contract. The message list, the reply's
// parts, the action, the waiting line and the message box with its Stop are the vendored AI SDK and AI Elements parts (vendor/chat/chat.js,
// scripts/chat/panel.tsx); this file only maps the chat to their props. The box also holds the app's own attachment, dictation and
// voice-note parts (views/attach.js, dictate.js, voice.js), passed in as ready HTML; no second set.
import { esc } from '../ui/html.js';
import { attachHeadHtml, attachToolHtml, dropHtml } from './attach.js';
import { micHtml, micNoteHtml } from './dictate.js';
import { voiceToolHtml } from './voice.js';
import { stateOf, PANEL_VERSION } from '../model/chatpanel.js';
import { markPanelHtml } from '../model/chat-markers.js';

export const PANEL_WORDS = {
  never: 'Nothing asked yet',
  neverText: 'Ask about this. The reply comes from a separate agent that only reads.',
  reading: 'Reading',
  retry: 'Try again',
  failed: 'The reply failed.',
  field: 'Ask a question here',
  closed: 'Closed. The chat stays here to read.',
  done: 'Done',
};

// lib: the vendored chat module (web/chatpanel.js loads it). chat: the object's chat from the store; contract.words overrides the
// words; attach: the page's attachment state, mic: the dictation state.
export function chatPanelHtml(lib, kind, id, chat, { words = {}, attach = {}, mic = null, above = '' } = {}) {
  const w = { ...PANEL_WORDS, ...words }, state = stateOf(chat), key = `chat:${kind}:${id}`;
  const inner = lib.panelMarkup({
    state, messages: chat.messages, error: chat.error, draft: chat.draft, words: w,
    slots: { above, head: attachHeadHtml(key, attach), tools: `${attachToolHtml(key, attach)}${micHtml(key, mic)}${voiceToolHtml(key, attach.voice)}`, note: micNoteHtml(key, mic), drop: dropHtml(key, attach) },
  });
  return markPanelHtml(`<div class="cp-wrap" data-cp-kind="${esc(kind)}" data-cp-id="${esc(id)}">${inner}</div>`, PANEL_VERSION);
}
