// The web page card of a question: its changes one at a time, a press for each, and what the engine found once a change is live.
// Pure: the question's body comes in, the card's state and its answer go out. The card shows only while the setting `cards.reviews` is on.
import { pictureOf } from './questions.js';

export const cardOn = s => s?.['cards.reviews'] === true;

// The steps a change takes after the answer, until it is live.
export const STEPS = ['Answer sent', 'Change merged', 'Release out', 'Live'];

const LIVE = ['matches', 'differs', 'not-compared'];
// What the engine found for one change, from `live` on the change: { state, why, before, after, fix }. No `live` yet, or a state
// the card does not know, is "not live yet". `src` turns a stored picture into an address.
export function liveOf(live, src = v => v) {
  if (!live || typeof live !== 'object' || !LIVE.includes(live.state)) return { state: 'pending' };
  const out = { state: live.state };
  if (live.state === 'differs') Object.assign(out, { before: src(live.before) || null, after: src(live.after) || null, fix: String(live.fix ?? '').trim() });
  if (live.state === 'not-compared') out.why = String(live.why ?? '').trim();
  return out;
}

// The steps for one change: a found result means every step is done; before that only the answer is.
export const stepsOf = live => {
  const done = live?.state && live.state !== 'pending' ? STEPS.length : 1;
  return STEPS.map((label, i) => ({ label, done: i < done }));
};

// The changes of a question, each { name, text, page, pairs: [{ label, size, before, after }], live }, with its pictures as addresses.
// A change with no pair that holds both pictures is left out; no change left is null, and the question draws as it does today.
export function changesOf(q, api = '') {
  const src = v => pictureOf(q, v, api);
  const out = (Array.isArray(q?.body?.changes) ? q.body.changes : []).map(c => ({
    name: String(c?.name ?? '').trim(),
    text: String(c?.text ?? '').trim(),
    page: /^https?:\/\//i.test(String(c?.page ?? '').trim()) ? String(c.page).trim() : '',
    pairs: (Array.isArray(c?.pairs) ? c.pairs : []).map(p => ({ label: String(p?.label ?? ''), size: String(p?.size ?? ''), before: src(p?.before), after: src(p?.after) })).filter(p => p.before && p.after),
    live: liveOf(c?.live, src),
  })).filter(c => c.name && c.pairs.length);
  return out.length ? out : null;
}

// The state of the card: the change shown and the press made for each change so far.
export const initCard = () => ({ at: 0, picks: [], send: false });
export const CHOICES = { ship: 'Ship it', keep: 'Keep it as is' };

// A press on the change shown: it is kept, and the card goes to the next change. The last press asks for the one answer.
export function press(st, n, pick) {
  if (!CHOICES[pick]) return st;
  const picks = [...st.picks]; picks[st.at] = pick;
  const last = st.at >= n - 1;
  return { at: last ? st.at : st.at + 1, picks, send: last && Array.from({ length: n }, (_, i) => picks[i]).every(Boolean) };
}
// One change back: its press stays and shows, and a new press replaces it.
export const back = st => ({ at: Math.max(0, st.at - 1), picks: st.picks, send: false });

// The typed answer, or { error }: one choice for every change in `choices`, its words in `text`, and `card` marking it as this card's.
export function pageAnswer(q, changes, st, note = '') {
  if (!q || !changes?.length) return { error: 'no-question' };
  if (changes.some((_, i) => !CHOICES[st.picks[i]])) return { error: 'pick-many' };
  const choices = changes.map((c, i) => ({ change: c.name, choice: st.picks[i] }));
  const lines = choices.map(c => `${c.change}: ${CHOICES[c.choice]}`);
  const words = String(note ?? '').trim();
  return { body: { round: q.round, choice: null, text: [...lines, words].filter(Boolean).join('\n'), card: 'page', choices } };
}

// The compare line, in percent. A pointer or a finger sets it from where it touches; the arrow keys move it by 5 (20 with Shift).
export const lineAt = (clientX, rect) => Math.max(0, Math.min(100, ((clientX - rect.left) / (rect.width || 1)) * 100));
export function moveLine(cur, key, shift = false) {
  const step = shift ? 20 : 5;
  if (key === 'ArrowLeft' || key === 'ArrowDown') return Math.max(0, cur - step);
  if (key === 'ArrowRight' || key === 'ArrowUp') return Math.min(100, cur + step);
  if (key === 'Home') return 0;
  if (key === 'End') return 100;
  return null;
}
