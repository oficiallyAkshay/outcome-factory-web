// A finished outcome's pane: its done report, built to the agreed design from the
// pane's own parts (head, tabs, Done-when cards, side rows). A full report has Overview, Impact and the lists it holds; a short
// one (cancelled or stopped) says why it stopped, what was done and what was left, and has no Impact tab.
import { esc } from '../ui/html.js';
import { shareIcon } from '../ui/icons.js';
import { rel } from '../ui/time.js';
import { shortDay, clock } from '../model/words.js';
import { headFacts, reportTabs, reportTab, grouped, lineLabel, lineRepos, workCounts, measureValue, sourcesLine, readAt, timelineKind } from '../model/report.js';
import { closeTools } from './outcome.js';
import { button } from '../ui/parts.js';

// The design's marks: one line weight, drawn from the stroke.
const svg = (cls, body) => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const MISS = svg('mk', '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5h.01"/>');
const SHIELD = '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>';
const KEPT = svg('mk', `${SHIELD}<path d="M9 12l2 2 4-4"/>`), BROKEN = svg('mk', `${SHIELD}<path d="M9.5 9.5l5 5M14.5 9.5l-5 5"/>`);
const DONE = svg('mk', '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.5 2.5L16 9.5"/>');
const LEFT = svg('mk', '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>');
const NI = {
  ticketsDone: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.5 2.5L16 9.5"/>',
  filed: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  fixes: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17v3h3l5.3-5.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
  reviews: '<path d="M12 12c-2-2.67-4-4-6-4a4 4 0 1 0 0 8c2 0 4-1.33 6-4Zm0 0c2 2.67 4 4 6 4a4 4 0 0 0 0-8c-2 0-4 1.33-6 4Z"/>',
  cancelled: '<circle cx="12" cy="12" r="9"/><path d="M6 18L18 6"/>',
  outcomesFiled: '<path d="M6 3v12"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M15 6a9 9 0 0 0-9 9"/><path d="M18 15v6M21 18h-6"/>',
};

const day = at => (at ? esc(shortDay(Date.parse(at))) : '');
const dayTime = at => (at ? `${day(at)}, ${esc(clock(Date.parse(at)))}` : '');
const sec = (label, inner, cls = 'sec') => `<section class="${cls}">${label ? `<div class="lab">${label}</div>` : ''}${inner}</section>`;
const list = xs => (xs.length > 1 ? `<ul>${xs.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : esc(xs[0] ?? ''));
// A row with a mark: Missed, Constraints, Done before, Left. One shape (the design's).
const markRow = (cls, mark, text, sub, title = '') => `<div class="rmrow ${cls}"${title ? ` title="${title}"` : ''}><span class="rmk">${mark}</span><span>${esc(text)}${sub ? `<span class="sub">${esc(sub)}</span>` : ''}</span></div>`;

// ---- Head and tabs ---------------------------------------------------------------------------------------------------

function headHtml(o, r, tab) {
  const h = r ? headFacts(r) : { word: o.head?.cancelled ? 'Stopped' : 'Completed', facts: [] };
  const tabs = reportTabs(r).map(([k, l, n]) => `<a href="#" data-act="gtab:${k}" ${k === tab ? 'aria-current="page"' : ''}>${l}${n ? `<span>${n}</span>` : ''}</a>`).join('');
  return `<div class="phead">${closeTools()}<span class="id">${esc(o.id)}</span><h1>${esc(r?.title ?? o.title)}</h1><div class="pr"><b>${h.word}</b>${h.facts.length ? `<span>${esc(h.facts.join(' • '))}</span>` : ''}</div></div>
    <nav class="ptabs" aria-label="Report">${tabs}</nav>`;
}

// ---- Overview --------------------------------------------------------------------------------------------------------

function lineCard(l, repoList, of, n) {
  const facts = [['How it works now', l.now ? l.now.split('\n').filter(Boolean) : []], ['Changed', l.changes ?? []], ['Proof', [l.evidence]]]
    .filter(([, xs]) => xs.length).map(([k, xs]) => `<div><dt>${k}</dt><dd>${list(xs)}</dd></div>`).join('');
  const state = l.state === 'met' ? 'met' : l.state === 'wait' ? 'watch' : 'gap';
  const repos = repoList.length ? `<span class="rp">${esc(repoList.join(' • '))}</span>` : '';
  const word = l.state === 'met' ? '' : `<span class="dw-s">${esc(l.state[0].toUpperCase() + l.state.slice(1))}</span>`;
  return `<details class="dw ${state}"><summary class="dw-r" data-of="${esc(of)}" data-line="${n}" data-proof="${esc(of)}:${n}"><span class="tick" aria-hidden="true"></span><span class="dw-x">${esc(l.detail || l.text)}${repos}</span>${word}<span class="chev" aria-hidden="true"></span></summary>
    <div class="dw-b"><dl class="dw-f one">${facts}</dl></div></details>`;
}
const linesSec = (r, of) => { const rs = lineRepos(r); return r.lines?.length ? sec('Done when', `<div class="dwl">${r.lines.map((l, i) => lineCard(l, rs[i], of, i + 1)).join('')}</div>`) : ''; };
// A constraint is kept unless the report says it was broken (kept: false).
const consSec = r => (r.constraints?.length ? sec('Constraints', `<div class="rmrows">${r.constraints.map(c => (c.kept === false
  ? markRow('bad', BROKEN, c.text, c.result, 'Broken') : markRow('ok', KEPT, c.text, c.result, 'Kept'))).join('')}</div>`) : '');

function sideHtml(r) {
  // The plain name (owner/slug shows as slug), linked to GitHub, with a lock on a private one (the design's).
  const repo = x => { const url = /^[\w.-]+\/[\w.-]+$/.test(x.name) ? `https://github.com/${x.name}` : null, name = esc(x.name.split('/').pop());
    const lock = x.private === true ? `<span class="lk" title="Private" role="img" aria-label="Private">${shareIcon('lock', 12)}</span>` : '';
    return `<div class="it2"><span class="rn">${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${name}</a>` : `<span>${name}</span>`}${lock}</span><span class="k">${esc(x.what)}</span></div>`; };
  const work = workCounts(r.work).map(w => {
    const n = `<span>${esc(w.label)}</span><b>${NI[w.key] ? svg('ni', NI[w.key]) : ''}${esc(w.n)}</b>`;
    return `<div class="wn">${w.key === 'fixes' && r.fixes?.length ? `<a href="#" data-act="gtab:fixes">${n}</a>` : n}</div>`;
  }).join('');
  const tl = (r.timeline ?? []).map(x => `<li><i class="tlm ${timelineKind(x.text)}" aria-hidden="true"></i><span class="k">${dayTime(x.at)}</span>${esc(x.text)}</li>`).join('');
  return [r.repos?.length ? sec('Repositories', r.repos.map(repo).join('')) : '', work ? sec('Work', `<div class="nums">${work}</div>`) : '',
    tl ? sec('Timeline', `<ul class="rtl">${tl}</ul>`) : ''].join('');
}

function overviewHtml(r, of) {
  const main = r.kind === 'short'
    ? [`<p class="ogoal">${esc(r.why)}</p>`,
      sec('Done before it stopped', `<div class="rmrows">${r.done.length ? r.done.map(x => markRow('ok', DONE, x)).join('') : '<p class="zero">Nothing was done</p>'}</div>`),
      sec('Left', `<div class="rmrows">${r.left.length ? r.left.map(x => markRow('left', LEFT, x)).join('') : '<p class="zero">Nothing was left</p>'}</div>`),
      linesSec(r, of), consSec(r)]
    : [`<p class="ogoal">${esc(r.achieved)}</p>`,
      r.missed.length ? sec('Missed', `<div class="rmrows">${r.missed.map(m => markRow('bad', MISS, m.text, m.line ? lineLabel(r, m.line) : '')).join('')}</div>`) : '',
      linesSec(r, of), consSec(r)];
  return `<div class="ov"><div class="col">${main.join('')}</div><div class="col side">${sideHtml(r)}</div></div>`;
}

// ---- Impact: live values, each with the time it was read --------------------------------------------------------------

function measureRow(m) {
  const t = readAt(m);
  const when = m.stale
    ? `<span class="stale" title="${esc(m.error ?? '')}">Not read now${t ? `, last read ${rel(t, 'when')}` : ''}</span>`
    : t ? `Read ${rel(t, 'when')}` : 'Not read';
  return `<tr${m.stale ? ' class="stale"' : ''}><td>${esc(m.label)}</td><td class="n" title="${esc(m.unit)}">${esc(measureValue(m))}</td><td class="rd">${when}</td></tr>`;
}
function impactHtml(r) {
  if (!r.impact.length) return sec('', '<p class="zero">This report has no measures</p>');
  return grouped(r.impact).map(({ group, list: ms }) => `<section class="sec"><div class="imh"><h2>${esc(group || 'Impact')}</h2><p>${esc(sourcesLine(ms))}</p></div>
    <table class="imt"><tbody>${ms.map(measureRow).join('')}</tbody></table></section>`).join('');
}

// ---- The lists: Factory fixes, Learnings, Plans, Answers ---------------------------------------------------------------

const where = x => [x.at ? shortDay(Date.parse(x.at)) : '', x.where ?? '', x.ref ?? ''].filter(Boolean).join(' • ');
const fixesHtml = r => grouped(r.fixes).map(({ group, list: xs }) => sec(group ? esc(group) : '', `<div class="dw-t fx">${xs.map(x =>
  `<div><i class="c d" aria-hidden="true"></i><span>${esc(x.text)}${where(x) ? `<span class="rp">${esc(where(x))}</span>` : ''}</span></div>`).join('')}</div>`)).join('');
const learningsHtml = r => sec('', `<div class="dwl">${grouped(r.learnings).map(({ group, list: xs }) => `<details class="dw rlrn"><summary><span class="dw-x">${esc(group || 'Learnings')}<span class="ln">${xs.length}</span>${xs[0].where ? `<span class="rp">${esc(xs[0].where)}</span>` : ''}</span><span class="chev" aria-hidden="true"></span></summary>
  <div class="dw-b"><ul>${xs.map(x => `<li>${esc(x.text)}${x.at || x.ref ? `<span class="rp">${esc([x.at ? shortDay(Date.parse(x.at)) : '', x.ref ?? ''].filter(Boolean).join(' • '))}</span>` : ''}</li>`).join('')}</ul></div></details>`).join('')}</div>`);
function plansHtml(r) {
  const link = ref => (/^https?:\/\//.test(ref ?? '') ? `<a class="qsec" href="${esc(ref)}" target="_blank" rel="noopener">Open</a>` : '');
  return sec('', r.plans.map(p => `<div class="qdoc"><div class="qdoc-h"><span class="qdoc-t"><b>${esc(p.text)}</b><small>${esc([p.at ? shortDay(Date.parse(p.at)) : '', p.where ?? '', /^https?:/.test(p.ref ?? '') ? '' : p.ref ?? ''].filter(Boolean).join(' • '))}</small></span>${link(p.ref)}</div></div>`).join(''));
}
// An answer: the question it answered (its group), then your words.
const answersHtml = r => `<section class="tv-qa">${r.answers.map(a => `<div class="rnd">${a.group ? `<p class="rq">${esc(a.group)}</p>` : ''}<div class="ra"><span class="m">You:</span> “${esc(a.text)}”</div>${a.at ? `<span class="k">${day(a.at)}</span>` : ''}</div>`).join('')}</section>`;

const TABS = { overview: overviewHtml, impact: impactHtml, fixes: fixesHtml, learnings: learningsHtml, plans: plansHtml, answers: answersHtml };

// ---- The pane --------------------------------------------------------------------------------------------------------

// st: the report as read for this open: { state: 'loading' | 'ok' | 'none' | 'error', data, error }. A read again keeps the
// last report on screen while it runs.
export function reportPaneHtml(o, st, tab = 'overview') {
  const r = st?.data ?? null;
  tab = reportTab(r, tab); // a tab this report lacks (Impact on a short one) lands on Overview
  let body;
  if (r) body = TABS[tab](r, o.id);
  else if (!st || st.state === 'loading') body = '<div class="center"><p>Reading the report and its live values…</p></div>';
  else if (st.state === 'none') body = `<div class="center"><h2>No report yet</h2><p>${o.head?.cancelled ? 'The short report of why this outcome stopped' : 'The report of what this outcome did'} is written when it finishes. It shows here once it is saved.</p></div>`;
  else body = `<div class="center"><h2>Could not load the report</h2><p>${esc(st.error ?? '')}</p>${button('sm', `data-act="report:again"`, `Read again`)}</div>`;
  const busy = r && st.state === 'loading' ? '<p class="rbusy" role="status">Reading the live values again…</p>' : '';
  return `<aside class="gside pane rep" aria-label="Outcome ${esc(o.id)}">${headHtml(o, r, tab)}<div class="body">${busy}${body}</div></aside>`;
}
