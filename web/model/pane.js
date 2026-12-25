// The new ticket pane, pure: from the ticket's record, where it stands (one of eight states), one specific sentence, the result
// and the one action. The sentence is built from the record (blockers, runs, the open question, the pull request, the last result),
// never written by a model. A fact the record lacks is said as missing; nothing here makes one up.
import { rounds, fileKind } from './questions.js';
import { whyNot, isCancelled } from './tickets.js';
import { runEndWord } from './runs.js';
import { ago } from './words.js';
import { whyOf } from './why.js';
import { stepName } from './card.js';

export const STATES = ['new', 'running', 'sign', 'held', 'asking', 'failed', 'done', 'cancelled'];
export const STATE_WORD = { new: 'Not started', running: 'Running', sign: 'On hold: your stop sign', held: 'On hold', asking: 'Waiting on you', failed: 'Failed', done: 'Done', cancelled: 'Cancelled' };

// The pane's height budget in px at 420 x 800 (views/pane.js draws to it, pane.css caps each part to it): the sum stays under 800.
export const BUDGET = { head: 96, state: 32, sentence: 112, result: 260, action: 150, more: 44, gaps: 80 };

const first = (s, n = 180) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); const one = t.split(/(?<=[.!?])\s/)[0]; return (one.length > n ? `${one.slice(0, n - 1)}…` : one); };
const byId = ctx => ctx?.byId ?? {};

// The open question rounds, oldest first: the oldest is the action.
export const openRounds = entries => rounds(entries ?? []).filter(r => !r.answer);

// The signed outcome that holds this ticket (itself or an outcome above it), or null.
export function signHolder(d, ctx) {
  const all = byId(ctx);
  for (let x = all[d.id] ? { ...d, ...all[d.id] } : d, i = 0; x && i < 20; x = all[x.parent], i++) if (x.signed) return x.id;
  return null;
}
const openBlockers = (d, ctx) => (d.blockers ?? []).filter(b => byId(ctx)[b]?.stage !== 'done');

// The run that is going now, or undefined.
const liveRun = d => (d.runs ?? []).find(r => r.ended == null && ['running', 'cancelling'].includes(r.state));

export function stateOf(d, ctx = {}) {
  if (d.stage === 'cancelled' || isCancelled(d)) return 'cancelled';
  if (d.stage === 'done') return 'done';
  if (d.stage === 'running') return Array.isArray(d.runs) && !liveRun(d) ? 'held' : 'running';
  if (d.stage === 'stopped') return 'failed';
  if (openRounds(d.entries).length) return 'asking';
  if (signHolder(d, ctx)) return 'sign';
  if (d.stage === 'held' || d.stage === 'waiting' || openBlockers(d, ctx).length || ctx.paused) return 'held';
  return 'new';
}

// Pictures a ticket carries, newest first: attachment entries that are images.
export const pictures = (entries = [], api = '') => entries.filter(e => e.kind === 'attachment' && e.body?.hash && fileKind(e.body) === 'image').reverse()
  .map(e => ({ href: `${api}/api/blobs/${encodeURIComponent(e.body.hash)}`, name: e.body.name ?? 'Result' }));

// The last result in words: the newest result entry's summary or text.
export function lastResult(entries = []) {
  for (let i = entries.length - 1; i >= 0; i--) { const e = entries[i], b = e.body ?? {}; if (['result', 'summary'].includes(e.kind) && (b.summary || b.text)) return first(b.summary ?? b.text); }
  return null;
}
// The last failure in words: the newest finding that carries an error, else the last run's end.
export function lastFailure(d) {
  for (let i = (d.entries ?? []).length - 1; i >= 0; i--) {
    const e = d.entries[i], b = e.body ?? {};
    if (e.kind === 'finding' && b.error) return `${b.step ?? 'A step'} ${b.state ?? 'failed'}: ${first(String(b.error).split('\n')[0], 140)}`;
  }
  const r = (d.runs ?? [])[0];
  return r && ['failed', 'interrupted'].includes(r.state) ? `The last run ended: ${runEndWord(r).toLowerCase()}. The record holds no cause.` : null;
}

export function paneModel(d, { ctx = {}, ci = null, now = Date.now(), api = '', why = null } = {}) {
  const state = stateOf(d, ctx), entries = d.entries ?? [], all = byId(ctx);
  const open = openRounds(entries), pics = pictures(entries, api), pr = ci?.pr ? ci : null;
  const live = liveRun(d), row = all[d.id]?.now, nowStep = row ?? d.now;
  let sentence, action = null;
  if (state === 'cancelled') sentence = 'Cancelled on the tracker. It is not work any more.';
  else if (state === 'done') {
    const res = lastResult(entries);
    const ran = (d.runs ?? []).find(r => r.ended != null);
    sentence = res ?? (pr?.state === 'merged' ? (pr.title ? `Merged as pull request #${pr.pr}: ${first(pr.title, 140).replace(/[.!?]+$/, '')}.` : `Merged as pull request #${pr.pr}. The record holds no written result.`)
      : ran ? `The last run ended: ${runEndWord(ran).toLowerCase()}, ${ago(now - ran.ended).toLowerCase()}. The record holds no written result.` : 'The record holds no result for this ticket.');
    const href = pics[0]?.href ?? pr?.url ?? null;
    if (href) action = { kind: 'open', label: pics[0] ? 'Open the result' : 'Open the pull request', href };
  } else if (state === 'running') {
    const step = nowStep?.label || stepName(nowStep?.step) || live?.label || stepName(live?.step), lane = live?.lane ? ` in ${live.lane}` : '';
    sentence = live ? `${step ? `${step}${lane}` : `Running${lane}`}, started ${ago(now - live.started).toLowerCase()}.` : step ? `${step}.` : 'A run is going.';
    action = { kind: 'note', label: 'Send a note' };
  } else if (state === 'failed') {
    sentence = lastFailure(d) ?? 'It failed. The record holds no cause.';
    action = { kind: 'redo', label: 'Redo' };
  } else if (state === 'asking') {
    const q = open[0];
    sentence = `Question ${q.round}: ${first(q.text, 200) || 'the record holds no text for it'}`;
    action = { kind: 'answer', label: `Answer question ${q.round}`, href: `#/needs/${encodeURIComponent(d.id)}` };
  } else if (state === 'sign') {
    const id = signHolder(d, ctx);
    sentence = `${id === d.id ? 'Your stop sign is on it' : `Your stop sign on ${id} holds it`}. Nothing starts until you take the sign off.`;
    action = { kind: 'sign', label: `Remove the sign${id === d.id ? '' : ` on ${id}`}`, id };
  } else {
    const open2 = openBlockers(d, ctx), w = whyOf(why ?? (d.stage === 'waiting' ? null : whyNot(d, entries, ctx)));
    const noRun = d.stage === 'running', slot = noRun ? ctx.slotWait?.(all[d.id]?.lane ?? d.lane ?? null) ?? 'No job runs it now' : null;
    sentence = noRun ? `${slot}.` : state === 'held' && open2.length ? `It waits on ${open2.map(b => `${b}${all[b] ? ` (${all[b].stage})` : ''}`).join(', ')}.` : (w?.text || (d.stage === 'waiting' ? 'It waits on a check the engine is running.' : 'It has not started.'));
    action = { kind: 'note', label: 'Send a note' };
  }
  return {
    id: d.id, title: d.title ?? d.id, state, stateWord: STATE_WORD[state], sentence, action, others: Math.max(0, open.length - 1),
    pictures: state === 'done' || state === 'running' ? pics.slice(0, 1) : [], pr: pr && state !== 'cancelled' ? pr : null,
    pictureCount: pics.length, live: !!live,
  };
}
