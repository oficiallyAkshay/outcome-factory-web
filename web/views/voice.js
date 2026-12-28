// Voice notes, as the picked media input design draws them:
// the wave tool in the box's footer, the recording footer, and the note's chip (play, its bars, its length and its
// transcript under it). The same chip plays a note stored on a ticket (views/sheet.js). rec: the box's recording, or null:
// { key, state: 'rec' | 'writing', at, levels }. play: what plays now, { id, t, dur, on }.
import { esc } from '../ui/html.js';
import { barsOf, clock, LIVE_BARS, NOTE_BARS } from '../model/voice.js';
import { button } from '../ui/parts.js';

// Thin 1.6 strokes, after Lucide (ISC), as in the study.
const P = {
  wave: '<path d="M2 12h1M6 8v8M10 4v16M14 7v10M18 9v6M22 12h-1"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" stroke="none"/>',
  play: '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
  x: '<path d="M6 6l12 12M18 6L6 18" stroke-width="2.2"/>',
};
const icon = (n, s = 16) => `<svg class="ico" viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true">${P[n]}</svg>`;

// The bars: each one's height from its level, those already played in the accent.
const bars = (levels, played = 0) => `<span class="vwave" aria-hidden="true">${levels.map((v, i) => `<i class="${i < played ? 'p' : ''}" style="height:${4 + Math.round(v * 18)}px"></i>`).join('')}</span>`;

// The wave tool: records a voice note into the box `key`.
export const voiceToolHtml = (key, on) => (on ? `<button type="button" class="attb" data-act="voice:${esc(key)}" aria-label="Record a voice note" title="Record a voice note">${icon('wave')}</button>` : '');

// While the box records: the footer is the stop button, the time and the live bars, and Cancel.
export function recordingHtml(key, rec, now) {
  const secs = (now - rec.at) / 1000;
  return `<div class="vrec" role="status"><button type="button" class="attb on" data-act="voice:${esc(key)}" aria-label="Stop recording" title="Stop recording">${icon('stop')}</button>
    <span class="vgrow"><i class="vdot" aria-hidden="true"></i><span class="vtime">${clock(secs)}</span>${bars(barsOf(rec.levels, LIVE_BARS))}<span class="vh">Recording a voice note</span></span>
    ${button('sm', `data-act="voicecancel:${esc(key)}"`, `Cancel`)}</div>`;
}
export const recording = (key, rec) => rec?.key === key && rec.state === 'rec';

// One note: play or pause, its bars (the played share in the accent), its time, and its transcript under it.
// id: what the player knows it by; tr: the transcript's html; x: the remove button, or ''.
function noteHtml(id, { levels = [], seconds = 0, tr = '', x = '', play = null, cls = '' }) {
  const on = play?.id === id && play.on, at = play?.id === id ? play.t : 0, dur = (play?.id === id && play.dur) || seconds;
  const lv = levels.length ? levels : barsOf([], NOTE_BARS).map(() => 0.3);
  const played = dur ? Math.round((at / dur) * lv.length) : 0;
  const time = play?.id === id && at > 0 ? `${clock(at)} / ${clock(dur)}` : dur ? clock(dur) : '';
  const btn = `<button type="button" class="vplay" data-act="voiceplay:${esc(id)}" aria-label="${on ? 'Pause' : 'Play'} the voice note" title="${on ? 'Pause' : 'Play'}">${icon(on ? 'pause' : 'play', 14)}</button>`;
  return `<div class="vn${cls}" data-voice="${esc(id)}"><div class="vrow">${btn}${bars(lv, played)}<span class="vtime">${time}</span></div>${tr ? `<div class="vtr">${tr}</div>` : ''}${x}</div>`;
}

// A note waiting in the box, at index i of its files.
export function voiceChipHtml(key, f, i, play) {
  const x = `<button type="button" class="atx" data-act="attrm:${esc(key)}:${i}" aria-label="Remove the voice note" title="Remove">${icon('x', 10)}</button>`;
  return noteHtml(`att:${key}:${i}`, { levels: f.voice?.levels ?? [], seconds: f.voice?.seconds ?? 0, tr: esc(f.voice?.transcript ?? ''), x, play });
}
// The note just stopped: its transcript is on its way.
export const writingChipHtml = rec => noteHtml('writing', { levels: barsOf(rec.levels, NOTE_BARS), seconds: ((rec.stopped ?? rec.at) - rec.at) / 1000, tr: '<b>Writing the transcript…</b>' });

// A note stored on a ticket (model/voice.js storedNotes), played from the engine's copy.
export const storedNoteHtml = (n, play) => noteHtml(`blob:${n.hash}`, { tr: n.transcript ? esc(n.transcript) : '', play, cls: ' stored' });
