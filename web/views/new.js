// New outcome: a chat-led intake in one calm column, after Linear's new-issue flow. The planner asks one question at a
// time (an askQuestion part, with numbered choices) until the outcome is clear, then proposes it (a proposeOutcome
// part); the newest proposal is the form, edited in place, and Start sends it. msgs are AI SDK UI messages.
// Without a planner (planner === false) the same card is a plain form.
import { esc } from '../ui/html.js';
import { soonPrompt } from '../model/prompt.js';
import { goalText, GOAL_KEY } from '../model/voice.js';
import { micHtml, micNoteHtml, listeningHint } from './dictate.js';
import { attachHeadHtml, attachToolHtml, dropHtml } from './attach.js';
import { voiceToolHtml, recordingHtml, recording } from './voice.js';


const answeredQ = (q, a) => `<div class="nw-qa"><span class="nw-q">${esc(q)}</span><span class="nw-a">${esc(a)}</span></div>`;
function choiceButtons(p, q, busy) {
  if (!(q.choices ?? []).length) return '';
  const btn = (c, i) => `<button type="button" class="nw-choice" data-act="choose:${esc(p.toolCallId)}:${i}"${busy ? ' disabled' : ''}><kbd>${i + 1}</kbd><span>${esc(c)}</span></button>`;
  return `<div class="nw-choices">${q.choices.map(btn).join('')}</div>`;
}
function askPart(p, busy) {
  const q = p.input ?? {};
  if (p.state === 'output-available') return answeredQ(q.question, p.output?.answer ?? '');
  return `<div class="nw-ask"><div class="nw-q">${esc(q.question)}</div>${choiceButtons(p, q, busy)}</div>`;
}
function textPart(p, m) {
  if (!p.text.trim()) return '';
  return m.role === 'user' ? `<div class="nw-me">${esc(p.text)}</div>` : `<p class="nw-say-p">${esc(p.text)}</p>`;
}
function part(p, m, { last, busy }) {
  if (p.type === 'text') return textPart(p, m);
  if (p.type === 'tool-askQuestion') return askPart(p, busy);
  if (p.type === 'tool-proposeOutcome' && p !== last) return answeredQ('Proposed', p.input?.title ?? '');
  return '';
}
const addBtn = (act, text) => `<button type="button" class="nw-add" data-act="${act}">${text}</button>`;
const removeBtn = (act, i, what) => `<button type="button" class="x" data-act="${act}:${i}" aria-label="Remove ${what} ${i + 1}">×</button>`;
// A Done-when line is a short title on its first row and the sentence under it on the next, as the ticket door asks.
const lineInput = (l, i) => `<textarea data-line="${i}" rows="2" placeholder="A short title\nWhat a person or a check can see" aria-label="Done-when line ${i + 1}">${esc(l)}</textarea>`;
const lineRow = (l, i) => `<div class="nw-row"><span class="nw-n">${i + 1}</span>${lineInput(l, i)}${removeBtn('rmline', i, 'line')}</div>`;
// Each ticket serves one Done-when line, picked by the line's number (line 1 when the step names none).
function lineSelect(p, i, lines) {
  const at = Number.isInteger(p.line) ? p.line : 1, rows = lines.flatMap((l, n) => (l.trim() ? [n + 1] : []));
  if (!rows.length) return '';
  return `<select class="nw-line" data-planline="${i}" aria-label="Done-when line of ticket ${i + 1}">${rows.map(n => `<option value="${n}"${n === at ? ' selected' : ''}>Line ${n}</option>`).join('')}</select>`;
}
function planRow(p, i, lines) {
  const after = p.text.trim() && p.after?.length ? `<span class="nw-after">after ${esc(p.after.join(', '))}</span>` : '';
  const input = `<input data-plan="${i}" value="${esc(p.text)}" placeholder="A ticket" aria-label="Ticket ${i + 1}">`;
  return `<div class="nw-row"><span class="nw-n">${i + 1}</span>${input}<span class="nw-side">${after}${lineSelect(p, i, lines)}</span>${removeBtn('rmplan', i, 'ticket')}</div>`;
}
// A plan the ticket door refused: each fault where it sits, so the person fixes it in place.
const faultList = faults => (faults?.length ? `<ul class="nw-faults" role="alert">${faults.map(f => `<li><b>${esc(f.at)}</b> ${esc(f.text)}</li>`).join('')}</ul>` : '');
function proposalCard(f, { manual, busy, msg }) {
  const k = manual ? 'The outcome' : 'Proposed outcome';
  const limits = f.limits?.length ? `<div class="nw-limits">${f.limits.map(l => `<span>${esc(l)}</span>`).join('')}</div>` : '';
  const more = manual ? '' : `<div class="nw-more"><button type="button" class="btn sm" data-act="say:Ask more questions before the plan"${busy ? ' disabled' : ''}>Ask more questions</button></div>`;
  return `<form class="nw-prop" autocomplete="off">
      <div class="nw-k">${k}</div>
      <input class="nw-title" name="title" value="${esc(f.title)}" placeholder="Invoices reach customers in their own currency" aria-label="The outcome">
      <div class="nw-sec"><div class="nw-lab">${f.ongoing ? 'Kept true when' : 'Done when'}</div>${f.lines.map(lineRow).join('')}${addBtn('addline', '+ Add a line')}</div>
      <div class="nw-sec"><div class="nw-lab">Plan</div>${f.plan.map((p, i) => planRow(p, i, f.lines)).join('')}${addBtn('addplan', '+ Add a ticket')}</div>
      <div class="nw-sec"><div class="nw-lab">Repository</div><div class="nw-row"><span class="nw-n"></span><input name="repo" value="${esc(f.repo ?? '')}" placeholder="The repository the tickets run in" aria-label="Repository"></div></div>
      ${limits}
      ${faultList(msg?.faults)}
      ${more}
    </form>`;
}
function sayBox({ ask, last, busy }) {
  const ph = ask ? 'Invoices reach customers in their own currency' : last ? 'Tell the planner what to change' : 'Answer in your own words';
  const label = ask ? 'What should be true' : 'Message to the planner';
  const off = busy ? 'disabled' : '';
  const input = `<input class="inp" name="text" placeholder="${ph}" aria-label="${label}" ${off} required autofocus>`;
  const send = `<button class="btn sm${ask ? ' acc' : ''}" ${off}>${ask ? 'Start the intake' : 'Send'} <kbd>↩</kbd></button>`;
  return `<form class="nw-say${ask ? ' first' : ''}" data-act="chat">${input}${send}</form>`;
}
function footer(msg, busy) {
  const text = msg ? `<span class="${msg.err ? 'msg-err' : 'msg-ok'}">${esc(msg.text)}</span>` : '';
  const off = busy ? 'disabled' : '';
  const start = `<button type="button" class="btn acc" data-act="save:start" ${off}>Start <kbd>⌘↩</kbd></button>`;
  return `<footer class="nw-foot"><span class="nw-msg">${text}</span><span class="sp"></span>${start}</footer>`;
}

export function newHtml(f, { msgs = [], planner = null, busy = false, msg = null }) {
  const list = msgs ?? [];
  const qs = list.flatMap(m => m.parts.filter(p => p.type === 'tool-askQuestion')).length;
  const last = list.flatMap(m => m.parts.filter(p => p.type === 'tool-proposeOutcome')).at(-1);
  const manual = planner === false;
  const showCard = manual || !!last;
  const intent = list.find(m => m.role === 'user')?.parts.find(p => p.type === 'text')?.text;
  // The first user message is the headline, so the thread starts after it.
  // A message that answers a question shows once, in the question's row.
  const answers = new Set(list.flatMap(m => m.parts.filter(p => p.type === 'tool-askQuestion' && p.output?.answer).map(p => p.output.answer)));
  const shown = (m, k) => ((k === 0 && m.role === 'user') || (m.role === 'user' && m.parts.every(p => p.type !== 'text' || answers.has(p.text))) ? m.parts.filter(p => p.type !== 'text') : m.parts);
  const thread = list.map((m, k) => `${shown(m, k).map(p => part(p, m, { last, busy })).join('')}${m.error ? `<p class="nw-err">${esc(m.error)}</p>` : ''}`).join('');
  const ask = !manual && !msgs.length;
  const step = manual ? '' : `<span class="nw-step">${!msgs.length ? 'Describe it' : last ? 'Review the proposal' : `Question ${Math.max(1, qs)}`}</span>`;
  const typing = busy ? '<div class="nw-typing" aria-label="The planner is thinking"><i></i><i></i><i></i></div>' : '';
  return `<div class="nw"><header class="nw-top"><span class="nw-crumb">New outcome</span>${step}<span class="sp"></span><a class="btn sm" href="#/outcomes">Close <kbd>Esc</kbd></a></header>
    <div class="nw-scroll"><div class="nw-col">
      <h1>${esc(intent || (manual ? 'New outcome' : 'What should be true when this is done?'))}</h1>
      ${thread}${typing}
      ${showCard ? proposalCard(f, { manual, busy, msg }) : ''}${manual ? '' : sayBox({ ask, last, busy })}
    </div></div>
    ${showCard ? footer(msg, busy) : ''}</div>`;
}

// New outcome while the intake is not ready: the screen that stands in for newHtml above. Content on the left, a strip of art
// on the right. A prompt is read in a window over the page. Below, how to think of an outcome, in a short indented list.
const item = (act, name) => `<button type="button" class="btn ghost" role="menuitem" data-act="${act}">${name}</button>`;
// One split button: the main half copies the prompt, the chevron opens the other ways.
const split = ({ copied, menu }) => `<div class="soon-split">
        <button type="button" class="soon-way" data-act="copyprompt:direct">${copied ? 'Copied' : 'Copy prompt'}</button>
        <button type="button" class="soon-way soon-chev" data-act="promptmenu" aria-label="More options" aria-haspopup="menu" aria-expanded="${!!menu}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
        ${menu ? `<button type="button" class="soon-shut" data-act="promptmenu" aria-label="Close the menu" tabindex="-1"></button><div class="soon-menu" role="menu">${item('peekprompt:direct', 'View prompt')}${item('copyprompt:linear', 'Copy prompt for Linear')}${item('peekprompt:linear', 'View Linear prompt')}</div>` : ''}
      </div>`;

const SHAPE = `<section class="soon-think">
        <h2>How to think of an outcome</h2>
        <ul><li><b>Compound outcome</b><span>My app earns its first dollar</span>
          <ul>
            <li><b>Outcome</b><span>People can sign up and pay</span></li>
            <li><b>Outcome</b><span>The app is in the App Store</span></li>
            <li><b>Outcome</b><span>Freelancers hear about it</span></li>
          </ul></li></ul>
        <p>An outcome is something that should be true. A compound outcome holds several.</p>
        <p>It keeps looping until the outcome is done. It finds more work and suggests more ideas.</p>
      </section>`;

const promptWindow = (to, goal, copied) => `<div class="scrim"><button type="button" class="soon-shut" data-act="peekprompt:${to}" aria-label="Close the prompt" tabindex="-1"></button>
      <div class="soon-win" role="dialog" aria-modal="true" aria-label="The prompt">
        <header><b>${to === 'linear' ? 'Prompt for Linear' : 'Prompt'}</b><button type="button" class="btn sm" data-act="peekprompt:${to}">Close <kbd>Esc</kbd></button></header>
        <pre tabindex="0">${esc(soonPrompt(to, goal))}</pre>
        <footer><button type="button" class="btn acc" data-act="copyprompt:${to}">${copied === to ? 'Copied' : 'Copy prompt'}</button></footer>
      </div></div>`;

// The new-goal box: chips, the field, and a footer inside its border with the +
// tool, the mic and the voice tool on the left and the prompt's split button where the picture has Create outcome, until the
// intake is ready. A file goes in by +, paste or drop; the prompt carries the voice notes' transcripts and the other files' names
// (model/voice.js goalText).
function goalBox(goal, mic, split, attach, empty) {
  const rec = recording(GOAL_KEY, attach.rec), ph = rec ? 'Recording a voice note' : listeningHint(mic, 'What should be true when this is done?');
  const foot = rec ? recordingHtml(GOAL_KEY, attach.rec, attach.now) : `${attachToolHtml(GOAL_KEY, attach)}${micHtml('goal-text', mic)}${voiceToolHtml(GOAL_KEY, attach.voice)}<span class="sp"></span>${split}`;
  const bad = empty ? ' aria-invalid="true" aria-describedby="goal-empty"' : '';
  const ask = empty ? '<p class="goal-empty" id="goal-empty" role="alert">Fill this in first: what should be true?</p>' : '';
  return `<div class="pbox${attach.drag === GOAL_KEY ? ' atdrag' : ''}${empty ? ' empty' : ''}" data-attach="${GOAL_KEY}">${attachHeadHtml(GOAL_KEY, attach)}<textarea class="pfield" id="goal-text" data-act="goaltext" rows="3" placeholder="${ph}" aria-label="What should be true"${bad}>${esc(goal)}</textarea>
          <div class="pft">${foot}</div>${dropHtml(GOAL_KEY, attach)}</div>${ask}${micNoteHtml('goal-text', mic)}`;
}

export function soonHtml({ copied = null, peek = null, menu = false, goal = '', empty = false, mic = null, attach = {} } = {}) {
  return `<div class="soon">
    <div class="soon-main">
      <header class="soon-top"><a class="btn sm" href="#/outcomes">Close <kbd>Esc</kbd></a></header>
      <div class="soon-body">
        <h1>Still under construction.</h1>
        <p>For now, Claude Code can file it for you.</p>
        ${goalBox(goal, mic, split({ copied, menu }), attach, empty)}
        ${SHAPE}
      </div>
    </div>
    <div class="soon-art" aria-hidden="true"></div>
    ${peek ? promptWindow(peek, goalText(goal, attach.items?.[GOAL_KEY]), copied) : ''}</div>`;
}
