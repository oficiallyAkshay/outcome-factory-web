// Learning: keep, change or retire a lesson: POST /api/lessons/:id with { status } or { text }. The next lesson in the list
// is picked after a keep or a retire, so triage flows.
import { S, invalidate } from '../core/store.js';
import { post, optional, fail, noRoute } from '../core/api.js';
import { register, fallback } from '../core/dispatch.js';
import { lessonList } from '../core/model.js';
import { selFocus } from '../core/mount.js';

// what: 'kept' | 'retired' (a status), 'save' (the edited text), 'edit' | 'cancel' (the editor).
export async function lessonAct(what, id, text) {
  if (what === 'edit') { S.ledit = { id, text: S.lessons.find(l => l.id === id)?.text }; invalidate(); return selFocus('form[data-act="lesson-edit"] textarea'); }
  if (what === 'cancel') { S.ledit = null; return invalidate(); }
  const ids = lessonList().map(l => l.id), nextId = ids[ids.indexOf(id) + 1] ?? ids[ids.indexOf(id) - 1] ?? null;
  if (S.lbusy) return; // one change at a time: a second press while it is sent does nothing
  const body = what === 'save' ? { text } : { status: what };
  S.lbusy = id; invalidate();
  try {
    await post(`lessons/${encodeURIComponent(id)}`, body);
    S.lessons = await optional('lessons');
    S.ledit = null;
    S.lmsg = { id, text: what === 'kept' ? 'Kept. It is used from the next run.' : what === 'retired' ? 'Retired. It is no longer used.' : 'Saved.' };
    if (what !== 'save') S.lesson = nextId;
  } catch (err) {
    S.lmsg = { id, err: true, text: noRoute(err) ? 'Outcome Factory cannot change lessons here yet.' : fail('save', err) };
  }
  S.lbusy = null;
  invalidate();
}

register('ltab', ({ arg }) => { S.ltab = arg; S.lesson = null; S.ledit = null; invalidate(); });
register('lscope', ({ arg }) => { S.lscope = arg; S.lesson = null; invalidate(); });
register('lesson', ({ args: [what, id] }) => lessonAct(what, id));
register('lesson-edit', ({ el }) => lessonAct('save', S.ledit?.id, el.text.value.trim()), 'submit');
fallback(({ e }) => {
  const les = e.target.closest('[data-lesson]');
  if (!les) return false;
  e.preventDefault(); S.lesson = les.dataset.lesson; invalidate(); return true;
});
// The lessons did not load: show the reading state and ask again.
register('lretry', () => { S.lessons = undefined; invalidate(); optional('lessons').then(x => { S.lessons = x; invalidate(); }).catch(() => { S.lessons = null; invalidate(); }); });
