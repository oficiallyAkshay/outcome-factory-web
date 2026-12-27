// The sign-in card of a question (views/question.js signInHtml): Open <site> and Check now.
// Open <site> opens the sign-in address the engine's settings gave (body.cause.url, https only: model/questions.js signInOf), never an
// address from the question's text, in the owner's own Chrome: inside the app the Mac app is asked by name (bridge message chrome); in a
// browser the link opens as any link does. Check now asks the engine to look again (POST tickets/{id}/signin-look); the card closes by itself.
import { S, invalidate } from '../core/store.js';
import { post, writeErr } from '../core/api.js';
import { register } from '../core/dispatch.js';
import { send, inApp, TYPES } from '../core/bridge.js';
import { openQuestion, signInOf } from '../model/questions.js';
import { reread } from './load.js';

const enc = encodeURIComponent;
const key = id => `si:${id}`;
const setSt = (id, f) => { S.preview[key(id)] = { ...S.preview[key(id)], ...f }; invalidate(); };
const sign = id => signInOf(openQuestion(S.detail[id]?.entries ?? []));
// Opens the site's sign-in address in Chrome. false when the question holds no trusted address. open: a stand-in for the app's call.
export function openSignIn(id, { open = u => send(TYPES.chrome, { url: u }) } = {}) {
  const s = sign(id);
  if (!s) return false;
  open(s.href); setSt(id, { opened: true, err: null });
  return true;
}
export async function checkSignIn(id) {
  if (S.preview[key(id)]?.busy || !sign(id)) return;
  setSt(id, { busy: true, err: null });
  try { await post(`tickets/${enc(id)}/signin-look`, { round: openQuestion(S.detail[id]?.entries ?? [])?.round ?? null }); await reread(id); setSt(id, { busy: false, looked: true }); }
  catch (err) { setSt(id, { busy: false, err: writeErr(err) }); }
}
register('chromeopen', ({ e, el }) => {
  const id = el.dataset.id;
  if (!sign(id)) { e.preventDefault(); return; }
  if (inApp()) { e.preventDefault(); openSignIn(id); } else setSt(id, { opened: true }); // a browser follows the link itself
});
register('signincheck', ({ el }) => checkSignIn(el.dataset.id));
