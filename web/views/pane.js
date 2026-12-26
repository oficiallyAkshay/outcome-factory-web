// The new ticket pane (preview only, open with ?pane=new): it opens on where the ticket stands. First screen: the title, its state,
// one specific sentence, the result (a picture or the pull request) and the one action for the state. Everything else sits one
// click below, in "More". Built from model/pane.js; the old pane (views/sheet.js) stays until the last ticket of this outcome.
import { paneModel, STATE_WORD, briefOf, decisionsOf, historyOf, pictures } from '../model/pane.js';
import { plural } from '../model/words.js';
import { esc, prose } from '../ui/html.js';
import { ciHtml, redoFormHtml, noteFormHtml, voiceHtml, changeForm } from './sheet.js';
import { choiceCardsHtml } from './question.js';
import { rel } from '../ui/time.js';
import { rounds } from '../model/questions.js';

const SKELETON = '<div class="skel" style="width:40%"></div><div class="skel" style="width:80%;height:18px"></div><div class="skel"></div>';

function actionHtml(m, d, { note, redo, live }) {
  const a = m.action;
  if (!a) return '';
  if (a.kind === 'answer') return `<a class="btn acc p2-go" href="${esc(a.href)}">${esc(a.label)}</a>`;
  if (a.kind === 'open') return `<a class="btn acc p2-go" href="${esc(a.href)}" target="_blank" rel="noopener">${esc(a.label)}</a>`;
  if (a.kind === 'sign') return `<button type="button" class="btn acc p2-go" data-act="opause:${esc(a.id)}:off">${esc(a.label)}</button>`;
  if (a.kind === 'redo') return redoFormHtml(redo, live);
  return noteFormHtml(d, note);
}
function resultHtml(m, hideLink) {
  const pic = m.pictures[0] ? `<img class="p2-pic oimg" src="${esc(m.pictures[0].href)}" alt="${esc(m.pictures[0].name)}">` : '';
  const pr = m.pr && m.pr.url !== hideLink ? `<div class="p2-pr">${ciHtml(m.pr)}</div>` : '';
  return pic || pr ? `<div class="p2-res">${pic}${pr}</div>` : '';
}
const pic = (f, cls = 'oimg') => `<span class="ofig"><img class="${cls}" src="${esc(f.href)}" alt="${esc(f.name)}" loading="lazy"><span class="ocap">${esc(f.name)}</span></span>`;
const when = at => (at ? ` · ${rel(at, 'ago')}` : '');

function briefPart(d) {
  const b = briefOf(d.body);
  if (!b) return '<p class="empty">The record holds no brief for this ticket.</p>';
  const dw = b.done.length ? `<div class="lab">Done when</div><ul class="p2-dw">${b.done.map(l => `<li>${prose(l)}</li>`).join('')}</ul>` : '<p class="empty">The record holds no Done when line.</p>';
  return `${b.brief ? `<div class="p2-brief">${esc(b.brief)}</div>` : ''}${dw}`;
}
function decisionsPart(d, m, o) {
  const top = m.pictures[0]?.href, ds = decisionsOf(d.entries, o.api).map(x => ({ ...x, pictures: x.pictures.filter(p => p.href !== top) })), seen = new Set(ds.flatMap(x => x.pictures.map(p => p.href)).concat(top ?? []));
  const loose = pictures(d.entries, o.api).filter(p => !seen.has(p.href));
  const one = x => {
    const r = rounds(d.entries).find(q => q.round === x.round), said = x.said;
    const others = (x.choices ?? []).length ? `<details class="p2-opts"><summary>Other options</summary>${choiceCardsHtml(x.choices, r.answer.body)}</details>` : '';
    const reply = o.redo.round === x.round ? changeForm(r, o.redo, said, o.live) : `<button type="button" class="lnk sm" data-act="redo:round:${x.round}">Change the answer</button>`;
    return `<div class="rnd ans"><span class="k">Question ${x.round}${when(x.at)}</span><p class="rq">${prose(x.text)}</p>
      ${x.picked.length ? `<div class="ra"><span class="m">You picked:</span> ${x.picked.map(esc).join(', ')}</div>${x.note ? `<div class="ra">“${prose(x.note)}”</div>` : ''}` : `<div class="ra"><span class="m">Your answer:</span> “${prose(x.note)}”</div>`}
      ${x.pictures.length ? `<div class="ogrid">${x.pictures.map(p => pic(p)).join('')}</div>` : ''}
      ${x.files.length ? `<div class="qfiles">${x.files.map(f => `<a class="lnk" href="${esc(f.href)}" target="_blank" rel="noopener">${esc(f.name)}</a>`).join('')}</div>` : ''}
      ${others}${reply}</div>`;
  };
  const rest = loose.length ? `<div class="rnd"><span class="k">Pictures of the ticket</span><div class="ogrid">${loose.map(p => pic(p)).join('')}</div></div>` : '';
  return ds.length || rest ? `${ds.map(one).join('')}${rest}${voiceHtml(d.entries ?? [], o.play)}` : '<p class="empty">No question has been answered on this ticket.</p>';
}
function historyPart(d, m) {
  const rows = historyOf(d, { skip: m.sentence }); // a row the first screen already says is not said again
  return rows.length ? `<div class="cyc">${rows.map(r => `<div><span class="m">${r.at ? rel(r.at, 'ago') : ''}</span><span>${prose(r.text)}</span></div>`).join('')}</div>` : '<p class="empty">The record holds no events for this ticket.</p>';
}
// What sits below the first screen: three parts, each one click (the brief with its Done when, the decisions, the history), then the
// controls the state did not put first. The details share a name, so one is open at a time.
function moreHtml(m, d, o) {
  const k = m.action?.kind, ctl = [];
  if (m.others) ctl.push(`<div class="p2-others">${plural(m.others, 'more open question')}: <a class="lnk" href="#/needs/${encodeURIComponent(d.id)}">answer them after the first</a></div>`);
  if (k !== 'redo' && m.state !== 'cancelled') ctl.push(redoFormHtml(o.redo, o.live));
  if (k !== 'note' && !['cancelled', 'done'].includes(m.state)) ctl.push(noteFormHtml(d, o.note));
  const part = (key, title, body) => `<details class="p2-part" name="p2" data-part="${key}"><summary>${title}</summary><div class="p2-below">${body}</div></details>`;
  const parts = [part('brief', 'Brief', briefPart(d)), part('decisions', 'Decisions', decisionsPart(d, m, o)), part('history', 'History', historyPart(d, m))];
  const c = ctl.filter(Boolean).join('');
  const redo = k !== 'redo' && m.state !== 'cancelled', note = k !== 'note' && !['cancelled', 'done'].includes(m.state);
  if (c) parts.push(part('actions', redo && note ? 'Redo or add a note' : redo ? 'Redo' : note ? 'Add a note' : 'More questions', c));
  return `<div class="p2-more">${parts.join('')}</div>`;
}

export function paneHtml(d, { now, ctx, note = {}, why, redo = {}, ci = null, api = '', docs = {}, play = null } = {}) {
  if (!d) return `<aside class="sheet pane2" aria-busy="true">${SKELETON}</aside>`;
  if (d.error) return `<aside class="sheet pane2"><p class="empty">${esc(d.error)}</p><button type="button" class="btn sm" data-act="reopen">Try again</button></aside>`;
  const m = paneModel(d, { ctx, ci, now, api, why });
  const live = (d.runs ?? []).some(r => r.ended == null && ['running', 'cancelling'].includes(r.state));
  const o = { note, redo, live, now, api, docs, play };
  return `<aside class="sheet pane2 p2-${m.state}" aria-label="Ticket ${esc(d.id)}" data-state="${m.state}">
    <div class="p2-h"><span class="id">${esc(d.id)}</span><h3>${prose(m.title)}</h3></div>
    <div class="p2-state"><span class="p2-chip">${esc(STATE_WORD[m.state])}</span></div>
    <p class="p2-say">${prose(m.sentence)}</p>
    ${resultHtml(m, m.action?.kind === 'open' ? m.action.href : null)}
    <div class="p2-act">${actionHtml(m, d, o)}</div>
    ${moreHtml(m, d, o)}</aside>`;
}
// The preview address: the app's own address with ?pane=new (draw.js reads the address and passes it here). Nothing else turns the pane on.
export const paneOn = search => new URLSearchParams(search ?? '').get('pane') === 'new';
