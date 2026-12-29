// The npm setup card. A question that asks you to set npm up carries `body.npm` (the engine writes it):
//   { package, repo, workflow, environment?, where?, state: idle | running | done | failed, url?, error?, canRun?, why?,
//     steps: [{ label, state: done | running | todo | failed }] }
// `url` is npm's approval page (https). `canRun: false` says this machine cannot run the setup, `why` says why.
// The card shows only while the setting cards.npm is on. It is null (the question keeps today's form) when the setting is off,
// the question has no usable npm field, the engine call failed (st.off) or you put it off for now (st.later). Pure.
// st: what the page holds for the question, by `npm:<ticket>` in the preview state: { busy, off, later, say }.
import { splitCommands } from './questions.js';

const str = v => (typeof v === 'string' ? v.trim() : '');
const nameOf = id => { const w = str(id).replace(/[-_]+/g, ' '); return w.charAt(0).toUpperCase() + w.slice(1); };
const STEP = { done: ['d', 'done'], running: ['r', 'running'], failed: ['x', 'failed'] };
const href = v => { try { const u = new URL(str(v)); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null; } catch { return null; } };
export const onPhone = () => !!globalThis.matchMedia?.('(max-width: 700px) and (hover: none)').matches;

export const npmRaw = q => { const n = q?.body?.npm; return n && typeof n === 'object' && !Array.isArray(n) ? n : null; };

export function npmCardOf(q, { on = false, phone = false, st = {} } = {}) {
  const n = npmRaw(q);
  if (!on || !n || !str(n.package) || !str(n.repo) || st.off || st.later) return null;
  const pkg = str(n.package), repo = str(n.repo), url = href(n.url);
  const steps = (Array.isArray(n.steps) ? n.steps : []).filter(s => s && (str(s.label) || str(s.id))).map(s => { const [letter, word] = STEP[s.state] ?? ['n', 'not started']; return { label: str(s.label) || nameOf(s.id), letter, word, why: str(s.reason) || str(s.note) }; });
  const eng = ['running', 'done', 'failed'].includes(n.state) ? n.state : 'idle';
  const state = eng === 'idle' && st.busy ? 'running' : eng;
  const id = state === 'done' ? 'done' : n.canRun === false ? 'cannot' : state === 'failed' ? 'failed' : state === 'running' ? (url ? 'approve' : 'running') : 'ready';
  const why = str(n.why) || 'Run the commands below where npm is signed in.';
  const err = str(n.error).split('\n')[0].slice(0, 200).replace(/[.\s]*$/, '') || 'A step did not finish';
  const link = id === 'done' ? href(n.run) || href(n.releaseUrl) : url;
  const T = {
    ready: [`Set up ${pkg} on npm?`, 'The first release is ready. npm needs your passkey for this one-time setup.\nLater releases publish without you.'],
    running: [`Setting up ${pkg} on npm`, ''],
    approve: [`Setting up ${pkg} on npm`, ''],
    done: [`${pkg} is set up on npm`, ''],
    failed: [`Setting up ${pkg} on npm`, ''],
    cannot: ['This Mac cannot set up npm', why],
  }[id];
  const away = phone && ['ready', 'failed'].includes(id); // the passkey step needs the Mac (the approved card): a phone says so and has no main button
  const toDo = { ready: 'set up npm', failed: 'try again' }[id];
  const mark = (letter, f) => { const x = steps.find(y => y.letter === letter); if (x) x.why = x.why || f; };
  if (id === 'failed') { const f = steps.find(x => x.letter === 'x'); if (f) f.why = `${f.why ? f.why.replace(/[.\s]*$/, '') : err}. Try again starts from this step.`; }
  if (id === 'approve' || id === 'running') mark('r', 'Waits for your passkey in the browser');
  const cmds = ['ready', 'cannot'].includes(id) ? splitCommands(q?.body?.text ?? '', q).commands : [];
  const primary = away ? null : { ready: { act: 'npmsetup', label: 'Set up npm' }, approve: { act: 'npmopen', label: 'Open the browser page ↗', quiet: true },
    failed: { act: 'npmsetup', label: 'Try again' }, done: link ? { act: 'npmopen', label: 'Open the release ↗', quiet: true } : null, running: null, cannot: null }[id];
  return {
    names: [repo, pkg], id, title: T[0], text: T[1], away: away ? `Open this question on the Mac to ${toDo}.` : '', steps: id === 'cannot' || id === 'ready' ? [] : steps, primary, note: true, stop: id === 'running' || id === 'approve', url: link,
    where: id === 'ready' ? (away ? '' : `Runs on this Mac. The right to publish goes to ${repo}.`) : id === 'cannot' ? `${repo} gets the right to publish ${pkg} once the ${cmds.length === 1 ? 'command' : 'commands'} below ${cmds.length === 1 ? 'has' : 'have'} run.` : null,
    commands: cmds, commandsOpen: id === 'cannot', later: id === 'ready' || id === 'failed', say: str(st.say),
  };
}
