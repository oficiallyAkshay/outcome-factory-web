// Files in the answer box and the goal box: paste, drag, the + menu (Pictures or files, Grab a screen region), remove, and the
// send. A box is the answer footer (.qans) or names its key with data-attach (views/attach.js); the list is S.attach[key] (model/attach.js). On send, each file
// goes to the engine, one request each, as its own bytes; the engine uploads it to the ticket in the tracker and gives it to the agent.
import { S, invalidate } from '../core/store.js';
import { postFile, fail } from '../core/api.js';
import { send, TYPES } from '../core/bridge.js';
import { register, on } from '../core/dispatch.js';
import { addFiles, removeAt } from '../model/attach.js';
import { noteOf } from '../model/voice.js';

const enc = encodeURIComponent;
const urlOf = f => (f.kind === 'image' && globalThis.URL?.createObjectURL ? { url: URL.createObjectURL(f.file) } : {});
const drop = f => { if (f.url) URL.revokeObjectURL?.(f.url); };

// Add files to a box; a file the caps refuse says why under the chips.
export function addTo(key, files, opts = {}) {
  const { list, refused } = addFiles(S.attach[key], [...(files ?? [])], opts);
  S.attach = { ...S.attach, [key]: list.map(f => (f.url || f.kind !== 'image' ? f : { ...f, ...urlOf(f) })) };
  S.attachMsg = { ...S.attachMsg, [key]: refused.length ? `Not added: ${refused.join('; ')}.` : null };
  S.attachMenu = null; invalidate();
}
export function removeFrom(key, i) {
  const list = S.attach[key] ?? [];
  if (list[i]) drop(list[i]);
  S.attach = { ...S.attach, [key]: removeAt(list, i) };
  S.attachMsg = { ...S.attachMsg, [key]: null }; invalidate();
}

// Send every file of a box to the ticket. A file sent leaves the box; the first that fails stops the send, stays, and says why
// (thrown, so the caller does not send the answer without it). An engine too old for the route says so.
let sending = 0; // the uploads under way: one keeps a hidden window awake (ctl/sleep.js)
export const uploading = () => sending > 0;
export async function uploadAll(ticket, key) {
  sending++;
  try { await sendAll(ticket, key); } finally { sending--; }
}
// The engine's own refusal already says which file ("Could not send x.png: the file is empty."): it is said as it came, never wrapped twice.
const reasonOf = (f, err) => (/^Could not /.test(err.message) ? err.message : fail(`send ${f.name}`, err));
async function sendAll(ticket, key) {
  for (const f of [...(S.attach[key] ?? [])]) {
    try { await postFile(`tickets/${enc(ticket)}/attachments?name=${enc(f.name)}`, f.file, f.type); }
    catch (err) {
      const msg = err.status === 405 || (err.status === 404 && !/no ticket/.test(err.message)) ? 'Could not send the files: this engine cannot take files yet. Update Outcome Factory.' : reasonOf(f, err);
      S.attachMsg = { ...S.attachMsg, [key]: msg }; invalidate();
      throw Object.assign(new Error(msg), { attach: true });
    }
    drop(f);
    S.attach = { ...S.attach, [key]: (S.attach[key] ?? []).filter(x => x !== f) };
  }
  S.attachMsg = { ...S.attachMsg, [key]: null };
}
export const hasFiles = key => !!S.attach[key]?.length;

// The Mac app's answer to a grab: { key, name, type, data } with the PNG as base64, or { key } when the person pressed Esc.
export function grabbed(m = {}) {
  if (!m.key || !m.data) return;
  const bytes = Uint8Array.from(atob(m.data), c => c.charCodeAt(0));
  addTo(m.key, [new File([bytes], m.name ?? 'screen-region.png', { type: m.type ?? 'image/png' })], { grab: true });
}

// Test mode of the Mac app (off unless it is launched with OF_TEST_GRAB): the app's region arrives like a real grab, for the ticket's box, and
// is sent at once through the same upload. The result goes to the console for the run that started it.
export async function testGrab(m = {}) {
  if (!m.ticket || !m.data) return;
  grabbed({ ...m, key: m.ticket });
  // A hidden app starts before its engine answers: a refused send waits and goes again (the file stays in the box), up to `tries` times.
  const tries = m.tries ?? 25, pause = m.pause ?? 3000;
  for (let i = 1; ; i++) {
    try { await uploadAll(m.ticket, m.ticket); console.log(`of-test-grab sent ${m.name}`); return; }
    catch (err) {
      if (i >= tries) { console.log(`of-test-grab failed ${err.message}`); return; }
      await new Promise(r => setTimeout(r, pause));
    }
  }
}

// Voice-note test mode of the Mac app (off unless it is launched with OF_VOICE_TEST_AUDIO and OF_VOICE_TEST_TICKET): the app hands over
// the sound file as a finished note, with no click. It joins the ticket's box like a recorded one and is sent at once, the same way.
export async function testVoice(m = {}) {
  if (!m.ticket) return;
  const n = noteOf(m);
  if (!n) return console.log('of-test-voice failed no note');
  addTo(m.ticket, [new File([n.bytes], n.name, { type: n.type })], { voice: n.voice });
  try { await uploadAll(m.ticket, m.ticket); console.log(`of-test-voice sent ${n.name}`); }
  catch (err) { console.log(`of-test-voice failed ${err.message}`); }
}

// ---- The controls ----------------------------------------------------------------------------------------------------------
register('attmenu', ({ arg }) => { S.attachMenu = S.attachMenu === arg ? null : arg; invalidate(); });
register('attpick', ({ arg }) => { S.attachMenu = null; invalidate(); [...(globalThis.document?.querySelectorAll('[data-attach-input]') ?? [])].find(x => x.dataset.attachInput === arg)?.click(); });
register('attgrab', ({ arg }) => { S.attachMenu = null; invalidate(); send(TYPES.grab, { key: arg }); });
register('attrm', ({ args }) => removeFrom(args.slice(0, -1).join(':'), +args.at(-1)));

// The file picker's pick.
on('change', e => { const key = e.target?.dataset?.attachInput; if (!key) return; addTo(key, e.target.files); e.target.value = ''; });
// The box an event is in: the answer footer (.qans, keyed by its file input) or a box that names its key with data-attach.
const boxEl = e => e.target?.closest?.('.qans, [data-attach]') ?? null;
// A shut note has no file input: its key is then the question id on the form around it.
const boxOf = e => { const b = boxEl(e); return b?.dataset.attach ?? b?.querySelector('[data-attach-input]')?.dataset.attachInput ?? (b?.classList?.contains('qans') ? b.closest('form[data-id]')?.dataset.id : null) ?? null; };
// Files pasted or dropped on an answer box open its note, so the files never show without it; the goal box has no note to open.
const noteFor = (e, key) => { if (boxEl(e)?.classList?.contains('qans')) S.noteOpen[key] = true; };
// A paste with files in it (a copied picture, a screenshot): the files join the box; text pastes as text.
on('paste', e => {
  const key = boxOf(e), files = [...(e.clipboardData?.files ?? [])];
  if (!key || !files.length) return;
  e.preventDefault(); noteFor(e, key); addTo(key, files);
});
// A file dragged over a box: the drop zone shows; leaving the box or dropping hides it.
const carriesFiles = e => [...(e.dataTransfer?.types ?? [])].includes('Files');
on('dragover', e => {
  const key = boxOf(e);
  if (!key || !carriesFiles(e)) return;
  e.preventDefault();
  if (S.attachDrag !== key) { S.attachDrag = key; invalidate(); }
});
on('dragleave', e => {
  const box = boxEl(e);
  if (!box || box.contains?.(e.relatedTarget)) return;
  if (S.attachDrag) { S.attachDrag = null; invalidate(); }
});
on('drop', e => {
  const key = boxOf(e);
  if (!key) return;
  e.preventDefault(); S.attachDrag = null;
  if (e.dataTransfer?.files?.length) noteFor(e, key);
  addTo(key, e.dataTransfer?.files);
});
