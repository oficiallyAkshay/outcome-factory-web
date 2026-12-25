// The one ticket view (beside the graph, in the Plan, the Tickets list and as a full view), its pull-request checks, the modal
// and the page of a ticket that belongs to no outcome.
import { rounds, history, openQuestion, attachments } from '../model/questions.js';
import { whyNot } from '../model/tickets.js';
import { stageWord, cap, plural, clock, dur } from '../model/words.js';
import { runEndWord } from '../model/runs.js';
import { STAGE_WORD } from '../model/cells.js';
import { makeHash } from '../model/route.js';
import { esc, prose } from '../ui/html.js';
import { unlink } from '../model/text.js';
import { rel, runDur } from '../ui/time.js';
import { choiceCardsHtml, docsHtml, pageBtnHtml, pastMediaHtml, picsOf } from './question.js';
import { storedNotes } from '../model/voice.js';
import { storedNoteHtml } from './voice.js';

// ---- Pull request and checks ------------------------------------------------------------------------------

// A pull request and what its checks say now: "#28 · Checks failed", with each check that is not fine named and linked.
// The page reads each check itself and never takes "pass" on trust: a check that runs, waits or has no result is not a pass.
// A merged or closed pull request says so and shows no checks. States: pass, skipped, fail, cancelled, run, queued, unknown.
const CI_WORD = {
  pass: 'Checks pass', skipped: 'Checks skipped', fail: 'Checks failed', cancelled: 'Checks cancelled', run: 'Checks running', queued: 'Checks queued',
  unknown: 'Check state unknown', none: 'No checks yet',
};
const CK_WORD = { fail: 'failed', cancelled: 'cancelled', run: 'running', queued: 'queued', unknown: 'no result' };
export function checkState(c) {
  const st = String(c?.status ?? '').toLowerCase(), cn = String(c?.conclusion ?? '').toLowerCase();
  if (['failure', 'timed_out', 'error', 'action_required', 'startup_failure', 'stale'].includes(cn)) return 'fail';
  if (cn === 'cancelled') return 'cancelled';
  if (['success', 'neutral'].includes(cn)) return 'pass';
  if (cn === 'skipped') return 'skipped';
  if (st === 'in_progress' || ['pending', 'expected'].includes(cn)) return 'run';
  if (['queued', 'waiting', 'pending', 'requested'].includes(st)) return 'queued';
  return 'unknown';
}
export function ciState(ci) {
  const s = String(ci?.state ?? '').toLowerCase();
  if (s === 'merged' || s === 'closed') return s;
  const ks = (ci?.checks ?? []).map(checkState);
  if (!ks.length) return 'none';
  for (const k of ['fail', 'cancelled', 'run', 'queued', 'unknown']) if (ks.includes(k)) return k;
  return ks.every(k => k === 'skipped') ? 'skipped' : 'pass';
}
const extLink = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noopener" class="lnk">${text}</a>`;
const isBad = x => x === 'fail' || x === 'cancelled';
function checkRows(ci) {
  const rows = (ci.checks ?? []).map(c => [c, checkState(c)]).filter(([, x]) => CK_WORD[x]);
  if (!rows.length) return '';
  const name = c => (c.url ? extLink(c.url, esc(c.name)) : esc(c.name));
  return `<ul class="pieces">${rows.map(([c, x]) => `<li class="${isBad(x) ? 'bad' : 'run'}"><i></i><span>${name(c)} <em class="f">${CK_WORD[x]}</em></span></li>`).join('')}</ul>`;
}
export function ciHtml(ci) {
  const pr = ci.url ? extLink(ci.url, `#${ci.pr}`) : `#${ci.pr}`;
  const k = ciState(ci), stale = ci.stale ? ' · <span class="f">not refreshed, the last read is shown</span>' : '';
  if (k === 'merged') return `${pr} · Merged${stale}`;
  if (k === 'closed') return `${pr} · <span class="bad">Closed without merging</span>${stale}`;
  const merge = { DIRTY: '<span class="bad">Merge conflict</span>', BEHIND: 'Behind main' }[String(ci.merge ?? '').toUpperCase()];
  const word = `<span class="${isBad(k) ? 'bad' : ''}">${CI_WORD[k]}</span>`;
  return `${pr} · ${word}${merge ? ` · ${merge}` : ''}${stale}${checkRows(ci)}`;
}

// ---- One history line in words ----------------------------------------------------------------------------

// A stage move or a run's proof has no text of its own.
function proofText(b) {
  return [`${b.step ? `Step ${b.step}` : 'A run step'} ${b.isError ? 'failed' : 'finished'}`, b.turns ? plural(b.turns, 'turn') : null,
    b.durationMs ? dur(b.durationMs) : null, b.costUsd ? `$${Number(b.costUsd).toFixed(2)}` : null, b.model ?? null].filter(Boolean).join(' · ');
}
function entryText(e) {
  const b = e.body ?? {};
  if (b.text || b.summary) return b.text ?? b.summary;
  if (e.kind === 'stage') return `Moved to ${b.stage ?? b.to ? stageWord(b.stage ?? b.to) : 'a new stage'}`;
  if (e.kind === 'proof') return proofText(b);
  if (e.kind === 'finding' && b.error) return `${b.step ?? 'A step'} ${b.state ?? 'failed'}: ${String(b.error).split('\n')[0]}`;
  if (e.kind === 'plan') return `Planned for ${b.lane ?? 'a lane'}`;
  if (e.kind === 'attachment' && b.name) return b.name;
  if (e.kind === 'status' && b.state) return `Status: ${b.state}`;
  return '';
}
const FENCE = String.fromCharCode(96).repeat(3);
const plainBody = b => unlink(b).split(FENCE).join('').replace(/^#+\s*/gm, '').replace(/\*\*(.+?)\*\*/g, '$1').trim().slice(0, 1200);

// ---- The sheet's parts ------------------------------------------------------------------------------------

const status = (state, msg) => `<span class="${state === 'err' ? 'msg-err' : 'msg-ok'}" role="status">${esc(msg)}</span>`;

function factsHtml(d, { now, ctx, ci }) {
  const all = ctx?.byId ?? {};
  const stage = id => (all[id] ? ` <span class="f">${esc(stageWord(all[id].stage))}</span>` : '');
  const link = id => `<a href="${makeHash({ view: 'ticket', ticket: id })}" data-ticket="${esc(id)}" class="lnk">${esc(id)}</a>${stage(id)}`;
  const after = d.blockers ?? [], before = Object.values(all).filter(t => (t.blockers ?? []).includes(d.id)).map(t => t.id);
  const facts = [['Stage', esc(stageWord(d.stage))], after.length ? ['Waits on', after.map(link).join(', ')] : null,
    before.length ? ['Unblocks', before.slice(0, 6).map(link).join(', ')] : null, d.repo ? ['Repository', esc(d.repo)] : null,
    ['Updated', d.updated ? rel(d.updated, 'ago') : '–'], ci?.pr ? ['Pull request', ciHtml(ci)] : null].filter(Boolean);
  return `<dl class="facts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
}
function headHtml(d, wide) {
  const meta = [d.id, d.lane, d.job].filter(Boolean);
  const btn = wide ? '<button type="button" class="btn sm ghost" data-act="tmodal:close" aria-label="Close">Close <kbd>Esc</kbd></button>'
    : '<button type="button" class="btn sm ghost" data-act="tmodal:open" title="Open the full ticket">Expand <kbd>e</kbd></button>';
  return `<div class="tv-h"><div class="id">${meta.map(esc).join(' · ')}</div><h3>${prose(d.title ?? d.id)}</h3>
    <div class="tv-a">${btn}</div></div>`;
}
// A ticket's "why" is a code and its facts from the controller (ctl/load.js); these are its words. whyNot (model/tickets.js) hands over { tone, text }.
const WHY_WORDS = {
  'answer-paused': () => 'Your answer is in. It continues when Outcome Factory is no longer paused.',
  'answer-in': () => 'Your answer is in. It continues at the next check.',
  'wait-check': () => `${STAGE_WORD.held}: a merge, tests or a rate limit. It continues without you.`,
  'step-wait': w => `The ${w.step || 'current'} step waits on a check${w.error ? `: ${String(w.error).replace(/;.*$/, '')}` : ''}.${w.retryAt ? ` It tries again at ${clock(w.retryAt)}.` : ''}`,
  explain: w => w.text, // the engine's own explanation, as it is
  engine: w => `${w.text[0].toUpperCase()}${w.text.slice(1)}.`,
};
export const whyOf = w => (w?.code ? { tone: w.tone ?? (w.code === 'engine' && /question/.test(w.text) ? 'ask' : 'neutral'), text: (WHY_WORDS[w.code] ?? (() => ''))(w) } : w);
function whyHtml(d, w0, rs) {
  const w = whyOf(w0);
  if (!w || d.stage === 'done' || (w.tone === 'ask' && rs.some(r => !r.answer))) return '';
  const cls = w.tone === 'ask' ? 'q' : w.tone === 'bad' ? 'bad' : '';
  const lead = d.stage === 'stopped' ? 'Failed' : d.stage === 'cancelled' ? 'Cancelled' : 'Why it is not moving';
  return `<div class="why ${cls}"><b class="${w.tone === 'ask' ? 'need' : ''}">${lead}:</b> ${prose(w.text)}</div>`;
}
// Question history: every round, what was asked, what was offered, what you said. An answered round can be changed:
// the new answer goes to the ticket as a redo.
function changeForm(r, redo, said, live) {
  const busy = live || redo.state === 'busy' ? 'disabled' : '';
  const msg = redo.msg ? status(redo.state, redo.msg) : '';
  const field = `<input type="hidden" name="round" value="${r.round}"><textarea class="inp" name="text" rows="3" aria-label="Your new answer">${esc(redo.draft ?? said)}</textarea>`;
  const go = `<button class="btn acc sm" ${busy}>Change and redo <kbd>⌘↩</kbd></button><button type="button" class="btn sm ghost" data-act="redo:cancel">Cancel</button>`;
  return `<form data-act="redo" class="rch">${field}<div class="rrow">${go}${msg}</div></form>`;
}
function answerLine(r, said, now) {
  const when = r.answer.at ? `, ${rel(r.answer.at, 'ago')}` : '';
  return `<div class="ra"><span class="m">You${when}${said?.trim() ? ':' : ' answered'}</span>${said?.trim() ? ` “${prose(said)}”` : ''} <button type="button" class="lnk sm" data-act="redo:round:${r.round}">Change</button></div>`;
}
function roundHtml(r, { d, now, redo, live, api, docs, rs = [] }) {
  const opts = (r.choices ?? []).map(c => (typeof c === 'string' ? c : c?.label)).filter(Boolean);
  const said = r.answer?.body?.text ?? '';
  const tag = `<span class="k ${r.answer ? '' : 'need'}">Round ${r.round}${r.at ? ` · ${rel(r.at, 'ago')}` : ''}${r.answer ? '' : ' · Open'}</span>`;
  const pg = pageBtnHtml({ body: r }, api);
  const reply = !r.answer ? `<a class="btn acc sm" style="justify-self:start" href="${makeHash({ view: 'needs', ticket: d.id })}">Answer</a>`
    : redo.round === r.round ? changeForm(r, redo, said, live) : answerLine(r, said, now);
  return `<div class="rnd ${r.answer ? 'ans' : 'open'}">${tag}${pg}<p class="rq">${prose(r.text)}</p>
      ${docsHtml({ body: r }, api, docs, { history: rs, earlier: false })}
      ${opts.length ? choiceCardsHtml(r.choices, r.answer?.body) : ''}
      ${pastMediaHtml({ body: r }, r.answer, api)}
      ${reply}</div>`;
}
// The voice notes sent to this ticket, each with its transcript, to play back from the engine's copy (views/voice.js).
function voiceHtml(entries, play) {
  const ns = storedNotes(entries);
  return ns.length ? `<section class="tv-voice"><div class="lab">Voice notes <span>${ns.length}</span></div>${ns.map(n => storedNoteHtml(n, play)).join('')}</section>` : '';
}
// The open question first, then the answered ones in order.
export const openFirst = rs => [...rs.filter(r => !r.answer), ...rs.filter(r => r.answer)];
const qaHtml = (rs, c) => (rs.length ? `<section class="tv-qa"><div class="lab">Questions and answers <span>${rs.length}</span></div>${openFirst(rs).map(r => roundHtml(r, c)).join('')}</section>` : '');
// Every picture and file the ticket's runs and notes stored, apart from the question rounds' own and voice notes.
function filesHtml(entries, api) {
  const fs = (entries ?? []).filter(e => e.kind === 'attachment' && e.body?.hash && !/^audio\//.test(e.body.type ?? '')).flatMap(e => attachments({ body: { attachments: [e.body] } }, api)).filter(f => !f.document);
  if (!fs.length) return '';
  const pics = fs.filter(f => f.image).map(f => ({ src: f.href, label: '' })), rest = fs.filter(f => !f.image);
  return `<section class="tv-files"><div class="lab">Pictures and files <span>${fs.length}</span></div>${picsOf(pics)}${rest.length ? `<div class="qfiles">${rest.map(f => `<a class="lnk" href="${esc(f.href)}" target="_blank" rel="noopener">${esc(f.name)}</a>`).join('')}</div>` : ''}</section>`;
}
function redoFormHtml(redo, live) {
  if (redo.round != null) return '';
  const busy = live || redo.state === 'busy' ? 'disabled' : '';
  const msg = redo.msg && redo.round == null ? status(redo.state, redo.msg) : '';
  return `<form data-act="redo" class="tv-redo"><label class="lab" for="redo-text">Redo this ticket</label>
      <textarea class="inp" id="redo-text" name="text" rows="2" placeholder="What should change?">${esc(redo.open ? redo.draft ?? '' : '')}</textarea>
      <div class="rrow"><button class="btn sm" ${busy} title="${live ? 'A run is going' : ''}">Redo</button>${msg}</div></form>`;
}
function noteFormHtml(d, note) {
  const hint = openQuestion(d.entries ?? []) ? 'Your answer. It goes to the next run…' : 'Write a note. It goes into the next run…';
  return `<form data-act="note" class="tv-note"><label class="lab" for="note-text">Note to this ticket</label>
      <textarea class="inp" id="note-text" name="text" rows="2" placeholder="${hint}">${esc(note.draft ?? '')}</textarea>
      <div class="rrow"><button class="btn sm" ${note.state === 'busy' ? 'disabled' : ''}>Send <kbd>⌘↩</kbd></button>${note.msg ? status(note.state, note.msg) : ''}</div></form>`;
}
function runsHtml(d, now, wide) {
  if (!(d.runs ?? []).length) return '';
  const word = r => `<span class="${r.state === 'failed' ? 'bad' : ''}">${esc(runEndWord(r))}${r.lane ? ` · ${esc(r.lane)}` : ''}</span>`;
  const row = r => `<div><span class="m">${rel(r.started, 'ago')}</span>${word(r)}<span class="f">${runDur(r)}</span></div>`;
  return `<div><div class="lab" style="margin-bottom:var(--s1)">Runs <span>${d.runs.length}</span></div><div class="cyc">${d.runs.slice(0, wide ? 20 : 6).map(row).join('')}</div></div>`;
}
function historyHtml(hist0, now) {
  const hist = hist0.filter(e => entryText(e));
  if (!hist.length) return '';
  const row = e => `<div><span class="m">${e.at ? rel(e.at, 'ago') : '–'}</span><span>${prose(entryText(e))}</span><span class="f">${esc(cap(e.kind))}</span></div>`;
  return `<div><div class="lab" style="margin-bottom:var(--s1)">History</div><div class="cyc">${hist.map(row).join('')}</div></div>`;
}
const briefHtml = (brief, wide) => (brief ? `<details class="brief" ${wide ? 'open' : ''}><summary>The brief</summary><div>${esc(brief)}</div></details>` : '');

const SKELETON = '<div class="skel" style="width:40%"></div><div class="skel" style="width:80%;height:18px"></div><div class="skel"></div>';
export function sheetHtml(d, { now, ctx, note = {}, why, inList = false, wide = false, redo = {}, ci = null, api = '', docs = {}, play = null }) {
  const cls = `sheet${wide ? ' wide' : ''}`;
  if (!d) return `<aside class="${cls}" aria-busy="true">${SKELETON}</aside>`;
  if (d.error) return `<aside class="${cls}"><p class="empty">${esc(d.error)}</p><button type="button" class="btn sm" data-act="reopen">Try again</button></aside>`;
  const rs = rounds(d.entries ?? []);
  const live = (d.runs ?? []).some(r => r.ended == null && ['running', 'cancelling'].includes(r.state));
  const head = headHtml(d, wide), facts = factsHtml(d, { now, ctx, ci });
  const ask = whyHtml(d, why ?? whyNot(d, d.entries ?? [], ctx), rs), qa = qaHtml(rs, { d, now, redo, live, api, docs, rs }) + filesHtml(d.entries, api) + voiceHtml(d.entries, play);
  const redoForm = redoFormHtml(redo, live), noteForm = d.stage === 'cancelled' || d.stage === 'done' ? '' : noteFormHtml(d, note); // no next run reads a note
  const hist = historyHtml(history(d.entries ?? []).filter(e => e.kind !== 'attachment').slice(0, wide ? 30 : 8), now), runs = runsHtml(d, now, wide), brief = briefHtml(plainBody(d.body), wide);
  const label = `aria-label="Ticket ${esc(d.id)}"`;
  if (wide) {
    const cols = `<div class="tv-cols"><div class="tv-main">${ask}${qa}${brief}${hist}</div><div class="tv-side">${facts}${redoForm}${noteForm}${runs}</div></div>`;
    return `<aside class="${cls}" ${label}>${head}${cols}</aside>`;
  }
  return `<aside class="${cls}" ${label}>${head}${facts}${ask}${qa}${redoForm}${noteForm}${brief}${runs}${hist}</aside>`;
}

// The full ticket: the same view, wide, over the page.
export const ticketModalHtml = sheet => `<div class="tmodal" role="dialog" aria-modal="true" data-act="tmodal:back">${sheet}</div>`;

// A ticket that belongs to no outcome (repository upkeep, one-off fixes): its sheet on a page of its own,
// with a way back to where the link was.
export function ticketPageHtml(d, { id, t, now, ctx, note, why, redo, ci, api, docs, play = null }) {
  const head = t ? `<span class="f">${esc(id)} · ${esc(stageWord(t.stage))}${t.repo ? ` · ${esc(t.repo)}` : ''}</span>` : `<span class="f">${esc(id)}</span>`;
  const none = `<div class="center"><h2>No ticket ${esc(id)}</h2><p>Outcome Factory has no ticket with this ID.</p><a class="btn sm" href="#/outcomes">Outcomes</a></div>`;
  const parent = d?.parent ?? t?.parent, up = parent ? `<a href="#/ticket/${esc(parent)}">${esc(parent)}</a>` : '<span>No outcome</span>';
  return `<div class="solo"><nav class="crumb"><button type="button" class="btn sm ghost" data-act="back">← Back</button>${up}<span>›</span><b>${esc(id)}</b></nav>${head}
    ${t || d ? sheetHtml(d, { now, ctx, note, why, redo, ci, api, docs, play }) : none}</div>`;
}
