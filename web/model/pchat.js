// The proof card's chat, pure: its id, the quick actions of the contract, where the panel goes, and which keys it swallows.
export const PANEL_W = 360;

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
export function placeChat(card, view, w = PANEL_W, edge = 8) {
  const room = view.width - edge - card.right;
  if (room >= w) return { mode: 'side', left: card.right, top: card.top, width: w, height: card.height };
  // A wide card with no room beside it (the Needs page): the panel takes its right side, the question stays readable on the left.
  if (card.width >= w + 280) return { mode: 'over', left: card.right - w, top: card.top, width: w, height: card.height };
  // A narrow window with room under the card: the panel joins the card's bottom edge, the card's width, and the card stays whole above it.
  const below = view.height - edge - card.bottom;
  if (below >= 300 && card.width <= view.width - 2 * edge) return { mode: 'below', left: Math.max(edge, Math.min(card.left, view.width - edge - card.width)), top: card.bottom, width: card.width, height: below };
  // Over the card, and never past the window: a card that sits partly off a narrow window gets its panel pulled back inside it.
  const width = Math.max(0, Math.min(card.width, view.width - 2 * edge)), left = Math.max(edge, Math.min(card.left, view.width - edge - width));
  return { mode: 'over', left, top: card.top, width, height: card.height };
}

// While the chat is open no shortcut of the app or the card works: every key stops at the window except Tab, which still moves focus
// (and Shift+Tab with it). A key typed in the chat field or the reason field still types, since nothing cancels its default.
export const swallows = e => e.key !== 'Tab';

// The Needs page has no card around its question, so its panel docks to the window itself: in a wide window it stands flush at the right edge
// with the page's top and height (the page makes room for it); in a narrow one it is a sheet under the question, which scrolls above it.
export function placeNeeds(page, view, w = PANEL_W) {
  if (view.width >= 760) return { mode: 'side', left: view.width - w, top: page.top, width: w, height: page.height };
  const height = Math.round(view.height * (view.sheetFrac ?? 0.56)); // a phone: the chat is a sheet over the lower 56%, the card stays above it
  return { mode: 'sheet', left: 0, top: view.height - height, width: view.width, height };
}

// A question card on the graph sits beside a drawer on its right: with no room on its right side the panel stands flush on its left side instead of
// hanging over the drawer. Anything else is placeChat's.
export function placeBeside(card, view, w = PANEL_W, edge = 8) {
  if (view.width - edge - card.right >= w || card.left - edge < w) return placeChat(card, view, w, edge);
  return { mode: 'side-left', left: card.left - w, top: card.top, width: w, height: card.height };
}

// A narrow window (under 760px) stacks: the panel is a sheet across the lower half of the window and the card keeps the upper half.
export const NARROW = 760;
export const placeAny = (card, view, w = PANEL_W) => (view.width < NARROW ? placeNeeds(card, view, w) : placeChat(card, view, w));
