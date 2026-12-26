// The new ticket pane, pure: from the ticket's record, where it stands (one of eight states), one specific sentence, the result
// and the one action. The sentence is built from the record (blockers, runs, the open question, the pull request, the last result),
// never written by a model. A fact the record lacks is said as missing; nothing here makes one up.
import { rounds, fileKind, answeredLabels } from './questions.js';
import { whyNot, isCancelled } from './tickets.js';
import { runEndWord } from './runs.js';
import { ago, stageWord } from './words.js';
import { unlink } from './text.js';
import { whyOf } from './why.js';
import { stepName } from './card.js';

export const STATES = ['new', 'running', 'sign', 'held', 'asking', 'failed', 'done', 'cancelled'];
export const STATE_WORD = { new: 'Not started', running: 'Running', sign: 'On hold: your stop sign', held: 'On hold', asking: 'Waiting on you', failed: 'Failed', done: 'Done', cancelled: 'Cancelled' };

// The pane's height budget in px at 420 x 800 (views/pane.js draws to it, pane.css caps each part to it): the sum stays under 800.
export const BUDGET = { head: 96, state: 32, sentence: 112, result: 170, action: 150, more: 128, gaps: 80 };

// A ticket's own key tag, such as [some-key-words], is the board's bookkeeping: it never reads in a sentence.
const TAG = /\s*\[[a-z0-9]+(?:-[a-z0-9]+)+\]/g;
const first = (s, n = 180) => { const t = String(s ?? '').replace(TAG, '').replace(/\s+/g, ' ').trim(); const one = t.split(/(?<=[.!?])\s/)[0]; return (one.length > n ? `${one.slice(0, n - 1)}…` : one); };
// One whole sentence from a fragment the engine words ("waits for checks on pull request 63"): a capital first, a full stop last.
const whole = t => { const x = String(t ?? '').trim(); return x ? `${x[0].toUpperCase()}${x.slice(1)}${/[.!?…]$/.test(x) ? '' : '.'}` : x; };
// The whole text cut at a word, not at its first sentence: a question's second sentence can hold the ask.
const cut = (s, n) => { const t = String(s ?? '').replace(TAG, '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n).replace(/\s+\S*$/, '')}…` : t; };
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
  for (let i = entries.length - 1; i >= 0; i--) { const e = entries[i], b = e.body ?? {}; if (['result', 'summary', 'proof'].includes(e.kind) && (b.summary || b.text)) return first(b.summary ?? b.text); }
  return null;
}
// The run that ended last (the greatest `ended`), whatever order the runs come in; undefined when none ended.
export const newestEnded = runs => (runs ?? []).filter(r => r.ended != null).reduce((a, r) => (!a || r.ended > a.ended ? r : a), undefined);
// The last failure in words: the newest finding that carries an error, else the last run's end.
export function lastFailure(d) {
  for (let i = (d.entries ?? []).length - 1; i >= 0; i--) {
    const e = d.entries[i], b = e.body ?? {};
    if (e.kind === 'finding' && b.error) return `A step ${b.state ?? 'failed'}: ${first(String(b.error).split('\n')[0], 140)}`;
  }
  const r = newestEnded(d.runs);
  return r && ['failed', 'interrupted'].includes(r.state) ? `The last run ended: ${runEndWord(r).toLowerCase()}. The record holds no cause.` : null;
}

export function paneModel(d, { ctx = {}, ci = null, now = Date.now(), api = '', why = null } = {}) {
  // A ticket the engine says waits (for its children, a check, a pull request) is on hold, whatever its stage word says.
  let state = stateOf(d, ctx);
  if (state === 'new' && /^(it )?waits/i.test(whyOf(why)?.text ?? '')) state = 'held';
  const entries = d.entries ?? [], all = byId(ctx);
  const open = openRounds(entries), pics = pictures(entries, api), pr = ci?.pr ? ci : null;
  const live = liveRun(d), row = all[d.id]?.now, nowStep = row ?? d.now;
  let sentence, action = null;
  if (state === 'cancelled') sentence = 'Closed on the tracker.';
  else if (state === 'done') {
    const res = lastResult(entries);
    const ran = newestEnded(d.runs);
    sentence = res ?? (pr?.state === 'merged' ? (pr.title ? `Merged as pull request #${pr.pr}: ${first(pr.title, 140).replace(/[.!?…]+$/, '')}.` : `Merged as pull request #${pr.pr}. The record holds no written result.`)
      : ran ? `The record holds no written result. The last run ended: ${runEndWord(ran).toLowerCase()}, ${ago(now - ran.ended).toLowerCase()}.` : 'The record holds no result for this ticket.');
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
    sentence = `Question ${q.round}: ${whole(cut(q.text, 220)) || 'the record holds no text for it'}${signHolder(d, ctx) ? ' Your stop sign also holds it.' : ''}`;
    action = { kind: 'answer', label: `Answer question ${q.round}`, href: `#/needs/${encodeURIComponent(d.id)}` };
  } else if (state === 'sign') {
    const id = signHolder(d, ctx);
    sentence = `${id === d.id ? 'Your stop sign is on it' : `Your stop sign on ${id} holds it`}. Nothing starts until you take the sign off.`;
    action = { kind: 'sign', label: `Remove the sign${id === d.id ? '' : ` on ${id}`}`, id };
  } else {
    const open2 = openBlockers(d, ctx), w = whyOf(why ?? (d.stage === 'waiting' ? null : whyNot(d, entries, ctx)));
    const noRun = d.stage === 'running', slot = noRun ? ctx.slotWait?.(all[d.id]?.lane ?? d.lane ?? null) ?? 'No job runs it now' : null;
    sentence = noRun ? `${slot}.` : state === 'held' && open2.length ? `It waits on ${open2.map(b => `${b}${all[b] ? ` (${stageWord(all[b].stage).toLowerCase()})` : ''}`).join(', ')}.` : (whole(w?.text) || (d.stage === 'waiting' ? 'It waits on a check the engine is running.' : 'It has not started.'));
    action = { kind: 'note', label: 'Send a note' };
  }
  return {
    id: d.id, title: d.title ?? d.id, state, stateWord: STATE_WORD[state], sentence, action, others: state === 'asking' ? Math.max(0, open.length - 1) : 0,
    pictures: state === 'done' || state === 'running' ? pics.slice(0, 1) : [], pr: pr && state === 'done' ? pr : null,
    pictureCount: pics.length, live: !!live,
  };
}

// ---- The parts one click below the first screen -------------------------------------------------------------

const FENCE = String.fromCharCode(96).repeat(3);
// The brief and its Done when lines, from the ticket's text. null for a part the record lacks.
export function briefOf(body) {
  const t = unlink(body).split(FENCE).join('').replace(/\*\*(.+?)\*\*/g, '$1').trim();
  if (!t) return null;
  const m = /^#*\s*(done when|kept true when)\s*:?\s*$/im.exec(t);
  const head = (m ? t.slice(0, m.index) : t).replace(/^#+\s*/gm, '').trim().slice(0, 4000);
  const done = m ? t.slice(m.index + m[0].length).split('\n').map(l => l.replace(/^\s*(?:[-*]\s*(?:\[[ xX]\]\s*)?|\d+[.)]\s*)/, '').trim()).filter(l => l && !/^#/.test(l)).slice(0, 12) : [];
  return { brief: head, done };
}

// Every answered round with its answer, its pictures and files, and its other options (kept apart: shown only when opened).
export function decisionsOf(entries = [], api = '') {
  return rounds(entries).filter(r => r.answer).map(r => {
    const fs = (r.attachments ?? []).filter(a => a?.hash).map(a => ({ href: `${api}/api/blobs/${encodeURIComponent(a.hash)}`, name: a.name ?? 'Attachment', kind: fileKind(a) }));
    const body = r.answer.body ?? {}, text = String(body.text ?? '').trim();
    const labels = (r.choices ?? []).map(c => (typeof c === 'string' ? c : c?.label)).filter(Boolean);
    let picked = [], note = text;
    if (body.choice) picked = [body.choice];
    else { { const hit = answeredLabels(labels, body); picked = labels.filter(l => hit.includes(l)); } if (picked.length) note = text.split('\n').slice(1).join('\n').trim(); }
    const said = body.text ?? body.choice ?? '';
    return { round: r.round, text: r.text, said, picked, note, at: r.answer.at, pictures: fs.filter(f => f.kind === 'image'), files: fs.filter(f => f.kind !== 'image'), choices: r.choices };
  });
}

// Only these kinds are read into the history, each in plain words. An entry of any other kind (a run's proof, an instruction, a prompt)
// holds step names, model names, cost or instructions, which stay on the run's own page.
const KINDS = ['stage', 'finding', 'plan', 'note', 'redo', 'comment', 'stopped'];
const STOP = { hot: 'the Mac was hot', order: 'the order changed', pause: 'the board was paused', sign: 'a stop sign held it', blocker: 'it waits for another ticket', outcome: 'it waits for another outcome' };
function eventWords(e, stage) {
  const b = e.body ?? {};
  if (e.kind === 'stage') { const to = b.stage ?? b.to; return !to || to === stage ? null : `Moved to ${stageWord(to).toLowerCase()}`; }
  if (e.kind === 'finding') return b.error ? `A step ${b.state ?? 'failed'}: ${first(String(b.error).split('\n')[0], 140)}` : null;
  if (e.kind === 'plan') return 'It was planned';
  if (e.kind === 'stopped') return `A run was stopped: ${STOP[b.reason] ?? 'the engine took the slot back'}`;
  const t = first(b.text ?? b.summary, 160);
  return t ? `${e.kind === 'redo' ? 'Redo asked' : 'Note'}: ${t}` : null;
}
// One list, newest first, joining the runs and the events. The live run is left out (the first screen says when it started), and so
// is any move to the stage the ticket is in now (the first screen says where it stands).
export function historyOf(d, { limit = 30, skip = null } = {}) {
  const rows = [];
  for (const e of d.entries ?? []) if (KINDS.includes(e.kind)) { const text = eventWords(e, d.stage); if (text) rows.push({ at: e.at ?? 0, text }); }
  for (const r of d.runs ?? []) {
    if (r.ended == null && ['running', 'cancelling'].includes(r.state)) continue;
    rows.push({ at: r.started ?? 0, text: `A run${r.lane ? ` in ${r.lane}` : ''} ${r.ended == null && !['failed', 'interrupted', 'done', 'cancelled'].includes(r.state) ? 'was started' : `ended: ${runEndWord(r).toLowerCase()}`}` });
  }
  return rows.filter(r => !skip || !skip.includes(r.text)).sort((a, b) => b.at - a.at).slice(0, limit);
}
