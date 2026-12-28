import { bareTitle } from '../model/outcomes.js';
import { esc } from '../ui/html.js';
import { button } from '../ui/parts.js';

// ---- The question's chat ----------------------------------------------------------------------------------

// One chat for the whole question, in the Needs page and in the graph's box (never inside the answer form, so nothing typed here is sent as an
// answer). A separate read-only agent replies; the chat changes nothing. The island is data-own: web/chat.js mounts the vendored chat into
// it, loading the engine's history first, so the same words show in both places and after a new round opens. closed: the question closed
// by itself; its chat stays, read only.
export const CHAT_WORDS = {
  head: 'Chat about this question',
  button: 'Chat about this question',
  note: 'Ask what an option means. This chat does not answer the question. Your answer above goes to the agent with this chat.',
  field: 'Ask a question here. Write your answer in the answer field above.',
  empty: 'Nothing asked yet',
  emptyText: 'Ask about the question, its options or the file it holds. The reply comes from a separate agent that only reads.',
  reading: 'Reading the question',
};
export const qChatHtml = (a, { closed = false } = {}) => {
  const id = esc(a.t.id);
  return `${button('qchat-open', `data-qchat-open="${id}" aria-controls="qchat-pane-${id}" aria-expanded="false"`, CHAT_WORDS.button)}
  <aside class="qchat${closed ? ' closed' : ''}" id="qchat-pane-${id}" popover="manual" data-qchat-pane="${id}" aria-label="${CHAT_WORDS.head}" data-key="qchat-${id}">
    <div class="qchat-h"><div><b>${CHAT_WORDS.head}</b><small>${closed ? 'The question is closed. The chat stays here to read.' : CHAT_WORDS.note}</small></div>${button('qchat-close', 'data-qchat-close aria-label="Close the chat"', 'Close')}</div>
    <div class="of-chat qchat-box" id="qchat-${id}" data-own data-chat="${id}" data-chat-kind="question"${closed ? ' data-readonly' : ''} data-title="${esc(bareTitle(a.t.title ?? '') || a.t.id)}"><p class="chat-wait">Opening the chat</p></div></aside>`;
};
