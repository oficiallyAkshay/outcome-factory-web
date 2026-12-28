// Answering a question. ONE submitAnswer serves the Needs page, an outcome's Needs tab, the graph's pane and the graph's question
// box; only what happens after the send differs (`where`). Also: picking options, the draft text and the compare line.
import { KEYS, setJson, session } from '../core/persist.js';
import { S, invalidate } from '../core/store.js';
import { getText, post, fail, writeErr, noRoute } from '../core/api.js';
import { send as sendSave } from '../core/save.js';
import { send, TYPES, inApp, canSave } from '../core/bridge.js';
import { go, here, still } from '../core/router.js';
import { register, on } from '../core/dispatch.js';
import { nextAskAfter, pickOf, setPick } from '../core/model.js';
import { focusAfterPaint } from '../core/mount.js';
import { NOTICE_MS, READ_TIMEOUT_MS } from '../core/timing.js';
import { fileCardOf } from '../model/filecard.js';
import { openQuestion, answerFor, closeKey, multiState, togglePick, answerOptions } from '../model/questions.js';
import { load, reread } from './load.js';
import { sendNote } from './notes.js';
import { cardFor, npmPrimary } from './npm.js';
import { chase } from './fresh.js';
import { viewModel } from '../core/vm.js';
import { uploadAll, hasFiles } from './attach.js';
import { withTranscripts } from '../model/voice.js';

const enc = encodeURIComponent;
// What the person said, for the notes and the Answered list: the picks and the words.
export const saidOf = body => [body.choice, body.text].filter(Boolean).join(': ');

// An answer to an open question goes to the answer route as it is, with no agent reading it. Without a question, or
// on an engine without that route, it goes as a note.
export async function sendAnswer(id, q, body, text) {
  if (!q) return sendNote(id, text);
  try { await sendSave(`tickets/${enc(id)}/answer`, body, 'POST'); }
  catch (err) { if (!noRoute(err)) throw err; return sendNote(id, text); }
  await reread(id); // the ticket itself; readingAnswer then reads it and its parents until it leaves Needs you
}

// A 409 on an answer says the round was closed first (Linear, another window, the engine itself). The page says what stands, files the
// answer as answered elsewhere, and reads again: the box closes by itself, and a follow-up question shows.
export const answeredFirst = err => err.status === 409 && (err.code === 'answer_conflict' || /no question in that round/.test(err.message ?? ''));
// The Answered list, newest first, eight at most. One entry per ticket.
function fileAnswered(id, q, d, text, extra = {}) {
  S.answered = [{ id, round: q?.round ?? null, at: Date.now(), question: q?.body?.text ?? d?.title ?? id, title: d?.title, text, outcome: viewModel().asks.find(x => x.t.id === id)?.outcome?.id ?? null, ...extra }, ...S.answered.filter(x => x.id !== id)].slice(0, 8);
}
function closedElsewhere(id, q, d, err) {
  const stood = err.details?.answer ? saidOf(err.details.answer) : '';
  const msg = stood ? `Answered somewhere else first: ${stood}. Your answer was not sent.` : 'This question is no longer open. Your answer was not sent.';
  fileAnswered(id, q, d, stood || 'It is closed', { elsewhere: true });
  S.sending = null; S.sent = null; S.draft[id] = ''; S.gmsg = msg; S.gmsgWhy = 'answered_elsewhere';
  setTimeout(() => { if (S.gmsg === msg) { S.gmsg = null; invalidate(); } }, NOTICE_MS);
  return load().then(() => invalidate());
}
// An answer sent and not yet read: the badge of its card counts one question less and says "Reading your answer" until the engine has read
// it. EVERY answer path goes through here (the Needs page, a pane, the graph box), and this is the one place that clears the mark:
// the chase (core of the single re-read loop in fresh.js) ends it when the ticket left Needs you or stopped asking, or when time is up.
const readDone = id => () => S.tv?.find(t => t.id === id)?.stage !== 'waiting' || !!(S.asking && !S.asking.has(id));
export function readingAnswer(id) {
  S.reading.set(id, { at: Date.now() }); invalidate();
  return chase(id, { done: readDone(id), until: READ_TIMEOUT_MS }).then(() => { S.reading.delete(id); invalidate(); });
}
// Where the person answered is where the next question shows: the Needs page goes to the next one, an outcome's Needs tab to its own
// first one left, the graph's pane draws again. Only when they are still on the page they answered from (SM2).
// After the last one nothing is left to show there: the graph's pane closes and the Needs page goes Home.
function goOn(at, nextAsk) {
  if (!still(at)) return invalidate();
  if (S.r.view === 'needs') { if (nextAsk) go({ view: 'needs', ticket: nextAsk }); else go({ view: 'home', id: null, tab: null, ticket: null }); }
  else if (S.r.view === 'outcomes' && S.r.tab === 'needs') go({ ticket: nextAsk ?? null });
  else if (S.r.view === 'graph' && S.gtab === 'needs') { // the pane goes on to the next open question of this outcome, and closes when none is left
    if (nextAsk) { S.gq = nextAsk; invalidate(); } else { S.gq = null; S.gtab = 'overview'; go({ ticket: null }); }
  } else invalidate();
}

// The list the person is walking: the open outcome's own questions in its tab or pane, else every question.
function listAsked() {
  const vm = viewModel();
  const oid = S.r.view === 'outcomes' && S.r.tab === 'needs' ? S.r.id : S.r.view === 'graph' && S.gtab === 'needs' ? S.r.ticket : null;
  const o = oid && vm.outById[oid];
  return o ? vm.ownAsks(o) : vm.asks;
}

// The refusals after which the box wants the cursor in its text field.
const NEEDS_WORDS = new Set(['write-answer', 'write-instead', 'pick-many']);

// where: 'page' (Needs page, an outcome's Needs tab, the graph's pane) or 'box' (the question box on the graph).
export async function submitAnswer(id, note, { where = 'page', card = null } = {}) {
  if (cardFor(id)) return; // the npm card answers nothing: its buttons set npm up or add a note
  if (S.sent?.busy && S.sent.id === id) return; // the answer is saving: a second press sends nothing
  const d = S.detail[id], q = openQuestion(d?.entries ?? []), at = here();
  if (S.voice?.key === id) { S.sent = { id, err: true, msg: 'The voice note is not ready yet. Stop it, or wait for its transcript.' }; return invalidate(); }
  const said = withTranscripts(note, S.attach[id]); // a voice note's transcript is part of the answer: the agent reads it, not the audio
  const made = q ? answerFor(q, pickOf(id), said, true) : said ? { body: { choice: null, text: said } } : { error: 'write-answer' };
  if (made.error) { // answerFor says why with a code; views/question.js has the words
    S.sent = { id, err: true, code: made.error };
    if (where === 'box' && !note) S.noteOpen[id] = true;
    invalidate();
    if (where === 'box' && NEEDS_WORDS.has(made.error)) focusAfterPaint(() => document.getElementById('g-ans'));
    return;
  }
  if (card) made.body = { ...made.body, by: 'owner', card }; // the owner pressed this card (docs/api.md: the answer keeps both)
  const text = saidOf(made.body), row = S.tv?.find(t => t.id === id);
  // The question stays drawn as it was, with the button busy, until the page after it is ready: the answered ticket is never
  // drawn in between as a waiting ticket with no question (its raw text), nor as a blank or skeleton screen.
  if (row && d) S.sending = { t: row, d };
  S.sent = { id, busy: true };
  // The answer shows as given on the click, before the engine answers: it is in the Answered list and the badge reads it. A refusal takes it out.
  const before = S.answered; fileAnswered(id, q, d, text); if (q) S.reading.set(id, { at: Date.now() }); invalidate();
  try {
    if (hasFiles(id)) await uploadAll(id, id); // the files reach the ticket before the answer wakes its agent
    await sendAnswer(id, q, made.body, text);
    S.draft[id] = '';
    if (where === 'box') {
      S.gclosed[closeKey(id, q)] = true;
      fileAnswered(id, q, d, text);
      S.sending = null; S.sent = null;
      readingAnswer(id); // the card's badge shows the progress; no popover over the graph
      load().then(() => invalidate());
    } else {
      fileAnswered(id, q, d, text);
      readingAnswer(id);
      const nextAsk = nextAskAfter(id, listAsked()); // read before the load: the answered one leaves the list
      await load();
      if (nextAsk && !S.detail[nextAsk]) await reread(nextAsk).catch(() => {}); // the next question draws whole at once, never as a skeleton
      S.sending = null; S.sent = null;
      goOn(at, nextAsk);
    }
  } catch (err) {
    S.sending = null; S.reading.delete(id); S.answered = before; // the old state comes back
    if (answeredFirst(err)) return closedElsewhere(id, q, d, err);
    S.sent = { id, err: true, ...(err.attach ? { attach: true } : {}), msg: err.attach ? err.message : writeErr(err) }; // a file's reason shows once, under the files (views/attach.js)
    if (where === 'page') S.draft[id] = (S.attach[id] ?? []).some(f => f.voice) ? note : said; // a note already sent keeps its words here
    invalidate();
  }
}

// Command+Enter in a question view (the box, the pane, the page): sends the form's answer once when it can be sent; when nothing
// can be sent yet it does nothing and shows no error. The Send button still says why.
export function sendByKey(form, opts = {}) {
  const id = form.dataset.id || S.r.ticket;
  if (cardFor(id)) return npmPrimary(id, opts); // the npm card's primary button takes the keys of Send answer (ctl/npm.js)
  const note = (form.querySelector('[name="text"]')?.value ?? '').trim();
  const q = openQuestion(S.detail[id]?.entries ?? []), said = withTranscripts(note, S.attach[id]);
  if (q ? answerFor(q, pickOf(id), said, true).error : !said) return;
  return submitAnswer(id, note, { where: form.dataset.act === 'ganswer' ? 'box' : 'page' });
}

// ---- The forms and the pick lists --------------------------------------------------------------------------------------
register('answer', ({ el }) => submitAnswer(el.dataset.id || S.r.ticket, el.text.value.trim(), { where: 'page' }), 'submit');
register('ganswer', ({ el }) => submitAnswer(el.dataset.id, el.text.value.trim(), { where: 'box' }), 'submit');
register('answer', ({ el, e }) => { S.draft[el.dataset.id || S.r.ticket] = e.target.value; }, 'input');
register('ganswer', ({ el, e }) => { S.draft[el.dataset.id] = e.target.value; }, 'input');

// ---- A question's documents (a report, a plan) --------------------------------------------------------------
const docOf = hash => (S.docs[hash] ??= {});
// The text of a document, read once.
async function readDoc(hash, name) {
  const d = docOf(hash);
  if (d.text != null) return d.text;
  d.error = null; invalidate();
  try { d.text = await getText(`blobs/${enc(hash)}?name=${enc(name)}`); }
  catch (e) { d.error = fail('read the report', e); }
  invalidate();
  return d.text ?? null;
}
register('doc', ({ args: [hash, ...rest] }) => {
  const d = docOf(hash);
  d.open = !d.open; d.said = null; invalidate();
  if (d.open) readDoc(hash, rest.join(':'));
});
// In a browser the link downloads by itself. The Mac app's web view cannot, so the app saves the text; an app too old for that
// gets the text on the clipboard and is told why.
register('docsave', ({ e, args: [hash, ...rest] }) => {
  if (!inApp()) return;
  e.preventDefault();
  const name = rest.join(':'), d = docOf(hash);
  const save = () => {
    if (d.text == null) { d.open = true; return invalidate(); } // the read failed: the card says why
    if (canSave()) return send(TYPES.save, { name, text: d.text });
    navigator.clipboard?.writeText(d.text);
    d.said = 'Copied. Update the app to save a file.'; invalidate();
  };
  if (d.text != null) save();
  else readDoc(hash, name).then(save);
});

// ---- The markdown card (views/filecard.js) -----------------------------------------------------------------------
const cardOf = id => {
  const entries = S.detail[id]?.entries ?? [], q = openQuestion(entries);
  const history = entries.filter(e => e.kind === 'question' && e.round !== q?.round).map(e => e.body ?? {});
  try { const fc = fileCardOf(q, { history }); return fc ? { fc, q, st: (S.fcard[`${id}#${q.round}`] ??= {}) } : null; } catch { return null; }
};
register('fmore', ({ args: [id] }) => {  const c = cardOf(id); if (c) { c.st.more = true; invalidate(); } });
// Show the whole file (read in place; that counts as opening it) or the changes again.
register('fview', ({ args: [id, mode] }) => {
  const c = cardOf(id); if (!c) return;
  c.st.whole = mode === 'whole';
  if (c.st.whole) { c.st.opened = true; readDoc(c.fc.hash, c.fc.name); }
  invalidate();
});
register('fchange', ({ args: [id] }) => { const c = cardOf(id); if (!c) return; c.st.change = true; c.st.empty = false; invalidate(); focusAfterPaint(() => document.getElementById('p-ans'), { end: true }); });
// Approve vN: the question's yes, or the words "Approve vN" when it has no yes to press.
register('fapprove', ({ args: [id] }) => {
  const c = cardOf(id); if (!c) return;
  const note = (S.draft[id] ?? '').trim();
  if (c.fc.yes) setPick(id, c.fc.yes);
  return submitAnswer(id, c.fc.yes ? note : note || `Approve v${c.fc.version}`, { where: 'page', card: 'file' });
});
// Change it first sends what should change; with no words it sends nothing and says so.
register('fsend', ({ args: [id] }) => {
  const c = cardOf(id); if (!c) return;
  const words = (S.draft[id] ?? '').trim();
  if (!words) { c.st.empty = true; invalidate(); focusAfterPaint(() => document.getElementById('p-ans')); return; }
  c.st.empty = false;
  const opts = answerOptions(c.q);
  if (c.fc.no || opts.length) setPick(id, c.fc.no ?? 'other');
  return submitAnswer(id, words, { where: 'page', card: 'file' });
});
// Closing the card tells the engine the file was read, only when its text was opened. Drawing or reloading the card never does.
register('fclose', ({ args: [id] }) => {
  const c = cardOf(id);
  if (c?.st.opened) post(`tickets/${enc(id)}/files/read`, { round: c.q.round, name: c.fc.name }).catch(() => {});
  if (c) delete S.fcard[`${id}#${c.q.round}`]; // opened again, the card starts at its changes
  goOn(here(), null);
});

// A click on option `key` of a ticket's open question: the pick it makes is kept per ticket (the one togglePick). Returns the question.
const pickOption = (id, key) => { const qq = openQuestion(S.detail[id]?.entries ?? []); setPick(id, togglePick(qq, pickOf(id), key)); return qq; };

// A pick of Something else puts the cursor at the end of its written field, so typing starts at once; any other pick leaves the
// focus where it is. fid: the box's field (g-ans) or the page's (p-ans).
export function pickedElse(id, key, fid) {
  const qq = openQuestion(S.detail[id]?.entries ?? []);
  if (!answerOptions(qq).some(o => o.other && o.key === key) || ![].concat(pickOf(id) ?? []).includes(key)) return false;
  S.noteOpen[id] = true; invalidate();
  focusAfterPaint(() => document.getElementById(fid), { end: true });
  return true;
}
const fieldOf = el => (el?.closest?.('.qnode') ? 'g-ans' : 'p-ans');

// The pick-of-several list, on the graph's question box and on the full page alike. The click keeps the focus, so Tab and Space go on from it.
const pickMany = ({ name, args, act, el }) => {
  const [id, ...rest] = args, key = rest.join(':');
  if (name === 'mall') { const cards = multiState(openQuestion(S.detail[id]?.entries ?? []), undefined).cards; setPick(id, rest[0] === 'all' ? cards.map(o => o.key) : []); }
  else { pickOption(id, key); if (pickedElse(id, key, fieldOf(el))) return; }
  invalidate(); focusAfterPaint(() => [...document.querySelectorAll('[data-act]')].find(x => x.dataset.act === act));
};
register('rtab', ({ args }) => { S.roundTab[args[0]] = { n: Number(args[1]), open: Number(args[2]) }; setJson(KEYS.roundTab, S.roundTab, session()); invalidate(); }); // a question's round tab; the draft stays in S.draft
register('mall', pickMany); register('mpick', pickMany);
register('gpick', ({ args, act }) => { // the pick keeps the focus, so Tab and Space go on from it
  const [id, ...rest] = args, key = rest.join(':');
  pickOption(id, key);
  if (pickedElse(id, key, 'g-ans')) return;
  invalidate(); focusAfterPaint(() => [...document.querySelectorAll('.qnode [data-act]')].find(x => x.dataset.act === act));
});
register('pick', ({ el, arg }) => {
  const id = el.dataset.for || S.r.ticket;
  pickOption(id, arg);
  if (!pickedElse(id, arg, 'p-ans')) invalidate();
});

// A compare in a question: drag anywhere on the picture to move the line.
// It listens first (capture) and keeps the press to itself, since the graph's own handlers would pan the canvas or swallow it.
on('pointerdown', e => {
  const c = e.target.closest('.qbody .cmp'); if (!c) return;
  e.preventDefault(); e.stopPropagation();
  const mv = ev => { const r = c.getBoundingClientRect(); S.split = Math.max(0, Math.min(100, (ev.clientX - r.left) / r.width * 100)); c.style.setProperty('--split', `${S.split}%`); };
  mv(e);
  const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}, { capture: true });
