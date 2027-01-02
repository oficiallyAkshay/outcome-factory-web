// The learning page's markup: pure functions from data to HTML. The clock comes in as options.now. The data functions are in ./learning-model.js.
import { esc, prose } from '../ui/html.js';
import { plural } from '../model/words.js';
import { rel } from '../ui/time.js';
import { LESSON_TABS, LESSON_SCOPES, LEVELS, lessonRow, lessonIn, lessonTree, lessonOrder } from '../model/lessons.js';
import { button, chip } from '../ui/parts.js';

const day = at => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const D = 864e5;
const STATUS_WORD = { proposed: 'Learned', kept: 'Kept', retired: 'Retired' };
const GLYPH = {
  level: '<svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true"><rect x="2" y="2" width="10" height="10" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  dir: '<svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true"><path d="M2 4.2c0-.7.5-1.2 1.2-1.2h2.4l1.2 1.4h4c.7 0 1.2.5 1.2 1.2v4.2c0 .7-.5 1.2-1.2 1.2H3.2C2.5 11 2 10.5 2 9.8z" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
  file: '<svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true"><path d="M4 1.8h4l2.5 2.5v7.4c0 .3-.2.5-.5.5H4a.5.5 0 0 1-.5-.5V2.3c0-.3.2-.5.5-.5z" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
  runs: '<svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M7 4.2V7l1.8 1.2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
};

// The page before its first read: the real header words, the tree, the list and the review sheet as quiet places in the real grid, so the
// lessons fill in with nothing moving.
const SK = (w, h = '') => `<div class="skel" style="width:${w}${h ? `;height:${h}` : ''}"></div>`;
export const learningPlaceHtml = () => `<div class="lrn" aria-busy="true" data-state="loading" role="status" aria-label="Reading the lessons">
    <header class="vhead"><h1>Learnings</h1><div class="lacts lchips">${Object.values(LESSON_TABS).map(l => chip('disabled', l)).join('')}</div></header>
    <nav class="ltree unread" data-reading="the list" aria-hidden="true">${[70, 50, 60, 45, 55, 40].map(w => `<div class="ltn" style="padding-block:0">${SK(w + '%')}</div>`).join('')}</nav>
    <div class="lmain" aria-hidden="true">${[0, 1].map(() => `<section class="lgrp unread" data-reading="the lessons"><h2>${SK('90px', '10px')}</h2>${[85, 70, 78].map(w => `<div class="lrow"><span class="tx">${SK(w + '%')}</span></div>`).join('')}</section>`).join('')}</div>
    <aside class="sheet lsheet unread" data-reading="the sheet" aria-hidden="true"><div class="lcrumb">${SK('40%', '10px')}</div>${SK('85%', '18px')}${SK('70%')}${SK('55%')}</aside>
  </div>`;

// run: id -> { ticket, title, href, at } for each source, from the runs the page already has.
export function learningHtml(lessons, { sel, now, tab = 'proposed', scope = 'all', edit = null, msg = null, busy = null, run = () => null, reading = false } = {}) {
  if (lessons === undefined) return learningPlaceHtml();
  if (lessons === null) return `<div class="body"><div class="center calm" role="status"><h2>The lessons did not load</h2>${button('acc', `data-act="lretry"`, `Try again`)}</div></div>`;
  const all = lessons.map(lessonRow);
  if (!LESSON_TABS[tab]) tab = 'proposed';
  const inTab = all.filter(l => l.status === tab);
  const node = lessonTree(all).some(n => n.key === scope) ? scope : 'all';
  const list = lessonOrder(lessons, { tab, scope: node });
  const s = list.find(l => l.id === sel) ?? list[0];

  const tabs = Object.entries(LESSON_TABS).map(([k, l]) => chip(`data-act="ltab:${k}" aria-pressed="${k === tab}"`, `${l} <span class="f">${all.filter(x => x.status === k).length}</span>`)).join('');
  const tree = [{ key: 'all', label: 'Everything', depth: 0, kind: 'level' }, ...lessonTree(all)].map(n => {
    const c = inTab.filter(l => lessonIn(l, n.key)).length;
    return `<button type="button" class="ltn ${n.kind}${c ? '' : ' nil'}" data-act="lscope:${esc(n.key)}" aria-pressed="${n.key === node}" style="--d:${n.depth}">${GLYPH[n.kind]}<span>${esc(n.label)}</span>${c ? `<b>${c}</b>` : ''}</button>`;
  }).join('');

  // History: lessons learned per day over the last 30 days, in the picked node, coloured by where each stands now.
  const scoped = all.filter(l => lessonIn(l, node));
  const today = Math.floor(now / D);
  const days = Array.from({ length: 30 }, (_, i) => {
    const d = today - 29 + i, on = scoped.filter(l => l.at && Math.floor(l.at / D) === d);
    return { d, n: on.length, by: Object.fromEntries(Object.keys(LESSON_TABS).map(k => [k, on.filter(l => l.status === k).length])) };
  });
  const max = Math.max(1, ...days.map(x => x.n));
  const learned = days.reduce((a, x) => a + x.n, 0); // no lesson in 30 days: no strip of empty days
  const hist = !learned ? '' : `<div class="lhist" role="img" aria-label="${plural(learned, 'lesson')} learned in 30 days">${days.map(x => `<span class="lbar" title="${esc(day(x.d * D))}: ${plural(x.n, 'lesson')}">${['retired', 'kept', 'proposed'].map(k => x.by[k] ? `<i class="${k}" style="height:${(x.by[k] / max) * 100}%"></i>` : '').join('')}</span>`).join('')}</div>`;

  const groups = [];
  for (const l of list) { const g = l.file ?? 'From runs'; if (groups.at(-1)?.[0] !== g) groups.push([g, []]); groups.at(-1)[1].push(l); }
  const row = l => `<a class="lrow" href="#/learning" data-lesson="${esc(l.id)}"${l.id === s?.id ? ' aria-current="true"' : ''}><span class="tx">${prose(l.text)}</span><span class="n">${l.at ? rel(l.at, 'ago') : ''}</span></a>`;
  const empty = { proposed: 'Nothing to review', kept: 'No lesson in use', retired: 'Nothing retired' }[tab];

  const src = id => { const r = run(id); return `<li>${r?.href ? `<a href="${esc(r.href)}">` : '<span>'}<span class="ni">${esc(r?.ticket ?? id)}</span> ${esc(r?.title ?? 'Run ' + id)}${r?.href ? '</a>' : '</span>'}${r?.at ? `<span class="f">${rel(r.at, 'ago')}</span>` : ''}</li>`; };
  // While a change is sent its buttons are off and the sheet says so.
  const acts = s && busy === s.id ? `${button('', `disabled aria-busy="true"`, `Saving…`)}` : s && (s.status === 'proposed' ? `${button('acc', `data-act="lesson:kept:${esc(s.id)}"`, `Keep <kbd>y</kbd>`)}${button('', `data-act="lesson:edit:${esc(s.id)}"`, `Change <kbd>e</kbd>`)}${button('', `data-act="lesson:retired:${esc(s.id)}"`, `Retire <kbd>x</kbd>`)}`
    : s.status === 'retired' ? `${button('', `data-act="lesson:kept:${esc(s.id)}"`, `Use again <kbd>y</kbd>`)}`
    : `${button('', `data-act="lesson:edit:${esc(s.id)}"`, `Change <kbd>e</kbd>`)}${button('', `data-act="lesson:retired:${esc(s.id)}"`, `Retire <kbd>x</kbd>`)}`);
  const events = s ? (Array.isArray(s.history) && s.history.length ? s.history : [{ at: s.at, status: 'proposed' }, ...(s.status !== 'proposed' ? [{ at: null, status: s.status }] : [])]) : [];
  const detail = s ? `<aside class="sheet lsheet" aria-label="Lesson">
      <div class="lcrumb">${esc(LEVELS[s.level])}${s.file ? ` <span>/</span> ${esc(s.file)}` : ' <span>/</span> From runs'}</div>
      ${edit?.id === s.id ? `<form data-act="lesson-edit" class="sec" style="gap:var(--s2)"><textarea class="inp" name="text" rows="3" aria-label="Lesson text">${esc(edit.text ?? s.text)}</textarea><div class="ltri">${button('acc sm', ``, `Save <kbd>⌘↩</kbd>`, { type: null })}${button('sm', `data-act="lesson:cancel:${esc(s.id)}"`, `Cancel`)}</div></form>` : `<h3>${prose(s.text)}</h3>`}
      <div class="ltri">${acts}</div>
      ${msg?.id === s.id ? `<span class="${msg.err ? 'msg-err' : 'msg-ok'}" role="status">${esc(msg.text)}</span>` : ''}
      <dl class="facts"><dt>Applies to</dt><dd>${esc(LESSON_SCOPES[s.scope])}${s.where ? ` · ${esc(s.where)}` : ''}</dd></dl>
      <section><h4>History</h4><ol class="lev">${events.map(e => `<li class="${esc(e.status)}"><span>${STATUS_WORD[e.status] ?? esc(e.status)}</span><span class="f">${e.at ? esc(day(e.at)) : ''}</span></li>`).join('')}</ol></section>
      ${s.runs.length ? `<section><h4>Runs <span>${s.runs.length}</span></h4><ul class="lsrc">${s.runs.slice(0, 8).map(src).join('')}</ul>${s.runs.length > 8 ? `<span class="f">${s.runs.length - 8} more</span>` : ''}</section>` : ''}
    </aside>` : '';

  return `<div class="lrn">
    <header class="vhead"><h1>Learnings <span>${all.length}</span>${all.some(l => l.sample) ? '<em class="tag">Sample</em>' : ''}</h1><div class="lacts lchips">${tabs}</div></header>
    <nav class="ltree" aria-label="Lesson files">${tree}</nav>
    <div class="lmain${reading ? ' reading' : ''}">${hist}${groups.map(([g, ls]) => `<section class="lgrp"><h2>${esc(g)} <span>${ls.length}</span></h2>${ls.map(row).join('')}</section>`).join('') || `<div class="zero">${empty}</div>`}</div>
    ${detail}</div>`;
}
