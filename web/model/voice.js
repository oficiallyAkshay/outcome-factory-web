// Voice notes in the answer box and the new-goal box: pure.
// The Mac app records the note as an m4a file and writes its transcript with the speech engine that runs dictation
// (mac/dictate.swift). The note waits in the box as a chip; on send its audio goes to the ticket like any other file
// (POST /api/tickets/:id/attachments, which uploads it to the tracker), and its transcript goes in the answer's text, which is
// what the agent reads. A stored note plays back from the ticket (views/sheet.js).

export const VOICE_TYPE = 'audio/mp4';
export const LIVE_BARS = 36; // the bars of the recording strip
export const NOTE_BARS = 48; // the bars of a note's chip (the app sends this many)
export const GOAL_KEY = 'goal'; // the new-goal box's files: its voice notes, whose transcripts join the goal in the prompt

// 14 -> '0:14', 75.4 -> '1:15'.
export function clock(s) {
  const n = Math.max(0, Math.floor(Number(s) || 0));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
}

// The note's file name, from the time it was made: voice-note-2026-12-19-15-04-05.m4a.
export const voiceName = (now = Date.now()) => `voice-note-${new Date(now).toISOString().slice(0, 19).replace(/[T:]/g, '-')}.m4a`;

// A stored file is a voice note when it is audio.
export const isAudio = ({ name = '', type = '' } = {}) => /^audio\//.test(type) || /\.(m4a|mp3|wav|aac|caf)$/i.test(name);

// The base64 the app sends, as bytes.
export const bytesOf = b64 => Uint8Array.from(atob(String(b64 ?? '')), c => c.charCodeAt(0));

// The app's end message as the note the box keeps: { name, type, bytes, voice: { transcript, seconds, levels } }; null when it
// holds no audio or no words.
export function noteOf(m = {}, now = Date.now()) {
  const transcript = String(m.text ?? '').trim();
  if (!m.audio || !transcript) return null;
  const levels = (Array.isArray(m.levels) ? m.levels : []).map(v => Math.max(0, Math.min(1, Number(v) || 0)));
  return { name: voiceName(now), type: m.type || VOICE_TYPE, bytes: bytesOf(m.audio), voice: { transcript, seconds: Math.max(0, Number(m.seconds) || 0), levels } };
}

// The text that goes with the files: the typed words, then each voice note's transcript on its own lines. The agent reads this
// text, never the audio.
export function withTranscripts(text = '', items = []) {
  const notes = (items ?? []).filter(f => f?.voice?.transcript).map(f => `Voice note (${f.name}): ${f.voice.transcript}`);
  return [String(text ?? '').trim(), ...notes].filter(Boolean).join('\n\n');
}

// The new-goal box's words for its prompt: the goal, its voice notes' transcripts, and the names of its other files, which the
// copied prompt cannot carry, so the person attaches them where they paste it.
export function goalText(text = '', items = []) {
  const files = (items ?? []).filter(f => f && !f.voice).map(f => f.name);
  return [withTranscripts(text, items), files.length ? `Files to attach: ${files.join(', ')}` : ''].filter(Boolean).join('\n\n');
}

// The bars to draw: `n` of them, each 0 to 1, from the levels heard (the newest last). Fewer levels than bars leave the first
// ones at rest.
export function barsOf(levels = [], n = LIVE_BARS) {
  const xs = (levels ?? []).slice(-n).map(v => Math.max(0, Math.min(1, Number(v) || 0)));
  return [...Array(Math.max(0, n - xs.length)).fill(0), ...xs];
}

// The voice notes stored on a ticket (its `attachment` entries that are audio), oldest first, each with its transcript: the line
// "Voice note (<name>): <words>" of the answer or note that went with it, or '' when none names it.
export function storedNotes(entries = []) {
  const texts = (entries ?? []).map(e => String(e?.body?.text ?? '')).filter(Boolean);
  return (entries ?? []).filter(e => e?.kind === 'attachment' && e.body?.hash && isAudio(e.body)).map(e => {
    const name = String(e.body.name ?? ''), lead = `Voice note (${name}): `;
    const line = texts.flatMap(t => t.split('\n\n')).find(l => l.startsWith(lead));
    return { name, hash: String(e.body.hash), at: e.at ?? null, transcript: line ? line.slice(lead.length).trim() : '' };
  });
}
