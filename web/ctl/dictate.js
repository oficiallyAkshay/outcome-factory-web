// Dictation: the mic of the answer box and the new-goal box. A click starts it (the app asks for the microphone and speech
// recognition the first time), a second click stops it. The app turns speech into text on the Mac (mac/dictate.swift) and sends the
// whole text heard so far through window.ofDictate: { state: 'text', text }, then 'end'; 'denied' or 'error' with why. The words go
// into the field at the cursor (model/dictate.js), and typing in the field ends the dictation and keeps what is there.
import { S, invalidate } from '../core/store.js';
import { send, TYPES } from '../core/bridge.js';
import { register, on } from '../core/dispatch.js';
import { $, focusAfterPaint, setField } from '../core/mount.js';
import { spliced } from '../model/dictate.js';
import { cancelVoice } from './voice.js';

export const GOAL_FIELD = 'goal-text';
// Whose text a field holds: the goal's field is the new outcome's; an answer field is its ticket's draft.
const ownerOf = el => (el.id === GOAL_FIELD ? null : el.closest('form')?.dataset.id || S.r.ticket);
function keep({ fid, owner }, value) { if (fid === GOAL_FIELD) S.form.title = value; else if (owner) S.draft[owner] = value; }
const listening = () => S.dict?.state === 'on';

function start(fid) {
  const el = $(fid);
  if (!el) return;
  const owner = ownerOf(el), n = el.value.length;
  if (S.voice) cancelVoice(); // one microphone: a voice note that records stops
  if (el.hidden && owner) S.noteOpen[owner] = true; // the answer's written field opens on the next draw, with the words in it
  S.dict = { fid, owner, at: { value: el.value, start: el.hidden ? n : el.selectionStart ?? n, end: el.hidden ? n : el.selectionEnd ?? n }, state: 'on' };
  send(TYPES.dictate, { on: true });
  invalidate();
  focusAfterPaint(() => $(fid));
}
export function stopDictation() {
  if (listening()) send(TYPES.dictate, { on: false });
  S.dict = null; invalidate();
}

// The app's side: what it heard, and how it ended.
export function heard(m = {}) {
  const d = S.dict;
  if (!d) return;
  if (m.state === 'text' && d.state === 'on') {
    const { value, caret } = spliced(d.at, m.text);
    if (!setField(d.fid, value, caret)) return stopDictation(); // the box closed while it listened
    keep(d, value);
  } else if (m.state === 'end') { S.dict = null; invalidate(); }
  else if (m.state === 'denied' || m.state === 'error') { S.dict = { fid: d.fid, owner: d.owner, state: m.state, why: m.error ?? null }; invalidate(); }
}
export function installDictate() { globalThis.ofDictate = heard; }

register('dictate', ({ arg }) => {
  if (listening() && S.dict.fid === arg) return stopDictation();
  if (listening()) send(TYPES.dictate, { on: false });
  start(arg);
});
// Open System Settings where the microphone or speech recognition is allowed.
register('dictfix', ({ arg }) => send(TYPES.appOp, { op: arg === 'speech' ? 'speechSettings' : 'micSettings' }));
// The goal's field keeps its words as they are typed (the prompt reads them).
register('goaltext', ({ e }) => { S.form.title = e.target.value; }, 'input');
// Typing in the field it types into ends the dictation; the text stays as it is.
on('input', e => { if (listening() && e.target?.id === S.dict.fid) stopDictation(); });
