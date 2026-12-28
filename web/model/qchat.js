// The question's chat, as the views read it: whether the one chat panel is open for a question, and whether it holds messages.
import { S } from '../core/store.js';
import { store } from '../chatpanel.js';

export const chatOf = id => ({ open: S.qchat?.id === id, has: (store.get('question', id).messages?.length ?? 0) > 0 });
