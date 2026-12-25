// New outcome: the planner chat, the form it fills, and saving. The intake: each message goes to the planner as AI SDK UI messages and
// comes back as a UI message stream. An answer to the open question closes it first. A proposal fills the form, which the person edits in
// place before Start. Older engines: the JSON planner route, in the same message shape; no planner at all: the plain form.
import { S, invalidate, blankForm } from '../core/store.js';
import { post, plannerStream, fail, writeErr, noRoute } from '../core/api.js';
import { go, here, still } from '../core/router.js';
import { register, on } from '../core/dispatch.js';
import { selFocus } from '../core/mount.js';
import { COPIED_MS } from '../core/timing.js';
import { filingPlan, faultRows } from '../model/tickets.js';
import { soonPrompt } from '../model/prompt.js';
import { goalText, GOAL_KEY } from '../model/voice.js';

import { userMsg, readStream, fromJsonPlan, answer, openAsk, proposal } from '../uistream.js';
import { load } from './load.js';

export async function chat(text) {
  if (!text || S.busy) return;
  const q = openAsk(S.msgs);
  S.msgs = [...(q ? answer(S.msgs, q.toolCallId, text) : S.msgs), userMsg(text)];
  S.busy = true; S.newMsg = null; invalidate();
  const outcome = { title: S.form.title, lines: S.form.lines.filter(Boolean), plan: S.form.plan.filter(p => p.text.trim()) };
  const done = m => { S.msgs = [...S.msgs.filter(x => x !== S.chatLive), m]; S.chatLive = null; const p = proposal([m]); if (p) fillForm(p.input); };
  try {
    const r = await plannerStream({ outcome, messages: S.msgs });
    if (r.status === 404 || r.status === 405) await chatJson(text, outcome, done);
    else if (r.status === 501) S.planner = false;
    else if (!r.ok) { const j = await r.json().catch(() => ({})); throw Object.assign(new Error(j.error ?? `HTTP ${r.status}`), { status: r.status }); }
    else { S.planner = true; done(await readStream(r, m => { S.msgs = [...S.msgs.filter(x => x !== S.chatLive), (S.chatLive = m)]; invalidate(); })); }
  } catch (err) { S.msgs = [...S.msgs.filter(x => x !== S.chatLive), { id: `e${Date.now()}`, role: 'assistant', parts: [], error: fail('ask the planner', err) }]; S.chatLive = null; }
  S.busy = false; invalidate();
}
async function chatJson(text, outcome, done) {
  try {
    const history = S.msgs.flatMap(m => m.parts.filter(p => p.type === 'text').map(p => ({ me: m.role === 'user', text: p.text })));
    const r = await post('planner', { outcome, message: text, history });
    S.planner = true;
    if (r.lessons?.length) S.form.lessons = [...new Set([...S.form.lessons, ...r.lessons])];
    done(fromJsonPlan(r, `j${Date.now().toString(36)}`));
  } catch (err) { if (noRoute(err) || err.status === 501) S.planner = false; else throw err; }
}
// A proposal replaces the title, the lines and the plan; the person's later edits stay until the next proposal.
export function fillForm(p) {
  if (p.title) S.form.title = p.title;
  if (p.lines?.length) S.form.lines = [...p.lines];
  if (p.plan?.length) S.form.plan = p.plan.map(x => ({ text: x.text, after: x.after, job: x.job }));
}
register('promptmenu', () => { S.pmenu = !S.pmenu; invalidate(); });
register('peekprompt', ({ arg }) => { S.pmenu = false; S.peek = S.peek === arg ? null : arg; invalidate(); });
// An empty goal box is refused, never copied (R11, picked): its edge turns the error colour and it asks to be filled in.
const goal = () => goalText(S.form.title, S.attach[GOAL_KEY]);
function refuseEmpty() { S.goalEmpty = true; S.pmenu = false; S.peek = null; invalidate(); selFocus('#goal-text'); }
register('copyprompt', ({ arg }) => {
  if (!goal().trim()) return refuseEmpty();
  navigator.clipboard?.writeText(soonPrompt(arg, goal()));
  S.pmenu = false; S.copied = arg; invalidate();
  setTimeout(() => { if (S.copied === arg) { S.copied = null; invalidate(); } }, COPIED_MS);
});

// The sheet goes to the ticket door as one plan (POST /api/filing), which files it in the tracker or refuses it whole. A refusal
// shows each fault in the sheet and keeps what was typed; the form's key makes a send again of the same sheet file nothing twice.
export async function saveOutcome() {
  if (S.busy) return; // a send is already out (a second Cmd+Enter, a chat turn): never a second set of events
  const f = S.form, at = here();
  if (!f.title.trim()) { S.newMsg = { err: true, text: 'Say what should be true first.' }; return invalidate(); }
  if (!f.plan.some(p => p.text.trim())) { S.newMsg = { err: true, text: 'Add at least one ticket to the plan.' }; return invalidate(); }
  f.key ??= `ui-${Date.now().toString(36)}`;
  S.busy = true; S.newMsg = { text: 'Filing…' }; invalidate();
  try {
    const { receipt } = await post('filing', filingPlan(f));
    const id = receipt.outcome, kids = receipt.rows.filter(r => r.row === 'ticket').map(r => r.id).filter(Boolean);
    S.form = blankForm(); S.msgs = []; S.busy = false;
    S.newMsg = { text: `Filed ${id}${kids.length ? `: ${kids.join(', ')}` : ''}` };
    await load();
    if (still(at)) go({ view: 'outcomes', id, tab: 'overview', ticket: null }); // not when you went elsewhere meanwhile
    else invalidate();
  } catch (err) {
    S.busy = false;
    const faults = err.status === 422 ? faultRows(err.answer?.faults) : [];
    S.newMsg = faults.length ? { err: true, text: 'Nothing was filed. Fix each fault and file again.', faults } : { err: true, text: writeErr(err) };
    invalidate();
  }
}

// ---- Actions (only on the New outcome page) --------------------------------------------------------------------------------
const onNew = fn => ctx => (S.r.view === 'new' ? fn(ctx) : false);
register('addline', onNew(() => { const f = S.form; f.lines.push(''); invalidate(); selFocus(`[data-line="${f.lines.length - 1}"]`); }));
register('addplan', onNew(() => { const f = S.form; f.plan.push({ text: '' }); invalidate(); selFocus(`[data-plan="${f.plan.length - 1}"]`); }));
register('rmline', onNew(({ arg }) => { const f = S.form; f.lines.splice(+arg, 1); if (!f.lines.length) f.lines.push(''); invalidate(); }));
register('rmplan', onNew(({ arg }) => { const f = S.form; f.plan.splice(+arg, 1); if (!f.plan.length) f.plan.push({ text: '' }); invalidate(); }));
register('say', onNew(({ arg }) => chat(arg)));
register('choose', onNew(({ act }) => {
  const [, id, i] = act.match(/^choose:(.+):(\d+)$/) ?? [], q = openAsk(S.msgs);
  if (q && q.toolCallId === id && q.input.choices?.[+i] != null) return chat(q.input.choices[+i]);
}));
register('save', onNew(({ e }) => { e.preventDefault(); return saveOutcome(); }));
register('chat', ({ el }) => chat(el.text.value.trim()), 'submit');

// Enter in the empty goal box adds no line: it is refused like Copy prompt. In a filled box Enter is a new line.
register('goaltext', ({ e }) => { if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && !goal().trim()) { e.preventDefault(); refuseEmpty(); } }, 'keydown');
on('input', e => { if (S.goalEmpty && e.target?.id === 'goal-text') { S.goalEmpty = false; invalidate(); } });

// What is typed in the form is kept in S.form as it is typed.
on('input', e => {
  if (S.r.view !== 'new') return;
  const t = e.target;
  if (t.name === 'title') S.form.title = t.value;
  if (t.name === 'repo') S.form.repo = t.value;
  if (t.dataset.line) S.form.lines[+t.dataset.line] = t.value;
  if (t.dataset.plan) S.form.plan[+t.dataset.plan].text = t.value;
  if (t.dataset.planline) S.form.plan[+t.dataset.planline].line = +t.value;
});
