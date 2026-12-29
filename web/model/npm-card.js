// The npm setup card. A question that asks you to set npm up carries `body.npm` (the engine writes it, cardOf in its src/npm-setup.mjs):
//   { package, repo, workflow, environment?, where?, state: ready | running | failed | done, url?, run?, canRun?, why?,
//     steps: [{ id, state: waiting | running | done | failed, reason? }] }
// `url` is npm's approval page (https). `run` is the address of the release run (https), shown once the setup is done.
// A failed step's `reason` says why it stopped. `canRun: false` says this machine cannot run the setup, `why` says why.
// The card shows only while the setting cards.npm is on. It is null (the question keeps today's form) when the setting is off,
// the question has no usable npm field, the engine call failed (st.off) or you put it off for now (st.later). Pure.
// st: what the page holds for the question, by `npm:<ticket>` in the preview state: { busy, off, later, say }.
import { splitCommands } from './questions.js';

const str = v => (typeof v === 'string' ? v.trim() : '');
const STEP = { done: ['d', 'done'], running: ['r', 'running'], failed: ['x', 'failed'] }
const nameOf = id => { const t = str(id).replace(/[-_]+/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); };
const href = v => { try { const u = new URL(str(v)); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null; } catch { return null; } };
export const onPhone = () => !!globalThis.matchMedia?.('(max-width: 700px) and (hover: none)').matches;

export const npmRaw = q => { const n = q?.body?.npm; return n && typeof n === 'object' && !Array.isArray(n) ? n : null; };

export function npmCardOf(q, { on = false, phone = false, st = {} } = {}) {
  const n = npmRaw(q);
  if (!on || !n || !str(n.package) || !str(n.repo) || st.off || st.later) return null;
  const pkg = str(n.package), repo = str(n.repo), url = href(n.url), release = href(n.run);
  const steps = (Array.isArray(n.steps) ? n.steps : []).filter(s => s && str(s.id)).map(s => { const [letter, word] = STEP[s.state] ?? ['n', 'not started']; return { label: nameOf(s.id), letter, word, reason: s.state === 'failed' ? str(s.reason).split('\n')[0].slice(0, 200) : '' }; });
  const eng = ['running', 'done', 'failed'].includes(n.state) ? n.state : 'ready';
  const state = eng === 'ready' && st.busy ? 'running' : eng;
  const id = state === 'done' ? 'done' : n.canRun === false ? 'cannot' : state === 'failed' ? 'failed' : state === 'running' ? (url ? 'approve' : 'running') : 'ready';
  const why = str(n.why) || 'Run the commands below where npm is signed in.';
  const err = steps.find(s => s.reason)?.reason || 'A step did not finish.';
  const T = {
    ready: ['Set up npm publishing', `Outcome Factory publishes ${pkg} from ${repo}. npm must first allow ${repo} to publish it. One button sets this up.`],
    running: ['Setting up npm', 'Outcome Factory works through the steps. This card updates by itself.'],
    approve: ['Approve the right to publish on npm', 'npm waits for your approval. Open its page in the browser and approve there.'],
    done: ['npm is set up', `${repo} may now publish ${pkg}.`],
    failed: ['The npm setup stopped', err],
    cannot: ['This Mac cannot set up npm', why],
  }[id];
  const away = phone && id !== 'done' && id !== 'cannot';
  const primary = away ? null : { ready: { act: 'npmsetup', label: 'Set up npm' }, running: { act: 'npmwait', label: 'Setting up…', busy: true }, approve: { act: 'npmopen', label: 'Open the browser page' },
    failed: { act: 'npmsetup', label: 'Try again' }, done: release ? { act: 'npmrelease', label: 'Open the release' } : null, cannot: null }[id];
  // Stop goes with the running and approval states, as a quiet button beside Add note; the finished steps stay on the card.
  const secondary = id === 'running' || id === 'approve' ? { act: 'npmstop', label: 'Stop' } : null;
  return {
    id, title: T[0], text: away ? (id === 'failed' ? `${err} Open this question on the Mac to try again.` : 'Open this question on the Mac to set up npm.') : T[1], pkg, repo, steps, primary, note: true, url, release, secondary,
    where: `The setup runs on ${str(n.where) || 'the Mac that runs Outcome Factory'}. ${repo} gets the right to publish ${pkg}.`,
    commands: splitCommands(q?.body?.text ?? '', q).commands, commandsOpen: id === 'cannot', later: id !== 'done', say: str(st.say),
  };
}
