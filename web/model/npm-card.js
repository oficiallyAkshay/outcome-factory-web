// The npm setup card. A question that asks you to set npm up carries `body.npm` (the engine writes it):
//   { package, repo, workflow, environment?, where?, state: idle | running | done | failed, url?, error?, canRun?, why?,
//     steps: [{ label, state: done | running | todo | failed }] }
// `url` is npm's approval page (https). `canRun: false` says this machine cannot run the setup, `why` says why.
// The card shows only while the setting cards.npm is on. It is null (the question keeps today's form) when the setting is off,
// the question has no usable npm field, the engine call failed (st.off) or you put it off for now (st.later). Pure.
// st: what the page holds for the question, by `npm:<ticket>` in the preview state: { busy, off, later, say }.
import { splitCommands } from './questions.js';

const str = v => (typeof v === 'string' ? v.trim() : '');
const STEP = { done: ['d', 'done'], running: ['r', 'running'], failed: ['x', 'failed'] };
const href = v => { try { const u = new URL(str(v)); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null; } catch { return null; } };
export const onPhone = () => !!globalThis.matchMedia?.('(max-width: 700px) and (hover: none)').matches;

export const npmRaw = q => { const n = q?.body?.npm; return n && typeof n === 'object' && !Array.isArray(n) ? n : null; };

export function npmCardOf(q, { on = false, phone = false, st = {} } = {}) {
  const n = npmRaw(q);
  if (!on || !n || !str(n.package) || !str(n.repo) || st.off || st.later) return null;
  const pkg = str(n.package), repo = str(n.repo), url = href(n.url);
  const steps = (Array.isArray(n.steps) ? n.steps : []).filter(s => s && str(s.label)).map(s => { const [letter, word] = STEP[s.state] ?? ['n', 'not started']; return { label: str(s.label), letter, word, why: '' }; });
  const eng = ['running', 'done', 'failed'].includes(n.state) ? n.state : 'idle';
  const state = eng === 'idle' && st.busy ? 'running' : eng;
  const id = state === 'done' ? 'done' : n.canRun === false ? 'cannot' : state === 'failed' ? 'failed' : state === 'running' ? (url ? 'approve' : 'running') : 'ready';
  const why = str(n.why) || 'Run the commands below where npm is signed in.';
  const err = str(n.error).split('\n')[0].slice(0, 200) || 'A step did not finish.';
  const T = {
    ready: ['Set up npm publishing', `Outcome Factory publishes ${pkg} from ${repo}. npm must first allow that.`],
    running: ['Setting up npm', 'Outcome Factory works through the steps. This card updates by itself.'],
    approve: ['Approve the right to publish on npm', 'npm waits for your approval. Open its page in the browser and approve there.'],
    done: ['npm is set up', `${repo} may now publish ${pkg}.`],
    failed: ['The npm setup stopped', 'Finished steps are kept. Try again starts from the step that failed.'],
    cannot: ['This Mac cannot set up npm', why],
  }[id];
  const away = phone && ['ready', 'failed'].includes(id); // the passkey step needs the Mac (the approved card): a phone says so and has no main button
  const toDo = { ready: 'set up npm', failed: 'try again' }[id];
  if (id === 'failed') { const f = steps.find(x => x.letter === 'x'); if (f) f.why = err; }
  if (id === 'approve') { const r = steps.find(x => x.letter === 'r'); if (r) r.why = 'Waits for your approval in the browser.'; }
  const primary = away ? null : { ready: { act: 'npmsetup', label: 'Set up npm' }, running: { act: 'npmwait', label: 'Setting up…', busy: true }, approve: { act: 'npmopen', label: 'Open the browser page' },
    failed: { act: 'npmsetup', label: 'Try again' }, done: null, cannot: null }[id];
  return {
    names: [repo, pkg], id, title: T[0], text: id === 'ready' && !away ? `${T[1]} One button sets this up.` : away ? `${T[1]} Open this question on the Mac to ${toDo}.` : T[1], steps: id === 'cannot' ? [] : steps, primary, note: true, url,
    where: id === 'ready' ? `It runs on the Mac that hosts Outcome Factory${str(n.where) ? `: ${str(n.where)}` : ''}.` : id === 'cannot' ? `${repo} gets the right to publish ${pkg} once the commands below have run.` : id === 'done' ? '' : null,
    commands: ['ready', 'failed', 'cannot'].includes(id) ? splitCommands(q?.body?.text ?? '', q).commands : [], commandsOpen: id === 'cannot', later: id === 'ready' || id === 'failed', say: str(st.say),
  };
}
