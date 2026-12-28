import { esc } from '../ui/html.js';
import { shareIcon } from '../ui/icons.js';

// ---- The question's chat button and its lock ---------------------------------------------------------------
// The question's chat is the one chat panel (chatpanel.js), joined to the question's box by ctl/qchat.js. Here is only what the question draws:
// the same Chat button as the proof card's, in the question's header, and the words that stand in the place of the answer tools while the
// chat is open. chat: { open, has } of this question (chatOf in draw.js).
export const LOCK_WORDS = 'Close the chat to answer';
export const qChatButton = (id, chat) => {
  const open = !!chat?.open;
  return `<button type="button" class="lc-chatb${open ? ' on' : ''}" data-act="qchat:toggle" data-id="${esc(id)}" aria-pressed="${open}" aria-label="Chat" title="Chat">${shareIcon(chat?.has ? 'chat-lines' : 'chat', 14)}<span>Chat</span></button>`;
};
// The footer while the chat is open: one plain line, and the two answer buttons drawn but off.
export const lockHtml = () => `<div class="qft"><span class="qlock" role="status">${LOCK_WORDS}</span><span class="sp"></span><button type="button" class="qsec" disabled tabindex="-1">Add note</button><button type="button" class="qadd" disabled tabindex="-1">Send answer</button></div>`;
