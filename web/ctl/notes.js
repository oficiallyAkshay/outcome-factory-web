// A ticket's note, its redo and its wide view: the forms in the ticket sheet.
import { S, invalidate } from '../core/store.js';
import { post, writeErr, noRoute } from '../core/api.js';
import { register } from '../core/dispatch.js';
import { selFocus } from '../core/mount.js';
import { load, reread, readDetail, loadDetailsAndDraw } from './load.js';

const enc = encodeURIComponent;

// A note to a ticket. An engine without the notes route takes the same note as an event.
export async function sendNote(id, text, onState) {
  try { await post(`tickets/${enc(id)}/notes`, { text }); }
  catch (err) {
    if (!noRoute(err)) throw err;
    await post('events', { key: `ui:note:${id}:${Date.now()}`, source: 'ui', type: 'note', ticket: id, payload: { text } });
  }
  await reread(id);
  onState?.();
}

export async function submitNote(id, text) {
  if (!text) { S.note = { state: 'err', msg: 'Write a note first.' }; return invalidate(); }
  S.note = { draft: text, state: 'busy', msg: 'Sending…' }; invalidate();
  try { await sendNote(id, text); S.note = { state: 'ok', msg: 'Sent. Outcome Factory reads it at its next check.' }; }
  catch (err) { S.note = { draft: text, state: 'err', msg: writeErr(err) }; }
  return load().then(() => invalidate());
}

// Send a ticket back to work: the new answer to a round, or what should change.
export async function submitRedo(id, text, round) {
  if (!text) { S.redo = { ...S.redo, open: true, state: 'err', msg: round ? 'Write the new answer first.' : 'Say what should change first.' }; return invalidate(); }
  S.redo = { round, draft: text, state: 'busy', msg: 'Sending…' }; invalidate();
  try {
    await post(`tickets/${enc(id)}/redo`, { text: round ? `Change the answer to round ${round}: ${text}` : text });
    S.redo = { state: 'ok', msg: 'Sent back to work. It runs again when a slot is free.' };
    await readDetail(id);
  } catch (err) { S.redo = { round, draft: text, open: true, state: 'err', msg: err.status === 409 ? 'A run is going. Wait for it, or stop it first.' : writeErr(err) }; }
  return load().then(() => invalidate());
}

register('note', ({ el }) => submitNote(S.r.ticket, el.text.value.trim()), 'submit');
register('redo', ({ el }) => submitRedo(S.r.ticket, el.text.value.trim(), el.round ? Number(el.round.value) : null), 'submit');
register('redo', ({ arg }) => {
  if (arg === 'cancel') { S.redo = {}; return invalidate(); }
  if (!arg.startsWith('round:')) return false;
  S.redo = { round: Number(arg.slice(6)) }; invalidate(); selFocus('form.rch textarea');
});
register('tmodal', ({ arg, el, e }) => {
  if (arg === 'open') { S.tmodal = true; return invalidate(); }
  if (arg === 'close' || (arg === 'back' && e.target === el)) { S.tmodal = false; S.redo = {}; return invalidate(); }
  return false;
});
register('reopen', () => { delete S.detail[S.r.ticket]; return loadDetailsAndDraw(); });
