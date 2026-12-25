// Settings > Statuses: read the tracker's statuses, edit a draft, and save only the overrides (model/statuses.js).
// A save takes effect in the engine at once; the page reads the statuses again from its answer.
import { S, invalidate } from '../core/store.js';
import { post, optional } from '../core/api.js';
import { register } from '../core/dispatch.js';
import { statusDraft, statusEdit, statusSave, statusMsg } from '../model/statuses.js';

// 404 or 501: this engine (or its tracker) has no statuses to map, said plainly. Any other failure keeps its reason and a retry.
export async function loadStatuses() {
  try { S.statuses = await optional('statuses'); }
  catch (e) { S.statuses = [404, 405, 501].includes(e.status) ? null : { error: e.message ?? 'no answer' }; }
  invalidate();
}

export async function statusesAct(act, el) {
  const [, what] = act.split(':');
  if (what === 'load') { S.statuses = undefined; invalidate(); return loadStatuses(); }
  if (what === 'undo') { S.sdraft = null; S.smsg = null; return invalidate(); }
  if (what === 'fold') { S.statOpen = !S.statOpen; return invalidate(); }
  if (what === 'save') {
    const req = statusSave(S.sdraft ?? statusDraft(S.statuses), S.statuses);
    S.pending.statuses = true; S.smsg = null; invalidate();
    try { S.statuses = await post('statuses', req.body, 'PUT'); S.sdraft = null; S.smsg = { id: 'statuses', ...statusMsg(null) }; }
    catch (err) { S.smsg = { id: 'statuses', ...statusMsg(err) }; }
    delete S.pending.statuses; return invalidate();
  }
  // A drop-down carries its pick in its value; a switcher chip carries it in its act.
  const edit = el?.tagName === 'SELECT' ? `${act.slice(5)}:${el.value}` : act.slice(5);
  S.sdraft = statusEdit(S.sdraft ?? statusDraft(S.statuses), edit, S.statuses); S.smsg = null; invalidate();
}

register('stat', ({ e, el, act }) => { if (el.tagName === 'SELECT') return false; e.preventDefault(); return statusesAct(act, el); });
register('stat', ({ el, act }) => (el.tagName === 'SELECT' ? statusesAct(act, el) : false), 'change');
