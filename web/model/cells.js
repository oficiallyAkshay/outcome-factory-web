// The one cell alphabet and the one function that decides a ticket's cell, and "For you". Pure.

import { ciState } from './ci.js';

// The one cell alphabet, and the one function that decides a ticket's cell (rule 4 in docs/architecture/front-end.md).
// d done · r running with an engine run · a your answer was sent and is being read · p the tracker says in progress, no engine run: it waits
// for a slot or to restart, never drawn as running
// q waits on YOUR answer · g waits on a merge or a check · x failed · n to do. Every surface (rail, graph, plan, card) calls this and nothing else.
export const CELLS = 'drapqgxn';

// The one word table for a cell, lower case; cellWord() is the same word with a capital, for a label that starts a line.
export const CELL_WORD = { d: 'done', r: 'running', a: 'reading your answer', p: 'waiting to restart', q: 'needs you', g: 'waits on a merge or a check', x: 'failed', n: 'not started' };

// The one word table for a ticket's stage as the lists, chips and columns name it (the one home of these words; each surface builds its own table from it).
export const STAGE_WORD = { done: 'Done', running: 'Running', held: 'Waits on a check', waiting: 'Needs you', ready: 'Ready', stopped: 'Failed' };

export const cellWord = l => { const w = CELL_WORD[l] ?? ''; return w[0]?.toUpperCase() + w.slice(1); };

// ctx: live (Set of ticket ids with an engine run; null = every running ticket counts as run), asking (Set of ids the engine lists an
// open question for; null = every waiting ticket is a question), reading (Map of ids whose answer is being read). A paused
// factory changes no cell: a waiting cell keeps its letter, so it stays g or q as it was.
export function cellOf(t, { live = null, asking = null, reading = null, ci = null } = {}) {
  switch (t?.stage) {
    case 'done': return 'd';
    case 'running': return live && !live.has(t.id) ? 'p' : 'r';
    case 'stopped': return t.intent === 'cancelled' ? 'n' : 'x';
    case 'held': return heldCell(t.why, ci?.[t.id]);
    case 'waiting': return reading?.has(t.id) ? 'a' : !asking || asking.has(t.id) ? 'q' : heldCell(t.why ?? t.explain, ci?.[t.id]); // an answer being read: look B
    default: return 'n';
  }
}

// A held ticket's `why` is the engine's own reason it waits (`explain` of GET /api/tickets/:id; model/questions.js splitWaits puts it on
// the ticket). Only a wait whose reason names a pull request (its checks queued or running, or its merge under way) is work going on at
// GitHub, and only it takes the GitHub look g with the turning light. A wait after a failure or a cancel takes the failed look x. Every
// other wait (a free machine, a time, a retry, a live check after the merge) and a reason not read yet takes the still waiting look p.
const MERGE_WAIT = /\bpull request \d+\b/i, FAILED = /^(waits after a failure|waits too long for its turn)\b/i;
export const onMerge = why => !!why && MERGE_WAIT.test(why);
// GitHub's own read of the pull request (ctx.ci[id], from GET /api/tickets/:id/ci) outranks the engine's words when it has one that is not
// stale: a merged or closed pull request, or checks that all ended, are no work going on at GitHub, so the engine's reason that still
// names them takes the still waiting look (checks that ended in failure or a cancel, the failed look).
const CHECKS_WAIT = /^waits for checks\b/i;
export function heldCell(why = null, ci = null) {
  if (FAILED.test(why ?? '')) return 'x';
  if (!onMerge(why)) return 'p';
  if (!ci?.pr || ci.stale) return 'g';
  const k = ciState(ci);
  if (k === 'merged' || k === 'closed') return 'p';
  if (!CHECKS_WAIT.test(why)) return 'g';
  return k === 'fail' || k === 'cancelled' ? 'x' : k === 'pass' || k === 'skipped' ? 'p' : 'g';
}
// The words of a ticket's state, the same on every surface (card, rail, graph, plan, ticket row): a held ticket says the engine's reason,
// capital first; every other ticket says its cell's word.
export const stateWords = (t, ctx) => (t?.stage === 'held' && t.why ? t.why[0].toUpperCase() + t.why.slice(1) : cellWord(cellOf(t, ctx)));
// Who holds a running ticket's work right now, from `now.holder` (and `now.agent` for an agent step), as the mark its cell draws. The engine says
// the holder: Outcome Factory (its own steps), an agent (Claude, ChatGPT (Codex) or Gemini, by the agent in use), GitHub or Spillproof. The owner's
// question is the blue cell and has no mark. No holder (an older engine) or an agent with no logo on hand: no mark, the running cell as it was.
export const HOLDER_WORD = { of: 'Outcome Factory', claude: 'Claude', codex: 'ChatGPT (Codex)', gemini: 'Gemini', github: 'GitHub', spillproof: 'Spillproof', poolshark: 'Pool Shark' };
const HOLDER_KEY = { 'outcome-factory': 'of', engine: 'of', github: 'github', spillproof: 'spillproof', poolshark: 'poolshark' };
const AGENT_KEY = { 'claude-code': 'claude', claude: 'claude', codex: 'codex', chatgpt: 'codex', openai: 'codex', 'gemini-cli': 'gemini', gemini: 'gemini' };
// A pick by Pool Shark takes about 1 to 1.7 seconds, so once a ticket shows its logo that logo stays for HOLD_MS before the next holder's; a cell that stops running changes at once.
export const POOLSHARK_HOLD_MS = 2000;
const shown = new Map();
export function holderOf(t, c, at = Date.now()) {
  const n = t?.now;
  if (c !== 'r' || !n?.holder) { if (t?.id) shown.delete(t.id); return null; }
  const h = String(n.holder).toLowerCase();
  let key = h === 'agent' ? AGENT_KEY[String(n.agent ?? '').toLowerCase()] : HOLDER_KEY[h] ?? AGENT_KEY[h];
  const prev = t.id ? shown.get(t.id) : null;
  if (prev && prev.key === 'poolshark' && key !== 'poolshark' && at - prev.since < POOLSHARK_HOLD_MS) key = 'poolshark';
  else if (t.id && key && prev?.key !== key) shown.set(t.id, { key, since: at });
  else if (t.id && !key) shown.delete(t.id);
  return key ? { key, word: HOLDER_WORD[key] } : null;
}
// The holders of a lane's running tickets, one per running ticket (null where none is known), so a slot cell in use can be its holder's logo.
export const laneHolders = (tickets, lane) => (tickets ?? []).filter(t => t.stage === 'running' && (t.lane ?? null) === (lane ?? null)).map(t => holderOf(t, 'r'));
// The head word of a cell's hover: a still waiting cell that has the engine's reason says only Waiting; the reason follows it.
export const headWord = (c, why = null) => (c === 'p' && why ? 'Waiting' : cellWord(c));

// The letters of a list of tickets, sorted done first (order d r a p q g x n).
export const segOf = (tickets, ctx = {}) => (tickets ?? []).map(t => cellOf(t, ctx)).sort((a, b) => CELLS.indexOf(a) - CELLS.indexOf(b)).join('');

// "For you": a ticket meant for the owner, or one whose findings come to him first. Pure, shared by the card, the graph and the Tickets tab
// (a view may import web/ui/* only, so these live here and the card re-exports them).
// A ticket meant for the owner (job owner) says "For you"; once it is in the open questions it reads as the question state, blue.
// A ticket whose role sends its findings to him for a pick first (owner-review, audit-pick, design-review) says "Findings to you", with an
// inbox icon. The roles come from the ticket's `roles` list when the engine gives one.
export const FINDINGS_ROLES = ['owner-review', 'audit-pick', 'design-review'];

export const noCtx = () => ({ asking: null, reading: new Map(), paused: false });

export const forYou = (t, ctx = noCtx()) => (t?.job === 'owner' ? (ctx.asking?.has(t.id) ? 'q' : 'y') : (t?.roles ?? []).some(r => FINDINGS_ROLES.includes(r)) ? 'f' : null);
