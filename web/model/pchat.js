// The proof card's chat, pure: its id, the quick actions of the contract, where the panel goes, and which keys it swallows.
export const PANEL_W = 320;

export const chatId = (of, n) => `${of}:${n}`;

// The quick actions of the contract, in order. `ask` marks the ones that want a reason before they run.
export const QUICK = [
  { id: 'check', label: 'Check now' },
  { id: 'count', label: 'Check and count' },
  { id: 'met', label: 'Mark met', ask: 'Why is it met?' },
  { id: 'remove', label: 'Remove', ask: 'Why remove it?' },
];

// Where the panel opens, from the card's box and the window: joined to the card's right side with its top and height ("side"), or,
// when the window has no room for both, over the card with the card's own box ("over").
const MIN_H = 340;
export function placeChat(card, view, w = PANEL_W, edge = 8) {
  const room = view.width - edge - card.right;
  if (room >= w) return { mode: 'side', left: card.right, top: card.top, width: w, height: Math.max(card.height, MIN_H) }; // a short card still gets room for the actions, the list and the box
  // Over the card, and never past the window: a card that sits partly off a narrow window gets its panel pulled back inside it.
  const width = Math.max(0, Math.min(card.width, view.width - 2 * edge)), left = Math.max(edge, Math.min(card.left, view.width - edge - width));
  return { mode: 'over', left, top: card.top, width, height: Math.max(card.height, MIN_H) };
}

// While the chat is open no shortcut of the app or the card works: every key stops at the window except Tab, which still moves focus
// (and Shift+Tab with it). A key typed in the chat field or the reason field still types, since nothing cancels its default.
export const swallows = e => e.key !== 'Tab';
