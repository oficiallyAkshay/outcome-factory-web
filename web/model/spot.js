// A spot on a picture: a box the person marks with a click or a tap (never with a drag), moves, and sends with one note.
// Pure. A spot is { x, y, side }: its centre in percent of the picture (so it holds at any window width), and the picture under
// it, 'before' (left of the compare line) or 'after' (right of it). The state of a question is { open, sent }: the spot being
// written about, and the spots of the notes already sent.

export const DRAG_PX = 4; // more than this across, and a press is a drag of the line, not a mark
export const BOX = { w: 12, h: 17 }; // the box, in percent of the picture
export const SIDES = { before: 'Before', after: 'After' };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r1 = v => Math.round(v * 10) / 10;

// The picture under a place: left of the line is the Before picture, right of it the After picture.
export const sideAt = (x, split = 50) => (x < split ? 'before' : 'after');

// A spot at a place, kept whole inside the picture.
export function makeSpot(x, y, split = 50) {
  const cx = r1(clamp(Number(x) || 0, BOX.w / 2, 100 - BOX.w / 2)), cy = r1(clamp(Number(y) || 0, BOX.h / 2, 100 - BOX.h / 2));
  return { x: cx, y: cy, side: sideAt(cx, split) };
}
// The spot a press makes, from where it touched the picture.
export const spotAt = (clientX, clientY, rect, split = 50) =>
  makeSpot(((clientX - rect.left) / (rect.width || 1)) * 100, ((clientY - rect.top) / (rect.height || 1)) * 100, split);
// The spot Add note offers to the keyboard: the middle of the picture.
// A line near the middle would put the spot on its handle: the spot then rides higher, clear of it.
export const middleSpot = (split = 50) => makeSpot(50, Math.abs(50 - split) <= BOX.w / 2 + 3 ? 28 : 50, split);

// Did the press move across the picture far enough to be a drag of the line?
export const isDrag = dx => Math.abs(Number(dx) || 0) > DRAG_PX;

// The arrow keys move the spot by 2 (10 with Shift); any other key moves nothing (null).
export function moveSpot(spot, key, shift = false, split = 50) {
  const step = shift ? 10 : 2, d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[key];
  return d ? makeSpot(spot.x + d[0], spot.y + d[1], split) : null;
}
// A new place for the spot keeps it; the line moving to the other side of it changes the picture it belongs to.
export const resideSpot = (spot, split) => (spot ? { ...spot, side: sideAt(spot.x, split) } : spot);

// The words that name the place, and the note with them in front.
export const spotWords = spot => `On the marked spot, ${SIDES[spot.side] ?? SIDES.after} picture`;
// The chip: the number of the spot and the picture it is on, as "Spot 1 on Before".
export const chipWords = (spot, n = 1) => `Spot ${n} on ${SIDES[spot.side] ?? SIDES.after}`;
export const placeWords = spot => `${Math.round(spot.x)}% across, ${Math.round(spot.y)}% down`;
export const noteWithSpot = (text, spot) => (spot ? `${spotWords(spot)} (${placeWords(spot)}): ${String(text ?? '').trim()}` : String(text ?? ''));

// The state of one question's spots.
export const emptySpots = () => ({ open: null, sent: [] });
export const withOpen = (st, spot) => ({ ...(st ?? emptySpots()), open: spot });
// The open spot has been sent with its note: it joins the sent ones, and a new one may be marked.
export const keepSent = (st, text = '') => (st?.open ? { open: null, sent: [...st.sent, { ...st.open, text: String(text ?? '').trim() }] } : (st ?? emptySpots()));

// What a person sees as one box on the picture: its place and size in percent, its number (1, 2, ...) and whether it is the open one.
export const boxesOf = st => [...(st?.sent ?? []).map((s, i) => ({ ...s, n: i + 1, open: false })), ...(st?.open ? [{ ...st.open, n: (st.sent?.length ?? 0) + 1, open: true }] : [])];

// A module-level place the page's state is read from (the controller sets it): views stay pure and tests set their own.
let source = () => null;
export const setSpotSource = fn => { source = fn; };
export const spotsOf = id => source(id);
