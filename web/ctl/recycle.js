// The window lets go of its page memory. A page open for a day gathers heap that only a new page frees, so the Mac app reloads a page
// nobody is using (mac/main.swift recycleIfIdle). Just before, it asks the page to keep what a reload would lose: the typed drafts and
// the open note boxes. The route is kept by the router, and the reads come back from the engine. The keepsake is read once.
import { S } from '../core/store.js';
import { KEYS, session, getJson, setJson, remove } from '../core/persist.js';

const filled = o => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v));

export function keepPlace(store = session()) {
  const draft = filled(S.draft), noteOpen = filled(S.noteOpen);
  if (Object.keys(draft).length || Object.keys(noteOpen).length) setJson(KEYS.kept, { draft, noteOpen }, store); else remove(KEYS.kept, store);
}

export function restorePlace(store = session()) {
  const k = getJson(KEYS.kept, null, store);
  remove(KEYS.kept, store);
  if (!k || typeof k !== 'object') return;
  Object.assign(S.draft, k.draft ?? {}); Object.assign(S.noteOpen, k.noteOpen ?? {});
}
