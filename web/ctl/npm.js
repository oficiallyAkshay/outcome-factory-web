// The npm setup card's actions (model/npm-card.js). Set up npm asks the engine to start the setup (POST tickets/{id}/npm); the engine writes
// the steps into the question's body.npm, the page reads them again until the setup is done or failed, and npm's approval page opens once in
// the default browser. Open the browser page opens the same address again. Add note sends a note to the ticket: it answers nothing.
// A failed engine call puts the card away (st.off), so the question shows in today's form and can be answered.
import { S, invalidate } from '../core/store.js';
import { post, writeErr } from '../core/api.js';
import { register } from '../core/dispatch.js';
import { settings } from '../model/owner-settings.js';
import { openQuestion } from '../model/questions.js';
import { npmCardOf, npmRaw, onPhone } from '../model/npm-card.js';
import { reread } from './load.js';
import { sendNote } from './notes.js';
import { openSite } from './preview.js';

const enc = encodeURIComponent;
export const NPM_POLL_MS = 1500, NPM_TIMEOUT_MS = 600000;
const key = id => `npm:${id}`;
const qOf = id => openQuestion(S.detail[id]?.entries ?? []);
const set = (id, v) => { if (v) S.preview[key(id)] = v; else delete S.preview[key(id)]; invalidate(); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
// The card this question shows now, or null.
export const cardFor = id => npmCardOf(qOf(id), { on: settings()['cards.npm'] === true, phone: onPhone(), st: S.preview[key(id)] });

export async function startNpm(id, { wait = sleep, open = openSite } = {}) {
  if (S.preview[key(id)]?.busy) return;
  set(id, { busy: true });
  try {
    await post(`tickets/${enc(id)}/npm`, { round: qOf(id)?.round ?? null });
    let opened = false;
    for (let waited = 0; ; waited += NPM_POLL_MS) {
      await reread(id); invalidate(); // the read changes the question in place, so the card is painted again
      if (!S.preview[key(id)]?.busy) return; // Stop was pressed: the card shows what the engine holds
      const n = npmRaw(qOf(id)), card = cardFor(id);
      if (card?.url && !opened) { opened = true; open(card.url); }
      if (!card || n?.state === 'done' || n?.state === 'failed') return set(id, null);
      if (waited >= NPM_TIMEOUT_MS) return set(id, { off: true });
      await wait(NPM_POLL_MS);
    }
  } catch (err) { set(id, { off: true, err: writeErr(err) }); }
}

// Stop: asks the engine to stop the setup and reads the ticket again. The finished steps stay on the card (the engine keeps them in body.npm).
export async function stopNpm(id) {
  try { await post(`tickets/${enc(id)}/npm/stop`, { round: qOf(id)?.round ?? null }); set(id, null); await reread(id); }
  catch (err) { S.preview[key(id)] = { ...(S.preview[key(id)] ?? {}), say: writeErr(err) }; invalidate(); }
}

// The primary button of the card, also run by Command+Enter.
export async function npmPrimary(id, opts = {}) {
  const c = cardFor(id);
  if (!c?.primary) return;
  if (c.primary.act === 'npmsetup') return startNpm(id, opts);
  if (c.primary.act === 'npmrelease' && c.release) return (opts.open ?? openSite)(c.release);
  if (c.primary.act === 'npmopen' && c.url) (opts.open ?? openSite)(c.url);
}

// Add note: the first press opens the field; with words in it, the next press sends them to the ticket. The card keeps its state.
export async function npmNote(id) {
  const st = S.preview[key(id)] ?? {};
  if (!S.noteOpen[id]) { S.noteOpen[id] = true; return invalidate(); }
  const text = (S.draft[id] ?? '').trim();
  if (!text) { S.preview[key(id)] = { ...st, say: 'Write a note first.' }; return invalidate(); }
  try {
    await sendNote(id, text);
    S.draft[id] = ''; S.noteOpen[id] = false; S.preview[key(id)] = { ...st, say: 'Note sent to the ticket.' };
  } catch (err) { S.preview[key(id)] = { ...st, say: writeErr(err) }; }
  invalidate();
}

register('npmsetup', ({ el }) => startNpm(el.dataset.id));
register('npmstop', ({ el }) => stopNpm(el.dataset.id));
register('npmrelease', ({ el }) => npmPrimary(el.dataset.id));
register('npmopen', ({ el }) => npmPrimary(el.dataset.id));
register('npmnote', ({ arg }) => npmNote(arg));
register('npmlater', ({ el }) => set(el.dataset.id, { ...(S.preview[key(el.dataset.id)] ?? {}), later: true, at: Date.now() }));
// The Not now list's button: the question comes back with its card.
register('notnowopen', ({ el }) => { const { later, at, ...rest } = S.preview[key(el.dataset.id)] ?? {}; set(el.dataset.id, Object.keys(rest).length ? rest : null); });
