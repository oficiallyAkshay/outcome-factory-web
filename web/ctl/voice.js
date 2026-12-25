// Voice notes in the answer box and the new-goal box. The wave tool starts a recording (the app asks for the microphone and
// speech recognition the first time); its stop button ends it and Cancel drops it. The Mac app records an m4a file and writes
// its transcript with the speech engine of dictation (mac/dictate.swift), and answers through window.ofVoice: { state: 'level',
// level } while it records, 'stopped', then 'end' with { text, audio (base64), type, seconds, levels }, or 'denied' / 'error'
// with why. The note joins the box's files (ctl/attach.js): on send its audio goes to the ticket and its transcript goes in the
// answer's text (ctl/answer.js). A note in a box, or one stored on a ticket, plays here.
import { S, invalidate } from '../core/store.js';
import { send, TYPES } from '../core/bridge.js';
import { register } from '../core/dispatch.js';
import { base } from '../core/api.js';
import { noteOf, GOAL_KEY } from '../model/voice.js';
import { DICTATE_WORDS } from '../model/dictate.js';
import { addTo } from './attach.js';

const recording = () => S.voice?.state === 'rec';

function start(key) {
  S.dict = null; stopPlay(); // one microphone: the app stops a dictation that listens (mac/main.swift)
  if (key !== GOAL_KEY) S.noteOpen[key] = true; // an answer's note opens, so the note shows above its field
  S.voice = { key, state: 'rec', at: Date.now(), levels: [] };
  S.attachMsg = { ...S.attachMsg, [key]: null };
  send(TYPES.voice, { on: true, keep: true });
  invalidate();
}
// The stop button: the app finishes the file and the transcript; the chip says it is writing it.
function stop() {
  send(TYPES.voice, { on: false, keep: true });
  S.voice = { ...S.voice, state: 'writing', stopped: Date.now() };
  invalidate();
}
// Cancel: nothing is kept.
export function cancelVoice() {
  if (S.voice) send(TYPES.voice, { on: false, keep: false });
  S.voice = null; invalidate();
}

// The app's side: the level heard, the stop, the note, or why there is none.
export function voiceHeard(m = {}) {
  const v = S.voice;
  if (!v) return;
  if (m.state === 'level' && v.state === 'rec') { v.levels.push(Number(m.level) || 0); invalidate(); }
  else if (m.state === 'stopped' && v.state === 'rec') { S.voice = { ...v, state: 'writing', stopped: Date.now() }; invalidate(); }
  else if (m.state === 'end') {
    S.voice = null;
    const n = noteOf(m);
    if (!n) { S.attachMsg = { ...S.attachMsg, [v.key]: DICTATE_WORDS.nospeech.replace('Your text is kept.', 'No voice note was kept.') }; return invalidate(); }
    addTo(v.key, [new File([n.bytes], n.name, { type: n.type })], { voice: n.voice });
  } else if (m.state === 'denied' || m.state === 'error') {
    S.voice = null;
    S.attachMsg = { ...S.attachMsg, [v.key]: DICTATE_WORDS[m.error] ?? DICTATE_WORDS.failed };
    invalidate();
  }
}
export function installVoice() { globalThis.ofVoice = voiceHeard; }

// ---- Playback: one player for the page ----
let player = null, playUrl = null;
const freeUrl = () => { if (playUrl) URL.revokeObjectURL?.(playUrl); playUrl = null; };
export function stopPlay() {
  if (player) { player.pause(); player.onended = player.ontimeupdate = player.onloadedmetadata = null; }
  player = null; freeUrl();
  if (S.play) { S.play = null; invalidate(); }
}
// Where a note's sound is: a note in a box is its own file (att:<key>:<index>); a stored one is the engine's copy (blob:<hash>).
function srcOf(id) {
  if (id.startsWith('blob:')) return `${base()}/api/blobs/${encodeURIComponent(id.slice(5))}`;
  const m = id.match(/^att:(.+):(\d+)$/), f = m && S.attach[m[1]]?.[+m[2]];
  if (!f?.file) return null;
  freeUrl(); playUrl = URL.createObjectURL(f.file);
  return playUrl;
}
export function togglePlay(id) {
  if (S.play?.id === id && player) {
    if (S.play.on) player.pause(); else player.play();
    S.play = { ...S.play, on: !S.play.on }; return invalidate();
  }
  stopPlay();
  const src = srcOf(id);
  if (!src) return;
  const a = new Audio(src);
  player = a;
  S.play = { id, t: 0, dur: 0, on: true };
  const upd = () => { if (player !== a) return; S.play = { ...S.play, t: a.currentTime || 0, dur: Number.isFinite(a.duration) ? a.duration : S.play.dur }; invalidate(); };
  a.ontimeupdate = upd; a.onloadedmetadata = upd;
  a.onended = () => { if (player === a) stopPlay(); };
  a.play()?.catch?.(() => { if (player === a) stopPlay(); });
  invalidate();
}

// ---- The controls ----
register('voice', ({ arg }) => { if (recording() && S.voice.key === arg) return stop(); if (recording()) cancelVoice(); start(arg); });
register('voicecancel', () => cancelVoice());
register('voiceplay', ({ arg }) => togglePlay(arg));
