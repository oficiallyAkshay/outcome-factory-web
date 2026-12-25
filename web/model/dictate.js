// Dictation in the answer box and the new-goal box: the Mac app turns speech into text on the Mac (mac/dictate.swift) and sends
// the whole text heard so far; the page puts it in the field at the cursor, in place of what was selected when the mic started.

// at: the field when the mic started ({ value, start, end }); heard: the words so far. The words go between the text before the
// cursor and the text after it, with one space on each side where a word would touch them. Returns the new value and the caret
// (just after the words).
export function spliced(at, heard) {
  const v = String(at?.value ?? ''), s = Math.max(0, Math.min(at?.start ?? v.length, v.length)), e = Math.max(s, Math.min(at?.end ?? s, v.length));
  const words = String(heard ?? '').trim();
  const before = v.slice(0, s), after = v.slice(e);
  if (!words) return { value: before + after, caret: s };
  const lead = before && !/\s$/.test(before) ? ' ' : '';
  const tail = after && !/^[\s.,;:!?)]/.test(after) ? ' ' : '';
  return { value: before + lead + words + tail + after, caret: before.length + lead.length + words.length };
}

// What the box says under it when dictation cannot run. Typing always still works.
export const DICTATE_WORDS = {
  mic: 'Outcome Factory cannot use the microphone.',
  speech: 'Outcome Factory cannot use speech recognition.',
  nospeech: 'No speech heard. Your text is kept.',
  unavailable: 'Speech to text on this Mac is not available for your language.',
  failed: 'Dictation stopped. Your text is kept.',
};
// The two refusals are fixed in System Settings; the others can try again.
export const deniedOf = why => why === 'mic' || why === 'speech';
