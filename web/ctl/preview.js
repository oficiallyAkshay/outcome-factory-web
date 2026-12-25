// The question's site preview: Start preview, Open and Stop. The engine starts a preview of the site at the question's commit
// (POST tickets/{id}/preview; DELETE stops it); the question's body.preview says where it is: idle, starting, ready (with its address)
// or failed. When a preview the person started is ready, the site opens once in the default browser, as the page button does.
import { S, invalidate } from '../core/store.js';
import { post, writeErr } from '../core/api.js';
import { register } from '../core/dispatch.js';
import { openQuestion, previewOf } from '../model/questions.js';
import { reread } from './load.js';

const enc = encodeURIComponent;
export const PREVIEW_POLL_MS = 1500, PREVIEW_TIMEOUT_MS = 180000;
const nowOf = id => previewOf(openQuestion(S.detail[id]?.entries ?? []));
const set = (id, v) => { if (v) S.preview[id] = v; else delete S.preview[id]; invalidate(); };
// One link out, like the Open page link: the app's webview hands a new-tab link to the system browser.
export function openSite(href) {
  const a = globalThis.document?.createElement?.('a');
  if (!a) return false;
  Object.assign(a, { href, target: '_blank', rel: 'noopener' }); a.click(); return true;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function startPreview(id, { wait = sleep, open = openSite } = {}) {
  if (S.preview[id]?.busy) return;
  const q = openQuestion(S.detail[id]?.entries ?? []);
  set(id, { busy: 'starting' });
  try {
    await post(`tickets/${enc(id)}/preview`, { round: q?.round ?? null });
    for (let waited = 0; ; waited += PREVIEW_POLL_MS) {
      await reread(id);
      const p = nowOf(id);
      if (p?.state === 'ready' && p.href) { set(id, null); open(p.href); return; }
      if (p?.state === 'failed') return set(id, null); // the question's own preview now says why
      if (waited >= PREVIEW_TIMEOUT_MS) return set(id, { err: 'The preview took too long to start.' });
      await wait(PREVIEW_POLL_MS);
    }
  } catch (err) { set(id, { err: writeErr(err) }); }
}
export async function stopPreview(id) {
  if (S.preview[id]?.busy) return;
  set(id, { busy: 'stopping' });
  try { await post(`tickets/${enc(id)}/preview`, {}, 'DELETE'); await reread(id); set(id, null); }
  catch (err) { set(id, { err: writeErr(err) }); }
}
register('previewstart', ({ el }) => startPreview(el.dataset.id));
register('previewstop', ({ el }) => stopPreview(el.dataset.id));
