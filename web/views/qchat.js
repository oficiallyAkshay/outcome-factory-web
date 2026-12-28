import { chatButtonHtml } from '../card/step-head.js';

// ---- The question's chat button and its lock ---------------------------------------------------------------
// The question's chat is the one chat panel (chatpanel.js), joined to the question's box by ctl/qchat.js. Here is only what the question draws:
// the same Chat button as the proof card's, in the question's header, and the words that stand in the place of the answer tools while the
// chat is open. chat: { open, has } of this question (model/qchat.js).
export const LOCK_WORDS = 'Close the chat to answer';
export const qChatButton = (id, chat) => chatButtonHtml({ open: !!chat?.open, has: !!chat?.has, act: 'qchat:toggle', id });
export const lockHtml = () => `<p class="qlock" role="status">${LOCK_WORDS}</p>`;
