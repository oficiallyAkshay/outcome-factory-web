// Questions: the Needs you page (inbox and decision), the choices, the pick of several, the question node's body, the answer footer
// and the media a question carries. One component each, used by the graph's box and pane and by the full pages.
import { splitCommands, manyQ, readQuestion, options, answerOptions, tests, attachments, planGroups, kindOf, pagesOf, previewOf, pictureOf, multiState, multiWords, readable, pickedKeys, answeredLabels, picturesOf, ownOpts, followUp, pastRounds, questionBodies } from '../model/questions.js';
import { markdown } from '../ui/markdown.js';
import { makeHash } from '../model/route.js';
import { bareTitle } from '../model/outcomes.js';
import { stageWord, plural, dateWord } from '../model/words.js';
import { posOf } from '../model/lists.js';
import { esc, prose } from '../ui/html.js';
import { unlink } from '../model/text.js';
import { rel } from '../ui/time.js';
import { outHref } from './shared.js';
import { micHtml, micNoteHtml, listeningHint } from './dictate.js';
import { holdHtml, mediaCountHtml } from './media-hold.js';
import { attachHeadHtml, attachToolHtml, dropHtml } from './attach.js';
import { voiceToolHtml, recordingHtml, recording } from './voice.js';
import { button } from '../ui/parts.js';
import { signInHtml } from './signin.js';
import { pageBtnHtml } from './pagebtn.js';
import { qChatButton, lockHtml } from './qchat.js';
import { pageCardFor, pageRound } from './page-card.js';
import { tryFileCard, fileCardButtons } from './filecard.js';
import { npmCard, npmBodyHtml, isPhone } from './npm-card.js';
export { pageBtnHtml }; const none = () => ({});
export const qHead = t => esc(readQuestion(t).head);
export const qBrief = t => {
  const r = readQuestion(t);
  return esc(r.screen ? `${r.head} ${r.why[0].replace(/ \(this question did not record which\)/, '')}` : r.head);
};
export const qLines = t => {
  const r = readQuestion(t);
  const list = r.lines.map(l => `<li title="${esc(l.full)}">${esc(l.text)}</li>`).join('') + (r.more ? `<li class="qm">and ${r.more} more</li>` : '');
  if (r.screen) {
    const stopped = r.lines.length ? `<details class="qd"><summary>Show the stopped lines</summary><ul class="ql">${list}</ul></details>` : '';
    return `<ul class="ql why">${r.why.map(w => `<li>${esc(w)}</li>`).join('')}</ul>${stopped}`;
  }
  return r.lines.length ? `<ul class="ql">${list}</ul>` : '';
};
// The commands a question asks you to run (model/questions.js splitCommands: the engine's `command` or `commands`, else the text's own), each its own
// wrapping monospace block with a Copy button that copies the text exactly.
// copied: the command a Copy button just copied (its button says Copied).
export const qCommand = (q, text, copied = null) => {
  const cs = splitCommands(text ?? q?.body?.text ?? '', q).commands;
  if (!cs.length) return '';
  return `<div class="qcmds">${cs.map(c => `<div class="qcmd"><pre class="qcode"><code>${esc(c)}</code></pre><button type="button" class="qsec qcopy" data-act="gcopy">${copied === c ? 'Copied' : 'Copy'}</button></div>`).join('')}</div>`;
};

// ---- Needs you --------------------------------------------------------------------------------------------
// Why an answer was not sent: answerFor (model/questions.js) says a code, these are the words.
export const ANSWER_WORDS = {
  'no-question': 'There is no open question.',
  'write-answer': 'Write your answer.',
  'pick-many': 'Pick at least one, or write an answer.',
  'write-instead': 'Write what to do instead.',
  'pick-one': 'Pick an option or write an answer.',
  unknown: 'This answer cannot be sent.',
};
const cur = on => (on ? 'aria-current="true"' : '');
function answeredWhere(x) {
  if (x.elsewhere) return 'Another place answered this question first, so your answer was not sent. The answer above stands.';
  if (x.pending) return 'Outcome Factory reads it at its next check; then the ticket continues.';
  const byStage = { ready: 'The ticket is ready again. It starts when a slot is free.', running: 'The ticket is running again.', done: 'The ticket is done.',
    waiting: 'Outcome Factory read it and asked a follow-up; it is back in the list.' };
  return byStage[x.stage] ?? `The ticket is now ${esc(x.stage ? stageWord(x.stage).toLowerCase() : 'moving')}.`;
}
function answeredHtml(x, open, link, graph = false, chat = none) {
  const nxt = open[0];
  const nextAttrs = nxt ? (graph ? `href="#" data-act="gq:${esc(nxt.t.id)}"` : `href="${link(nxt.t.id)}"`) : '';
  const nextBtn = nxt ? button('acc', `${nextAttrs}`, `Next question <kbd>j</kbd>`, { tag: 'a' }) : '';
  const openBtn = x.outcome && !graph ? button('', `href="${outHref(x.outcome, 'tickets', x.id)}"`, `Open the ticket`, { tag: 'a' }) : '';
  return `<div class="body" style="gap:var(--s4)"><div class="dq"><div class="id">${esc(x.id)} · ${esc(bareTitle(x.title ?? ''))}${qChatButton(x.id, chat(x.id))}</div><h1>${qHead(x.question)}</h1>${qLines(x.question)}</div>
    <div class="goal"><div class="o">${x.elsewhere ? 'Answered elsewhere' : 'You answered'}</div><div><b>${prose(x.text)}</b></div></div>
    <p class="${x.pending ? 'f' : 'msg-ok'}" role="status" style="margin:0">${answeredWhere(x)}</p>
    <div style="display:flex;gap:var(--s2)">${nextBtn}${openBtn}</div></div>`;
}
export function needsHtml(list, { sel, detail, pick, draft = '', sent, note = false, answered = [], api = '', rail = true, now, copied = null, browse = null, docs = {}, tabs = {}, attach = {}, mic = null, preview = {}, fcard = {}, pcard = null, notNow = '', chat = none, link = id => makeHash({ view: 'needs', ticket: id }) }) {
  const open = list.filter(a => !answered.some(x => x.id === a.t.id));
  const a = open.find(x => x.t.id === sel), ans = answered.find(x => x.id === sel);
  const pos = posOf(browse ?? open.map(x => x.t.id), sel); // browse: every open question, in the order Previous and Next walk
  let main;
  if (ans) main = answeredHtml(ans, open, link, !rail, chat);
  else if (!open.length) main = `<div class="center calm"><h2>Nothing waits for you</h2><p>The factory asks here when a ticket needs your call.</p>${button('lg', `href="#/home"`, `Back to Home`, { tag: 'a' })}</div>`;
  else if (!a) main = `<div class="center calm${notNow ? ' qshort' : ''}"><h2>This question is not open</h2><p>${esc(sel ?? '')} has no question that waits for you now.</p>${button('lg', `href="${link(open[0].t.id)}"`, `Show the oldest open question`, { tag: 'a' })}${sel && !notNow ? `<div style="display:flex;justify-content:center">${qChatButton(sel, chat(sel))}</div>` : ''}</div>`;
  else if (!detail[a.t.id]) main = '<div class="body"><div class="skel" style="width:50%;height:20px"></div><div class="skel" style="width:80%"></div></div>';
  else main = decisionHtml(a, { pick, draft, sent, note, d: detail[a.t.id], api, graph: !rail, copied, pos, docs, tab: tabs[a.t.id], attach, mic, preview, fcard, pcard, chat });
  // The question is drawn alone: no inbox of other questions beside it (Previous and Next walk them).
  return `<div class="dec norail"><section class="pane">${main}</section></div>${notNow}`;
}

// ---- The pictures and files of a question -----------------------------------------------------------------

// The pictures a question shows (a look review), whole and in order. { src, label } or a plain src.
function picsHtml(images) {
  const list = (Array.isArray(images) ? images : []).map(i => (typeof i === 'string' ? { src: i } : i)).filter(i => i?.src);
  if (!list.length) return '';
  const fig = i => `<figure class="qpic"><img src="${esc(i.src)}" alt="${esc(i.label ?? '')}" loading="lazy">${i.label ? `<figcaption>${esc(i.label)}</figcaption>` : ''}</figure>`;
  return `<section class="sec"><div class="lab">${list.length === 1 ? 'Picture' : `${list.length} pictures`}</div><div class="qpics">${list.map(fig).join('')}</div></section>`;
}

// ---- The documents of a question (a report, a plan) -------------------------------------------------------

// Each one: its title, Read (the text opens in place) and Download (the .md file). state: what the page holds by hash,
// { open, text, error, said } (ctl/answer.js). A plan shows its version (Latest, or Replaced), its date and what changed; inside it
// sit its build notes and, on an open question, its earlier versions.
const verTag = f => (f.version ? `<span class="qver ${f.replaced ? 'old' : 'now'}">v${f.version} · ${f.replaced ? `Replaced${f.by ? ` by v${f.by}` : ''}` : 'Latest'}</span>` : '');
const metaOf = (...xs) => xs.filter(Boolean).map(esc).join(' · ');
function docPart(f, st = {}, head, held = false) {
  const h = esc(f.hash);
  const text = !st.open ? '' : st.error ? `<p class="msg-err" role="status">${esc(st.error)}</p>`
    : st.text == null ? '<div class="skel" style="width:70%"></div>' : `<div class="md" tabindex="0" aria-label="${esc(f.title)}">${markdown(st.text)}</div>`;
  const said = st.said ? `<span class="f" role="status">${esc(st.said)}</span>` : '';
  const bar = `<div class="qdoc-h"><span class="qdoc-t">${head}</span>${said}
      <button type="button" class="qsec" data-act="doc:${h}:${esc(f.name)}" aria-expanded="${!!st.open}">${st.open ? 'Close' : 'Read'}</button>
      <a class="qsec" href="${esc(f.href)}" download="${esc(f.name)}" data-act="docsave:${h}:${esc(f.name)}">Download</a></div>`;
  // The question's own document holds its place like the other kinds: its name and kind from the first frame, then its Read and Download.
  return `${held ? holdHtml({ kind: 'document', name: f.name, href: f.href, inner: bar }) : bar}${text}`;
}
const notesTitle = (n, own) => (own ? `Build notes${n.version ? ` for v${n.version}` : ''}` : `Build notes for ${n.plan}${n.version ? ` v${n.version}` : ''}`);
function docHtml(g, state = {}) {
  const head = g.note ? `<b>${esc(notesTitle(g, false))}</b><small>${esc(g.name)}</small>`
    : `<b>${esc(g.title)}</b>${verTag(g)}<small>${metaOf(g.name, g.date && dateWord(g.date), g.change)}</small>`;
  const sub = (f, cls, h) => `<div class="qsub ${cls}" data-key="doc-${esc(f.hash)}">${docPart(f, state[f.hash], h)}</div>`;
  const notes = g.notes.map(n => sub(n, 'note', `<b>${esc(notesTitle(n, true))}</b><small>${esc(n.name)}</small>`)).join('');
  const old = g.earlier.map(e => sub(e, 'old', `${verTag(e)}<small>${metaOf(e.date && dateWord(e.date), e.change)}</small>`)).join('');
  return `<div class="qdoc${g.replaced ? ' replaced' : ''}" data-key="doc-${esc(g.hash)}">${docPart(g, state[g.hash], head, true)}${notes}${old}</div>`;
}
// history: the ticket's other question bodies, so a plan knows when it was replaced; earlier: also list its earlier versions.
export const docsHtml = (q, api = '', state = {}, { history = [], earlier = true } = {}) =>
  planGroups(q, api, history).map(g => docHtml(earlier ? g : { ...g, earlier: [] }, state)).join('');

// The media a question carries, as the study shows them: two pictures named before and after make a compare (drag to move the line),
// a video plays in place, any other picture shows as it is. api: the engine's address.
const thumbLink = (f, i = 0, list = [f]) => holdHtml({ kind: 'picture', name: f.name, i: i + 1, n: list.length, w: f.w, h: f.h, href: f.href, inner: `<img src="${esc(f.href)}" alt="${esc(f.name)}">` });
const fileHold = (f, i = 0, list = [f]) => holdHtml({ kind: f.document ? 'document' : 'file', name: f.name, i: i + 1, n: list.length, href: f.href, inner: `<a class="lnk mh-open" href="${esc(f.href)}" target="_blank" rel="noopener">Open</a>` });
const videoHold = (f, i = 0, list = [f]) => holdHtml({ kind: 'video', name: f.name, i: i + 1, n: list.length, w: f.w, h: f.h, href: f.href, inner: `<video class="qvid" src="${esc(f.href)}" controls preload="metadata"></video>` });
const fileLink = f => `<a class="lnk" href="${esc(f.href)}" target="_blank" rel="noopener">${esc(f.name)}</a>`;
export function qMedia(q, api = '', chosen = null, split = 50) {
  const fs = attachments(q, api), pic = fs.filter(f => f.image), vid = fs.filter(f => f.video), files = fs.filter(f => !f.image && !f.video && !f.document && !f.entry);
  const named = re => pic.find(f => re.test(f.name));
  const before = named(/before|now|old|current/i), afterFile = named(/after|new|proposed/i);
  // A compare sets the pictures of the picked option, when it has one, against the page as it is now; else the picture named after.
  const own = chosen && !chosen.own ? pictureOf(q, chosen.image, api) : null;
  const after = own ? { href: own, label: chosen.label } : afterFile && afterFile !== before ? { href: afterFile.href, label: 'After' } : null;
  const cmp = before && after
    ? `<div class="cmp mh" data-kind="pair" data-state="load" style="--split:${Math.round(split)}%;--mh:${before.w ? `${before.w} / ${before.h}` : '520 / 300'}"><span class="mh-bar skel" aria-hidden="true"></span><span class="mh-cap"><b>Before and after</b><small>${esc(before.name)}</small></span><span class="mh-msg" role="status"><span class="mh-slow">Still loading…</span><span class="mh-fail">Could not load ${esc(before.name)}.</span><span class="mh-retry" role="button" tabindex="0" data-act="mhretry">Try again</span></span><img src="${esc(before.href)}" alt="Before"><img class="aft" src="${esc(after.href)}" alt="${esc(after.label)}">`
      + `<i class="hdl"></i><span class="tag l">Now</span><span class="tag r">${esc(after.label)}</span></div>`
    : '';
  const used = new Set(options(q).flatMap(o => picturesOf(q, o, api).map(p => p.src))); // a picture an option names shows with that option
  // Choices with their own pictures carry the evidence: loose pictures above them would push the choices out of view.
  const rest = used.size ? [] : pic.filter(f => !used.has(f.href) && (!cmp || (f !== before && (own || f !== afterFile))));
  const pics = rest.length ? `<div class="qpics">${rest.map((f, i) => thumbLink(f, i, rest)).join('')}</div>` : '';
  const videos = vid.map(videoHold).join('');
  return `${pageHolds(q, api)}${cmp}${pics}${videos}${files.length ? `<div class="qfiles mhs">${files.map(fileHold).join('')}</div>` : ''}`;
}

// ---- The choices ------------------------------------------------------------------------------------------

// The pick-of-several list, one component for the question box on the graph and the full question page: a toolbar (Select all,
// Select none, a live count) above one full-width card per choice, each a checkbox, a one-line title and a description of
// up to three lines (all of it on hover and focus). The written "Something else" field and the submit button sit with the form.
const cardInner = (op, thumb = '') => {
  const label = `<span class="ol"><b>${prose(readable(op.label ?? op.key))}</b>${op.suggested ? '<i class="rec">suggested</i>' : ''}</span>`;
  return `<span class="mk" aria-hidden="true"></span><span class="ot">${label}${op.detail ? `<small>${prose(op.detail)}</small>` : ''}${thumb}</span>`;
};
// A choice's own pictures, each whole at its true shape with its label, in a grid that fits as many as the width holds (app.css).
// Clicking one opens it over the page (ui/zoom.js) and never picks the choice.
const fig = (p, hide = false, i = 0, n = 1) => `<span class="ofig"${hide ? ' hidden' : ''}>${holdHtml({ kind: 'picture', name: p.label || 'Picture', i: i + 1, n, w: p.w, h: p.h, href: p.src, inner: `<img class="oimg" src="${esc(p.src)}" alt="${esc(p.label)}">` })}${p.label ? `<span class="ocap">${esc(p.label)}</span>` : ''}</span>`;
export const picsOf = list => (list.length ? `<span class="ogrid">${list.map((p, i) => fig(p, false, i, list.length)).join('')}</span>` : '');
// Your words and the engine's reply, between a follow-up's title and its body.
const askedHtml = f => (f ? `<p class="qasked">You asked: &quot;${prose(f.asked)}&quot;</p>${f.reply.trim() ? `<p class="qtext">${prose(f.reply)}</p>` : ''}` : '');
const OTHER_LABEL = /^(none of these|something else)$/i;
// The same cards, read only, for a question already asked (the ticket panel's history): the ones that were answered are marked.
export function choiceCardsHtml(choices, answer = null, { q = null, api = '' } = {}) {
  const list = (choices ?? []).map(c => (typeof c === 'string' ? { label: c } : { label: c?.label, detail: c?.description ?? c?.detail, image: c?.image, images: c?.images })).filter(c => c.label && !OTHER_LABEL.test(c.label.trim()));
  const on = answeredLabels(list.map(c => c.label), typeof answer === 'string' ? { text: answer } : answer);
  const card = c => `<div role="listitem" class="op many${on.includes(c.label) ? ' pick' : ''}">${cardInner({ ...c, key: c.label, suggested: false }, q ? picsOf(picturesOf(q, c, api)) : '').replace('<span class="mk" aria-hidden="true"></span>', '').replace('</b>', `</b>${on.includes(c.label) ? '<i class="rec">your answer</i>' : ''}`)}</div>`;
  return `<div class="qopts plist ro" role="list">${list.map(card).join('')}</div>`;
}
// One earlier round, read only: its question, its own pictures and files, its choices (the one answered marked) and what was said.
// One part for the question pane's tab and the ticket history. r: { round, q: { body }, answer }.
export function pastRoundHtml(r, { api = '', docs = {}, id = '' } = {}) {
  const q = r.q, b = q.body ?? {}, said = r.answer?.body?.text ?? '';
  const files = attachments(q, api).filter(f => !f.document), pics = files.filter(f => f.image).map(f => ({ src: f.href, label: f.name })).filter(p => !options(q).some(o => picturesOf(q, o, api).some(x => x.src === p.src)));
  const ownPics = [{ images: [b.images ?? []].flat() }].flatMap(o => picturesOf(q, o, api));
  const all = [...ownPics, ...pics.filter(p => !ownPics.some(x => x.src === p.src))];
  const others = files.filter(f => !f.image).map(fileLink).join('');
  const opts = (b.choices ?? []).length ? choiceCardsHtml(b.choices, r.answer?.body, { q, api }) : '';
  // The marked card says which choice he picked; the line below shows only words of his own.
  const labels = (b.choices ?? []).map(c => (typeof c === 'string' ? c : c?.label)).filter(Boolean);
  const marked = answeredLabels(labels, r.answer?.body);
  const own = marked.length ? said.split('\n').slice(1).join('\n').trim() : said.trim();
  const ans = r.answer && own ? `<p class="qasked">You answered: &quot;${prose(own)}&quot;</p>` : '';
  return `<div class="dq rnd past">${id ? `<div class="id"><span>${esc(id)}</span></div>` : ''}<h1>${qHead(splitCommands(b.text ?? '', q).plain)}</h1>${qText(q)}${all.length ? `<div class="ogrid qpics">${all.map(p => fig(p)).join('')}</div>` : ''}${others ? `<div class="qfiles">${others}</div>` : ''}${docsHtml(q, api, docs, { earlier: false })}${opts}${ans}${pageRound(r, api)}</div>`;
}
// The tabs of a question with earlier rounds: one for each round, the newest (open) one last. Nothing for a question with one round.
export function roundTabsHtml(id, past, cur, sel) {
  if (!past.length) return '';
  const on = sel ?? cur, e = esc(id);
  const tab = (n, open) => `<button type="button" role="tab" data-act="rtab:${e}:${n}:${cur}" aria-selected="${n === on}">Round ${n}${open ? ' · Open' : ''}</button>`;
  return `<div class="tabs rtabs" role="tablist" aria-label="Rounds">${past.map(r => tab(r.round, false)).join('')}${tab(cur, true)}</div>`;
}
// The tab shown: an earlier round chosen, else the open one. Returns the past round to draw, or null for the open round.
// tab: { n, open } (the round looked at and the round that was open then). A choice made while an older round was open is dropped once a newer one is open.
const shownPast = (past, cur, tab) => { const n = tab && typeof tab === 'object' ? (tab.open === cur ? tab.n : null) : tab; return n != null && n !== cur ? past.find(r => r.round === n) ?? null : null; };
const pastPane = (a, past, shown, { api, docs }) => `<div class="body" data-rounds>${roundTabsHtml(a.t.id, past, a.q.round, shown.round)}<div role="tabpanel">${pastRoundHtml(shown, { api, docs, id: a.t.id })}</div></div>`;
export function multiPickHtml(q, id, pick, api = '', lock = false) {
  const { cards, on } = multiState(q, pick), e = esc(id);
  const card = op => {
    const picked = on.includes(op.key);
    const open = op.url ? `<a class="lnk2" href="${esc(op.url)}" target="_blank" rel="noopener" data-stop>Open ↗</a>` : '';
    const attrs = `role="checkbox" aria-checked="${picked}" class="op many${picked ? ' pick' : ''}"${lock ? ' disabled aria-disabled="true"' : ` data-act="mpick:${e}:${esc(op.key)}"`}`;
    return `<div class="opw${op.url ? ' lk' : ''}"><button type="button" ${attrs}>${cardInner(op, picsOf(picturesOf(q, op, api)))}</button>${open}</div>`;
  };
  return `<div class="pmulti"><div class="qopts plist" role="group" aria-label="Options">${cards.map(card).join('')}</div></div>`;
}

// The choices, one component for every question view (the 80% pane, the box beside a card, the Needs page): one full-width row
// each, stacked, never side by side: radio, letter, label, Suggested tag, key number, in the order of ownOpts (model/questions.js).
// act: how a row picks (the box and the page differ in the handler).
export { ownOpts };
export const chosenOf = (opts, pick, many) => {
  const on = pickedKeys(opts, pick, many), list = opts.filter(o => on.includes(o.key));
  return many ? list : list.slice(0, 1); // a pick-one draws one mark, also when two options share a key
};
const proCon = op => (op.pros?.length || op.cons?.length
  ? `<span class="pc">${(op.pros ?? []).map(x => `<div class="pro">${prose(x)}</div>`).join('')}${(op.cons ?? []).map(x => `<div class="con">${prose(x)}</div>`).join('')}</span>` : '');
function choiceRow(op, i, { q, id, chosenAll, api, media, page, lock }) {
  const e = esc(id), picked = chosenAll.includes(op);
  const thumb = /class="cmp"/.test(media) ? '' : picsOf(picturesOf(q, op, api));
  const open = op.url ? `<a class="lnk2" href="${esc(op.url)}" target="_blank" rel="noopener" data-stop>Open ↗</a>` : '';
  const letter = /^[A-Za-z0-9]{1,2}$/.test(String(op.key)) ? `<i class="okey">${esc(op.key)}</i>` : '';
  const act = page ? `data-act="pick:${esc(op.key)}" data-for="${e}"` : `data-act="gpick:${e}:${esc(op.key)}"`;
  const rec = op.suggested ? ' <i class="rec">Suggested</i>' : '', num = page && i < 9 ? `<kbd class="okn">${i + 1}</kbd>` : '';
  const label = `<span class="ol">${letter}<b>${prose(readable(op.label ?? op.key))}</b>${rec}${num}</span>`;
  const attrs = `role="radio" aria-checked="${picked}" class="op${picked ? ' pick' : ''}" ${lock ? 'disabled aria-disabled="true"' : act}`;
  const detail = op.detail ? `<small>${prose(op.detail)}</small>` : '';
  return `<div class="opw${op.url ? ' lk' : ''}"><button type="button" ${attrs}><span class="mk"></span><span class="ot">${label}${detail}${proCon(op)}${thumb}</span></button>${open}</div>`;
}
export function choicesHtml(q, id, { pick, api = '', media = '', page = false, lock = false }) {
  const many = manyQ(q), opts = ownOpts(q, many), chosenAll = chosenOf(opts, pick, many);
  if (many && opts.length) return multiPickHtml(q, id, pick, api, lock);
  if (!opts.length) return '';
  const c = { q, id, chosenAll, api, media, page, lock };
  return `<div class="qopts" role="${many ? 'group' : 'radiogroup'}" aria-label="Options">${opts.map((op, i) => choiceRow(op, i, c)).join('')}</div>`;
}

// ---- The decision page ------------------------------------------------------------------------------------

const waitsText = n => `${plural(n, 'ticket')} ${n === 1 ? 'waits' : 'wait'} for it`;
function goalBox(o, a) {
  if (!o) return '';
  const goalLine = o.lines.find(l => !l.met);
  const waiting = o.kids.filter(k => (k.blockers ?? []).includes(a.t.id)).length;
  const now = goalLine?.now ? `<b>${esc(goalLine.now)}</b>` : '';
  const line = goalLine ? `<div class="gnow">${now}</div><div>${esc(goalLine.text)}${waiting ? ` · ${waitsText(waiting)}` : ''}</div>` : waiting ? `<div>${waitsText(waiting)}</div>` : '';
  return `<div class="goal"><div class="o"><span class="id">${esc(o.id)}</span> <a class="lnk" href="${outHref(o.id)}"><b>${esc(o.title)}</b></a></div>${line}</div>`;
}
function testsTable(ts, opts, chosenAll) {
  if (!ts.length || !opts.length) return '';
  const sel = op => (chosenAll.includes(op) ? 'sel' : '');
  const cell = (t, op) => {
    const v = prose(t.values?.[op.key] ?? '–');
    return `<td class="${sel(op)} ${t.bad === op.key ? 'need' : ''}">${t.best === op.key ? `<b>${v}</b>` : v}</td>`;
  };
  const row = t => `<tr><td>${prose(t.name)}${t.note ? ` <span class="f">${prose(t.note)}</span>` : ''}</td>${opts.map(op => cell(t, op)).join('')}</tr>`;
  const head = opts.map(op => `<th class="${sel(op)}">${esc(op.key)}</th>`).join('');
  return `<section class="sec"><div class="lab">How each option was tested</div><table><thead><tr><th>Test</th>${head}</tr></thead><tbody>${ts.map(row).join('')}</tbody></table></section>`;
}
function attachmentsHtml(files) {
  if (!files.length) return '';
  const pics = files.filter(f => f.image), vids = files.filter(f => f.video), rest = files.filter(f => !f.image && !f.video);
  return `<div class="att mhs">${pics.map((f, i) => thumbLink(f, i, pics)).join('')}${vids.map(videoHold).join('')}${rest.map((f, i) => fileHold(f, i, rest)).join('')}</div>`;
}
// Choices with their own pictures carry the evidence: the loose pictures are not drawn above them.
const loose = (q, api) => { const own = !!q && options(q).some(o => pictureOf(q, o.image, api)); return attachments(q, api).filter(f => !f.document && !f.entry).filter(f => !(own && f.image)); };
function decisionHtml(a, { pick, draft, sent, note = false, d, api, graph = false, copied = null, pos = null, docs = {}, tab = null, attach = {}, mic = null, preview = {}, fcard = {}, pcard = null, chat = none }) {
  const card = npmCard(a, preview);
  const q = a.q, lock = !!chat(a.t.id).open, past = pastRounds(d.entries, q), shown = shownPast(past, q?.round, tab);
  if (shown) return pastPane(a, past, shown, { api, docs });
  const opts = q ? answerOptions(q) : [];
  const chosenAll = chosenOf(opts, pick, manyQ(q));
  const ts = q ? tests(q) : [], ctxText = q?.body?.context ?? q?.body?.detail ?? '';
  const findings = (d.entries ?? []).filter(e => ['finding', 'proof'].includes(e.kind) && (e.body?.text ?? '').trim()).slice(-3);
  const ticketBody = !q && a.t.body ? `<div class="ctx">${esc(unlink(a.t.body).slice(0, 600))}</div>` : '';
  const follow = followUp(d.entries, q, api), fst = fcard[`${a.t.id}#${q?.round}`] ?? {}, hist = { history: questionBodies(d?.entries, q) }; // the markdown card: views/filecard.js
  const { fc, docPart = docsHtml(q, api, docs, hist) } = tryFileCard(a, q, { api, hist, st: fst, docs });
  const extra = `${ticketBody}${pageHolds(q, api)}${ctxText ? `<div class="ctx">${prose(ctxText)}</div>` : ''}${attachmentsHtml(loose(q, api))}${docPart}`;
  const openLink = o => `<a class="lnk" href="${esc(o.url)}" target="_blank" rel="noopener">Open ${esc(o.label)} ↗</a>`, files = opts.some(o => o.url) ? `<div class="qfiles">${opts.filter(o => o.url).map(openLink).join('')}</div>` : '';
  const quote = e => `<div class="quote">${prose(e.body?.text)}</div>`;
  const found = !ts.length && findings.length ? `<section class="sec"><div class="lab">What the run found</div>${findings.map(quote).join('')}</section>` : '';
  const pageCard = pageCardFor(a, { pcard, note, draft, sent, api });
  if (pageCard) return `<div class="body" style="gap:var(--s5)">${roundTabsHtml(a.t.id, past, q?.round, null)}${questionHeadHtml(a, { link: !graph, extra, copied, follow, api, preview, chat: chat(a.t.id) })}${pageCard}</div>`;
  return `<div class="body" style="gap:var(--s5)">
    ${roundTabsHtml(a.t.id, past, q?.round, null)}${questionHeadHtml(a, { card, link: !graph, full: true, extra, copied, follow, api, preview, chat: chat(a.t.id) })}
    <form class="answer qbody" data-act="answer" data-id="${esc(a.t.id)}" autocomplete="off">
      ${fc?.yesNo || card ? '' : choicesHtml(q, a.t.id, { pick, api, page: true, lock })}${files}${testsTable(ts, opts, chosenAll)}
    ${found}
      ${picsHtml(q?.body?.images)}
      ${fc?.yesNo ? fileCardButtons(a, fc, { st: fst, draft, sent, noteOpen: note || !!draft }) : answerFooterHtml(a, { card, pick, draft, sent, note: note || !!follow, pos, fid: 'p-ans', follow: !!follow, attach, mic, lock })}
    </form></div>`;
}

// ---- The question node ------------------------------------------------------------------------------------

// The head, one component for every question view: the ticket id alone over the question text (no parent title, no round).
// link: the Needs page links the id to its ticket; the graph's pane and box never leave the graph.
// Open page: one press opens the question's page in the Mac's default browser (a link out: the app's webview hands it to the system;
// the page holds no engine token). The question and the typed answer stay as they are.
// The preview button: Start preview; while it starts the same button says so; ready shows Open and Stop; a failed start shows its reason in
// one line, the output behind a press, and Try again. On a phone whose address is out of reach it says to open it on the Mac.
// busy: what the page itself is doing (S.preview[id]): { busy: 'starting' | 'stopping', err }.
export function previewHtml(a, { preview = {}, phone = isPhone() } = {}) {
  const st = preview[a.t.id] ?? {}, p = previewOf(a.q, { phone, busy: st.busy });
  if (!p) return '';
  const id = esc(a.t.id), btn = (act, label, cls = 'btn sm', extra = '') => `<button type="button" class="${cls}" data-act="${act}" data-id="${id}" ${extra}>${label}</button>`;
  if (p.away) return `<div class="qpv" data-preview="away"><span class="f">Open this preview on the Mac. Its address cannot be reached from the phone.</span></div>`;
  if (st.busy === 'stopping') return `<div class="qpv" data-preview="stopping">${btn('previewstop', 'Stopping…', 'btn sm', 'disabled')}</div>`;
  if (p.state === 'starting') return `<div class="qpv" data-preview="starting">${btn('previewstart', 'Starting preview…', 'btn sm', 'disabled aria-busy="true"')}</div>`;
  if (p.state === 'ready') return `<div class="qpv" data-preview="ready">${button('sm', `data-open-preview href="${esc(p.href)}" target="_blank" rel="noopener"`, `Open ↗`, { tag: 'a' })}${btn('previewstop', 'Stop', 'btn sm')}</div>`;
  const why = p.state === 'failed' || st.err ? `<p class="msg-err" role="status">${esc(st.err ?? p.error)}</p>${p.state === 'failed' && p.output ? `<details class="qd"><summary>Show the output</summary><pre class="pvout"><code>${esc(p.output)}</code></pre></details>` : ''}` : '';
  return `<div class="qpv" data-preview="${why ? 'failed' : 'idle'}">${btn('previewstart', why ? 'Try again' : 'Start preview', 'btn sm')}${why}</div>`;
}
// What a question holds, in the order it shows: pictures (a before and after pair counts once), videos, pages, documents, other files.
export function mediaItems(q, api = '', full = false) {
  const fs = attachments(q, api).filter(f => !f.entry), optPics = q ? options(q).flatMap(o => picturesOf(q, o, api)) : [];
  const kinds = optPics.map(() => 'picture');
  if (full) { // the full page: the loose files (the pictures only when no choice has its own), the documents, the pages
    const own = !!q && options(q).some(o => pictureOf(q, o.image, api));
    for (const f of fs) if (f.document) kinds.push('document'); else if (f.image) { if (!own) kinds.push('picture'); } else kinds.push(f.video ? 'video' : 'file');
  } else { // the graph's box: a before and after pair once, loose pictures only when no choice names a picture
    const pic = fs.filter(f => f.image), has = re => pic.some(f => re.test(f.name)), pair = has(/before|now|old|current/i) && has(/after|new|proposed/i);
    if (pair) kinds.push('pair');
    if (!optPics.length) kinds.push(...pic.filter(f => !pair || !/before|now|old|current|after|new|proposed/i.test(f.name)).map(() => 'picture'));
    for (const f of fs) if (f.document) kinds.push('document'); else if (f.video) kinds.push('video'); else if (!f.image) kinds.push('file');
  }
  kinds.push(...pagesOf(q, api).map(() => 'page'));
  return kinds.map(kind => ({ kind }));
}
const pageHolds = (q, api) => { const ps = pagesOf(q, api); return ps.length ? `<div class="mhs">${ps.map((p, i) => holdHtml({ kind: 'page', name: p.title, i: i + 1, n: ps.length, href: p.entry?.hash ? `${api}/api/blobs/${encodeURIComponent(p.entry.hash)}` : '', inner: `<a class="lnk mh-open" href="${esc(p.href)}" target="_blank" rel="noopener">Open</a>` })).join('')}</div>` : ''; };
export function questionHeadHtml(a, { link = false, long = false, full = false, extra = '', copied = null, follow = null, api = '', preview = null, card = undefined, chat = null } = {}) {
  card = card === undefined ? npmCard(a, preview ?? {}) : card;
  const q = a.q, raw = q?.body?.text ?? a.t.title ?? 'This ticket waits, but no question came with it.', id = esc(a.t.id), text = splitCommands(raw, q).plain; // the title keeps the sentence, the commands get blocks
  const idHtml = link ? `<a class="lnk" href="${makeHash({ view: 'ticket', ticket: a.t.id })}">${id}</a>` : `<span>${id}</span>`;
  const longCls = long || readQuestion(text).head.length > 160 ? 'long' : '';
  if (card) return `<div class="dq qcardw"><div class="id">${idHtml}${pageBtnHtml(q, api, { id: a.t.id, preview: preview ?? {} })}${chat ? qChatButton(a.t.id, chat) : ''}</div><h1 class="">${esc(card.title)}</h1>${npmBodyHtml(a, card, qCommand(q, null, copied))}${extra}</div>`;
  return `<div class="dq"><div class="id">${idHtml}${pageBtnHtml(q, api, { id: a.t.id, preview: preview ?? {} })}${chat ? qChatButton(a.t.id, chat) : ''}</div>${preview ? previewHtml(a, { preview }) : ''}<h1 class="${longCls}">${qHead(text)}</h1>${mediaCountHtml(mediaItems(q, api, full))}${qLines(text)}${askedHtml(follow)}${qText(q)}${preview ? signInHtml(a, { preview, phone: isPhone() }) : ''}${qCommand(q, raw, copied)}${extra}</div>`;
}
// The question's body under its title, above the choices: the engine's detail (what is asked, why, what each answer changes),
// whole and wrapped. An older question with no body shows its first evidence item instead, except a pick question: there each
// evidence item is one finding's whole report, so the choice cards start right under the title.
const qText = q => {
  const b = q?.body ?? {}, ev = b.picks ? null : [b.evidence ?? []].flat().find(e => typeof e === 'string' && e.trim());
  const t = (typeof b.body === 'string' && b.body.trim()) || ev?.trim();
  return t ? `<p class="qtext">${prose(t)}</p>` : '';
};

// Previous and next, shown while more than one question is open. Browsing only: they never answer, skip or dismiss, and a pick or a
// note not sent stays with its question. k and j do the same.
function navHtml(id, pos) {
  if (!pos || pos.of < 2) return '';
  const btn = (by, off, word, key, mark) => `<button type="button" class="qsec qstep" data-act="gstep:${by}:${id}" aria-label="${word} question" title="${word} question (${key})"${off ? ' disabled' : ''}>${mark}</button>`;
  return `<div class="qnav">${btn(-1, pos.n <= 1, 'Previous', 'k', '‹')}<span class="npos">${pos.n} of ${pos.of}</span>${btn(1, pos.n >= pos.of, 'Next', 'j', '›')}</div>`;
}

// The answer footer, one component for every question view, at the bottom of the pane or box. First: add, mic and voice note, together as the
// approved picture draws them, then previous and next. Left: Select all, Select none
// and the count (a pick of several only), Full page (the box only). Right: Add note (secondary), then the primary Send. The note field
// stays hidden until Add note is clicked (or there is nothing to pick, or a pick of Something else asks for words).
function notePlaceholder({ many, mw, kind, chosenAll, follow }) {
  if (many) return mw.field;
  if (follow && !chosenAll.some(o => o.other)) return 'Ask or answer in your own words';
  if (kind === 'text') return 'Write your answer';
  return chosenAll.some(o => o.other) ? 'Write what to do instead' : chosenAll[0] ? 'Anything to add' : 'Write your answer';
}
export function answerFooterHtml(a, { pick, draft = '', sent = null, note = false, full = false, pos = null, fid = 'g-ans', follow = false, attach = {}, mic = null, card = null, lock = false }) {
  if (lock) return `<div class="qans">${lockHtml()}</div>`; // the chat is open: no option, note, file, voice or send; the pick and the note stay in the page's state
  const q = a.q, id = esc(a.t.id), many = manyQ(q), kind = q ? kindOf(q) : 'text', chosenAll = chosenOf(ownOpts(q, many), pick, many);
  const mw = many ? multiWords(q, pick, !!draft.trim()) : null, ms = many ? multiState(q, pick) : null;
  const key = a.t.id, drag = attach.drag === key ? ' atdrag' : '';
  // Attaching lives with the note: the + tool shows only with the note field, and a box holding files keeps the field open.
  const open = note || !!draft || (!card && kind === 'text' && !ownOpts(q, many).length) || chosenAll.some(o => o.other) || !!attach.items?.[key]?.length || attach.rec?.key === key;
  const all = many && ms.cards.length
    ? `<button type="button" class="qsec" data-act="mall:${id}:all"${ms.on.length === ms.cards.length ? ' disabled' : ''}>Select all</button><button type="button" class="qsec" data-act="mall:${id}:none"${ms.on.length ? '' : ' disabled'}>Select none</button>`
      + `<span class="pcount" role="status" aria-live="polite">${ms.on.length} of ${ms.cards.length} selected</span>` : '';
  const fullBtn = full ? `<button type="button" class="lnk" data-act="gfull:${id}">Full page</button>` : '';
  const err = sent?.err && !sent.attach ? `<span class="msg-err">${esc(sent.code ? ANSWER_WORDS[sent.code] ?? ANSWER_WORDS.unknown : sent.msg)}</span>` : '';
  const rec = recording(key, attach.rec), voiced = attach.rec?.key === key || (attach.items?.[key] ?? []).some(f => f.voice);
  const ph = rec ? 'Recording a voice note' : voiced && !draft ? 'Add text, or send the note as it is' : listeningHint(mic, notePlaceholder({ many, mw, kind, chosenAll, follow }));
  const p = card?.primary;
  const addNote = card ? `<button type="button" class="qsec${p && !p.quiet ? '' : ' qlast'}" data-act="npmnote:${id}">Add note</button>` : open ? '' : `<button type="button" class="qsec" data-act="gnote:${id}">Add note</button>`;
  const notNow = card?.later ? `<button type="button" class="qsec" data-act="npmlater" data-id="${id}">Not now</button>` : '';
  const stopBtn = card?.stop ? `<button type="button" class="qsec" data-act="npmstop" data-id="${id}">Stop</button>` : '';
  const send = card ? (p ? `<button type="button" class="${p.quiet ? 'qsec' : 'qadd'}" data-act="${p.act}" data-id="${id}"${p.busy ? ' disabled aria-busy="true"' : ''}>${esc(p.label)}</button>` : '')
    : sent?.busy ? '<button type="submit" class="qadd" disabled aria-busy="true">Sending…</button>' : `<button type="submit" class="qadd">${many ? mw.send : 'Send answer'}</button>`;
  // Files go with the answer (views/attach.js). With the note open, the chips, the field and the footer sit in one bordered box, the
  // tools inside its border, as the picked pictures draw it; the drop zone covers that box. With the note shut, the footer stands alone. A paste or drop on a shut note finds its key from the form's
  // data-id (ctl/attach.js opens the note).
  const foot = rec ? `<div class="qft">${recordingHtml(key, attach.rec, attach.now)}</div>` // a voice note records: stop, its time and bars, and Cancel (views/voice.js)
    : `<div class="qft${card ? ' qftc' : ''}">${open && !card ? attachToolHtml(key, attach) : ''}${micHtml(fid, mic)}${voiceToolHtml(key, attach.voice)}${navHtml(id, pos)}<div class="qtools">${all}${fullBtn}${err}</div>${addNote}${stopBtn}${notNow}${send}</div>`;
  const field = `<textarea class="field qnote" id="${fid}" name="text" rows="3" ${open ? '' : 'hidden'} placeholder="${ph}" aria-label="Answer">${esc(draft)}</textarea>`;
  const body = `${attachHeadHtml(key, attach)}${field}${foot}`;
  return open
    ? `<div class="qans${card ? ' qansc' : ''}"><div class="qbox${drag}">${body}${dropHtml(key, attach)}</div>${micNoteHtml(fid, mic)}</div>`
    : `<div class="qans${card ? ' qansc' : ''}${drag}">${body}${micNoteHtml(fid, mic)}${dropHtml(key, attach)}</div>`;
}

export function askNodeHtml(a, { pick, draft = '', sent = null, note = false, pos = null, api = '', split = 50, copied = null, docs = {}, entries = [], tab = null, attach = {}, mic = null, preview = {}, pcard = null, chat = none }) {
  const card = npmCard(a, preview);
  const q = a.q, lock = !!chat(a.t.id).open, many = manyQ(q), kind = q ? kindOf(q) : 'text';
  const chosen = chosenOf(ownOpts(q, many), pick, many)[0] ?? null;
  const id = esc(a.t.id);
  const past = pastRounds(entries, q), shown = shownPast(past, q?.round, tab);
  if (shown) return `<form class="qbody" data-act="ganswer" data-id="${id}" data-kind="${kind}" autocomplete="off"><div class="qscroll">${pastPane(a, past, shown, { api, docs })}</div></form>`;
  const media = qMedia(q, api, chosen, split), follow = followUp(entries, q, api);
  const pageCard = pageCardFor(a, { pcard: pcard && { ...pcard, split }, note, draft, sent, api });
  if (pageCard) return `<div class="qwrap"><div class="qbody"><div class="qscroll">${roundTabsHtml(a.t.id, past, q?.round, null)}${questionHeadHtml(a, { copied, follow, api, preview, chat: chat(a.t.id) })}${pageCard}</div></div></div>`;
  return `<div class="qwrap"><form class="qbody" data-act="ganswer" data-id="${id}" data-kind="${kind}" autocomplete="off">
      <div class="qscroll">${roundTabsHtml(a.t.id, past, q?.round, null)}${questionHeadHtml(a, { card, copied, follow, api, preview, chat: chat(a.t.id) })}${docsHtml(q, api, docs, { history: questionBodies(entries, q) })}${media}
      ${card ? '' : choicesHtml(q, a.t.id, { pick, api, media, lock })}</div>
      ${answerFooterHtml(a, { card, pick, draft, sent, note: note || !!follow, pos, full: true, follow: !!follow, attach, mic, lock })}
    </form></div>`;
}
