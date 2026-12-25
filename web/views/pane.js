// The new ticket pane (preview only, open with ?pane=new): it opens on where the ticket stands. First screen: the title, its state,
// one specific sentence, the result (a picture or the pull request) and the one action for the state. Everything else sits one
// click below, in "More". Built from model/pane.js; the old pane (views/sheet.js) stays until the last ticket of this outcome.
import { paneModel, STATE_WORD } from '../model/pane.js';
import { history } from '../model/questions.js';
import { plural } from '../model/words.js';
import { esc, prose } from '../ui/html.js';
import { ciHtml, redoFormHtml, noteFormHtml, runsHtml, historyHtml, briefHtml, qaHtml, plainBody, voiceHtml } from './sheet.js';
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
  const pic = m.pictures[0] ? `<img class="p2-pic" src="${esc(m.pictures[0].href)}" alt="${esc(m.pictures[0].name)}">` : '';
  const pr = m.pr && m.pr.url !== hideLink ? `<div class="p2-pr">${ciHtml(m.pr)}</div>` : '';
  return pic || pr ? `<div class="p2-res">${pic}${pr}</div>` : '';
}
// What sits below the first screen: the questions still open beyond the first, the controls the state did not put first, then the record.
function moreHtml(m, d, o) {
  const k = m.action?.kind, entries = d.entries ?? [];
  const bits = [];
  if (m.others) bits.push(`<div class="p2-others">${plural(m.others, 'more open question')}: <a class="lnk" href="#/needs/${encodeURIComponent(d.id)}">answer them after the first</a></div>`);
  if (k !== 'redo' && m.state !== 'cancelled') bits.push(redoFormHtml(o.redo, o.live));
  if (k !== 'note' && !['cancelled', 'done'].includes(m.state)) bits.push(noteFormHtml(d, o.note));
  const rs = rounds(entries);
  bits.push(qaHtml(rs.filter(r => r.answer), { d, now: o.now, redo: o.redo, live: o.live, api: o.api, docs: o.docs, rs }), voiceHtml(entries, o.play), briefHtml(plainBody(d.body), false),
    runsHtml(d, o.now, false), historyHtml(history(entries).filter(e => !['result', 'summary', 'attachment'].includes(e.kind)).slice(0, 8), o.now));
  return `<details class="p2-more"><summary>More</summary><div class="p2-below">${bits.filter(Boolean).join('')}</div></details>`;
}

export function paneHtml(d, { now = Date.now(), ctx, note = {}, why, redo = {}, ci = null, api = '', docs = {}, play = null } = {}) {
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
// The preview address: the app's own address with ?pane=new. Nothing else turns the new pane on.
export const paneOn = (search = globalThis.location?.search) => new URLSearchParams(search ?? '').get('pane') === 'new';
