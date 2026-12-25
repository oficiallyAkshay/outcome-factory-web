// Voice settings: Whisper's switch and its setup (views/whisper.js). The Mac app keeps the setting and runs the download
// (mac/whisper.swift); it answers through window.ofWhisper while the download runs, and in window.ofApp's whisper.
// The switch turns Whisper on only when a model is on this Mac; without one it opens the setup. Off: Apple's speech again.
import { S, invalidate } from '../core/store.js';
import { send, TYPES } from '../core/bridge.js';
import { register } from '../core/dispatch.js';
import { modelOf } from '../model/whisper.js';

const op = o => send(TYPES.appOp, { op: o });
function get(key) {
  const w = S.app.whisper, m = modelOf(w, key);
  if (!m) return;
  S.whisperSetup = { pick: key, getting: key };
  w.job = { state: 'downloading', model: key, got: 0, total: m.mb * 1e6 }; // until the app's first word
  op(`whisperGet:${key}`);
}

register('whisper', ({ arg }) => {
  const w = S.app?.whisper;
  if (!w) return;
  if (arg === 'on') {
    if (w.on || w.model) { w.on = !w.on; send(TYPES.appSet, { key: 'whisper', value: w.on }); }
    else S.whisperSetup = { pick: w.preset };
  } else if (arg === 'setup') S.whisperSetup = { pick: w.model ?? w.preset };
  else if (arg.startsWith('pick:')) S.whisperSetup = { ...S.whisperSetup, pick: arg.slice(5) };
  else if (arg === 'get') get(S.whisperSetup?.pick ?? w.preset);
  else if (arg.startsWith('retry:')) get(arg.slice(6));
  else if (arg === 'cancel') { w.job = null; S.whisperSetup = S.whisperSetup ? { pick: S.whisperSetup.pick } : null; op('whisperCancel'); }
  else if (arg === 'close') S.whisperSetup = null;
  invalidate();
});

export function installWhisper() {
  globalThis.ofWhisper = w => { if (S.app) S.app.whisper = w; if (S.r.view === 'setup') invalidate(); };
}
