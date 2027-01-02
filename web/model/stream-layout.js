// A work stream graph's layout as the engine keeps it (GET /api/streams/:id/layout): cards { outcomeId: { x, y, w, h } }, frames
// { id: { title, x, y, w, h, members: [outcomeId] } } and notes { outcomeId: { text, w, h } }. Pure: which graph level it belongs to,
// and what the graph draws from it. The graph names an outcome card `o:<id>`.
import { PAD as FRAME_PAD } from './frames.js';

// The work stream of a graph level: the all-outcomes graph of one work stream (not nested). Every other level keeps its layout in
// this browser (core/persist.js).
export const streamOf = scope => /^all:([^:]+):[^:]+$/.exec(scope ?? '')?.[1] ?? null;
// The engine keeps spots in the units of a card KEPT_W wide, the width cards had when layouts were first saved. The page draws a wider
// card, so it stretches every x and width by the same ratio as it reads them, and shrinks them back as it writes: cards and frames that
// stood clear of each other still do, and an older page reads the same layout. k: the page's card width / KEPT_W.
export const KEPT_W = 420;
const across = (item, to) => (item ? { ...item, ...(Number.isFinite(item.x) ? { x: to(item.x, 'x') } : {}), ...(Number.isFinite(item.w) ? { w: to(item.w, 'w') } : {}) } : item);
// Kept to a millionth, finer than it is read, so a spot comes back exactly as it was put. x goes up and w goes down, so two frames that
// touch never overlap by a rounding (the engine refuses frames that overlap).
export const toKept = (item, cardW) => across(item, (v, d) => (d === 'x' ? Math.ceil : Math.floor)((v * KEPT_W * 1e6) / cardW) / 1e6);
export const fromKept = (items, cardW) => Object.fromEntries(Object.entries(items ?? {}).map(([id, item]) => [id, across(item, v => Math.round((v * cardW * 100) / KEPT_W) / 100)]));
export const cardId = oid => `o:${oid}`;
// The engine keeps outcome cards only: a work stream graph keeps the spot of its other cards (the root, another work stream's stub) in
// this browser, under a scope of its own that no old-layout move reads (streamOf answers null for it).
export const nodeScope = scope => `${scope}:nodes`;
export const outcomeOf = id => (String(id).startsWith('o:') ? String(id).slice(2) : null);
// A note about the whole work stream is kept in the layout's notes under `stream:<n>` (n counts up as they are added): an id no
// outcome has, so every reader that takes a note's id as an outcome's skips it. Its header lists them in the order added.
export const isStreamNote = id => /^stream:\d+$/.test(String(id));
export const nextStreamNoteId = notes => `stream:${Math.max(0, ...Object.keys(notes ?? {}).filter(isStreamNote).map(k => +k.slice(7))) + 1}`;

// What the graph draws: the stored spots by card id, the frames (with their ids) with their members as card ids, and each card's note by card id.
// A frame carries its text `size`, and noteSizes holds each note's (M when the engine keeps none).
export function viewOf(layout) {
  const saved = Object.fromEntries(Object.entries(layout?.cards ?? {}).map(([o, c]) => [cardId(o), [c.x, c.y]]));
  // fit: the frame's bottom sits no lower than its cards' kept bottom and the room under them, so it was fitted round them (also round a
  // card kept open), not sized larger by hand. It is drawn round its cards as they are now (graph/layout.js fitFrames).
  const bottoms = f => (f.members ?? []).map(o => layout.cards?.[o]).filter(c => c?.h).map(c => c.y + c.h);
  const fit = f => { const b = bottoms(f); return b.length > 0 && f.y + f.h <= Math.max(...b) + FRAME_PAD; };
  const frames = Object.entries(layout?.frames ?? {}).map(([id, f]) => ({ ...f, id, members: (f.members ?? []).map(cardId), size: textSize(f.size), fit: fit(f) }));
  const all = Object.entries(layout?.notes ?? {}).filter(([, n]) => n?.text);
  const streamNotes = all.filter(([o]) => isStreamNote(o)).map(([id, n]) => ({ id, text: n.text })).sort((a, b) => +a.id.slice(7) - +b.id.slice(7));
  const kept = all.filter(([o]) => !isStreamNote(o));
  const notes = Object.fromEntries(kept.map(([o, n]) => [cardId(o), n.text])), noteSizes = Object.fromEntries(kept.map(([o, n]) => [cardId(o), textSize(n.size)]));
  return { saved, frames, notes, noteSizes, streamNotes };
}
// The text size of a frame's name and of a card's note: S, M, L or XL; new text, and an item with none kept, is M.
export const TEXT_SIZES = ['S', 'M', 'L', 'XL'];
export const textSize = v => (TEXT_SIZES.includes(v) ? v : 'M');
// A note under an outcome card holds at most 80 characters (the engine refuses more). What is kept of typed text: one line, its
// spaces evened, cut at 80 characters (counted as the engine counts them, so an emoji is one). Empty: the note is removed.
export const NOTE_MAX = 80;
export const noteText = raw => [...String(raw ?? '').replace(/\s+/g, ' ').trim()].slice(0, NOTE_MAX).join('').trim();
// The note of a whole work stream is one Markdown text of at most STREAM_NOTE_MAX characters (counted as the engine counts them, so an emoji is
// one), new lines and spaces kept as typed: it never goes through noteText, which flattens and cuts. Its card is STREAM_NOTE_W x STREAM_NOTE_H.
export const STREAM_NOTE_MAX = 4000, STREAM_NOTE_W = 320, STREAM_NOTE_H = 160, STREAM_NOTE_NEAR = 200;
export const streamNoteLen = text => [...String(text ?? '')].length;
export const streamNoteRaw = raw => String(raw ?? '').replace(/\r\n?/g, '\n');
// A stream with several stored notes shows them as one, in the order added, each on its own line. A later note whose whole text is already
// a block of lines of what came before it (a joining save that stopped half way) is left out, so no words show twice.
export function joinStreamNotes(texts) {
  let out = '';
  for (const raw of texts) {
    const t = streamNoteRaw(raw);
    if (!t.trim() || `\n${out}\n`.includes(`\n${t}\n`)) continue;
    out = out ? `${out}\n${t}` : t;
  }
  return out;
}
// The stored cards no frame holds: the ones Reset layout puts back in their automatic spots.
export const looseOf = ({ saved, frames }) => Object.keys(saved).filter(id => !frames.some(f => f.members.includes(id)));
export const isEmpty = l => !['cards', 'frames', 'notes'].some(k => Object.keys(l?.[k] ?? {}).length);
// The outcomes a frame held in `was` that no frame holds in `now`: their frame is gone.
export function unframed(was, now) {
  const held = l => new Set(Object.values(l?.frames ?? {}).flatMap(f => f.members ?? []));
  const after = held(now);
  return [...held(was)].filter(o => !after.has(o));
}
// A frame as the engine keeps it: only its fields, its members as outcome ids, and its name's text size when not M (the engine's default).
export const storedFrame = f => ({ title: f.title ?? '', x: f.x, y: f.y, w: f.w, h: f.h, members: f.members.map(outcomeOf).filter(Boolean), ...(textSize(f.size) !== 'M' ? { size: textSize(f.size) } : {}) });
