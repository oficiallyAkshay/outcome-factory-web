// The tour's script: pure data and pure geometry, no DOM. Four stops and an end, about 30 seconds, on the demo engine only.
// While it runs the page is skeleton and only the part a stop is about is real. `anchors` are that part, first match on screen wins
// (a narrow window has some parts below the fold, so a stop names a second part that says the same thing). `alive` names the small
// true motion that part makes when the spotlight lands on it (ctl/tour.js plays it).

export const TOUR_TOTAL = 4;

export const TOUR_STOPS = [
  { n: 1, anchors: ['#main .rail-new'], alive: 'press', names: 'New outcome',
    title: 'Say what done looks like.', words: 'Start an outcome here. It is worked on until every Done when line is true.' },
  { n: 2, anchors: ['#main .rail .cd[data-out="OF-40"]', '#main .rail .cd[data-out]'], alive: 'fill', names: 'one outcome in the list',
    title: 'Every turn ends with a verdict.', words: 'This shows how close it is to done.' },
  { n: 3, anchors: ['#main .needs-sum', '#main .ptabs a[href$="/needs"]'], alive: 'pulse', names: 'Needs you',
    title: 'It asks when it needs you.', words: 'Only what only you can decide.' },
  { n: 4, anchors: ['#tabs a[href="#/learning"]'], alive: 'land', names: 'Learning',
    title: 'It learns you.', words: 'Keep or drop anything it learned.' },
];

// The end: no words under the line; the spotlight goes back to New outcome, where the person starts.
export const TOUR_END = { n: TOUR_TOTAL + 1, anchors: ['#main .rail-new'], alive: null, names: 'New outcome', end: true,
  title: 'Start an outcome whenever you\'re ready.', words: '' };

// The page every stop is on: the demo's first outcome, open on its overview.
export const TOUR_HOME = '#/outcomes/OF-40';

export const clampStop = n => Math.min(TOUR_TOTAL + 1, Math.max(1, Math.trunc(Number(n)) || 1));
export const stopAt = n => (clampStop(n) > TOUR_TOTAL ? TOUR_END : TOUR_STOPS[clampStop(n) - 1]);

// The buttons of a step, in order, with their keys. Return goes on, the arrows go back and on, Esc ends.
export function buttonsFor(n) {
  const at = clampStop(n);
  if (at > TOUR_TOTAL) return [{ act: 'again', label: 'Start again', key: 'R' }, { act: 'end', label: 'Done', key: '↵', main: true }];
  return [
    ...(at > 1 ? [{ act: 'back', label: 'Back', key: '←' }] : []),
    { act: 'next', label: 'Next', key: '↵', main: true },
  ];
}

// What a key does on a step: 'next', 'back', 'end', 'again', or null (the key is not the tour's).
export function keyAct(key, n) {
  const at = clampStop(n), end = at > TOUR_TOTAL;
  if (key === 'Escape') return 'end';
  if (key === 'Enter') return end ? 'end' : 'next';
  if (key === 'ArrowRight' || key === ' ') return end ? null : 'next';
  if (key === 'ArrowLeft') return at > 1 ? 'back' : null;
  if ((key === 'r' || key === 'R') && end) return 'again';
  return null;
}

// The camera: the page grows a little round the part a stop is about, so moving between stops is a pan, not a cut.
// Returns { k, x, y } for transform `translate(x, y) scale(k)` with its origin at the page's top left.
export function cameraFor(box, k = 1.035) {
  if (!box) return { k: 1, x: 0, y: 0 };
  const cx = box.left + box.width / 2, cy = box.top + box.height / 2;
  return { k, x: Math.round(cx * (1 - k) * 100) / 100, y: Math.round(cy * (1 - k) * 100) / 100 };
}
// A box measured under camera `from`, as it will be under camera `to`.
export function reframe(box, from, to) {
  const left = (box.left - from.x) / from.k, top = (box.top - from.y) / from.k;
  return { left: left * to.k + to.x, top: top * to.k + to.y, width: box.width / from.k * to.k, height: box.height / from.k * to.k };
}

// Where the words go: beside the spotlight on the side with room (right, then below, left, above), kept inside the window.
// box is the spotlight's box, cap the words' size, view the window's size. Returns { left, top, side }.
export function placeCaption(box, cap, view, { gap = 48, margin = 24 } = {}) {
  const { width: W, height: H } = view, cw = Math.min(cap.width, W - 2 * margin), ch = cap.height;
  const clampX = x => Math.max(margin, Math.min(W - cw - margin, x)), clampY = y => Math.max(margin, Math.min(H - ch - margin, y));
  if (!box) return { left: clampX(Math.round(W * 0.08)), top: clampY(Math.round((H - ch) / 2)), side: 'mid' };
  const right = box.left + box.width + gap, below = box.top + box.height + gap;
  const tries = [
    ['right', right, clampY(box.top - 4), W - right - margin >= cw],
    ['below', clampX(box.left), below, H - below - margin >= ch],
    ['left', box.left - gap - cw, clampY(box.top - 4), box.left - gap - margin >= cw],
    ['above', clampX(box.left), box.top - gap - ch, box.top - gap - margin >= ch],
  ];
  if (box.top < 72) tries.unshift(tries.splice(1, 1)[0]); // a part in the bar at the top: the words go under it, with air above them
  const [side, left, top] = tries.find(t => t[3]) ?? ['mid', clampX(Math.round(W * 0.08)), clampY(H - ch - margin)];
  return { left: Math.round(left), top: Math.round(top), side };
}
