// The attachment parts of the answer box and the goal box, after the picked media input study (a
// plain port of the AI Elements Prompt Input layout): the chips above the text field, the + tool with its menu in the footer,
// and the drop zone over the box while a file is dragged over it. One box is one key (model/attach.js); `view` is the page's
// attachment state: { items: {key: [item]}, menu, drag, msg: {key: text}, grab, voice, rec, play } (voice notes: views/voice.js).
import { esc } from '../ui/html.js';
import { metaOf } from '../model/attach.js';
import { voiceChipHtml, writingChipHtml } from './voice.js';

// Thin 1.6 strokes, after Lucide (ISC), as in the study.
const P = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6L6 18" stroke-width="2.2"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  img: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/>',
  crop: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/>',
  drop: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
};
const icon = (n, s = 16) => `<svg class="ico" viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true">${P[n]}</svg>`;

const removeBtn = (key, i, name) => `<button type="button" class="atx" data-act="attrm:${esc(key)}:${i}" aria-label="Remove ${esc(name)}" title="Remove">${icon('x', 10)}</button>`;
function chip(key, f, i, view) {
  if (f.voice) return voiceChipHtml(key, f, i, view.play);
  if (f.kind === 'image') { // a picture is a chip like a file: its thumbnail, its name (a grab says so), its size, and the remove button
    const pic = f.url ? `<img src="${esc(f.url)}" alt="">` : icon('img');
    return `<span class="atchip" title="${esc(f.name)}" data-att="${i}"><span class="atthumb${f.grab ? ' new' : ''}">${pic}</span><span class="atname"><b>${f.grab ? 'Screen region' : esc(f.name)}</b><span>${esc(metaOf(f))}</span></span>${removeBtn(key, i, f.name)}</span>`;
  }
  return `<span class="atchip" data-att="${i}"><span class="atic${f.kind === 'pdf' ? ' pdf' : ''}">${icon('file')}</span><span class="atname"><b>${esc(f.name)}</b><span>${esc(metaOf(f))}</span></span>${removeBtn(key, i, f.name)}</span>`;
}
// The chips above the text field, and the line that says why a file was not added or did not send.
export function attachHeadHtml(key, view = {}) {
  const items = view.items?.[key] ?? [], msg = view.msg?.[key], writing = view.rec?.key === key && view.rec.state === 'writing';
  const head = items.length || writing ? `<div class="athead" role="list" aria-label="Attached files">${items.map((f, i) => chip(key, f, i, view)).join('')}${writing ? writingChipHtml(view.rec) : ''}</div>` : '';
  return `${head}${msg ? `<p class="atmsg msg-err" role="status">${esc(msg)}</p>` : ''}`;
}
// The + tool: Pictures or files (the system's file picker), and Grab a screen region when the Mac app can grab one.
export function attachToolHtml(key, view = {}) {
  const open = view.menu === key, k = esc(key);
  const grab = view.grab ? `<button type="button" class="atmi" role="menuitem" data-act="attgrab:${k}">${icon('crop')} Grab a screen region</button>` : '';
  const menu = open ? `<div class="atmenu" role="menu"><button type="button" class="atmi" role="menuitem" data-act="attpick:${k}">${icon('img')} Pictures or files…</button>${grab}</div>` : '';
  return `<span class="attool"><button type="button" class="attb${open ? ' on' : ''}" data-act="attmenu:${k}" aria-label="Add files or a screen region" title="Add files or a screen region" aria-haspopup="menu" aria-expanded="${open}">${icon('plus')}</button>${menu}<input type="file" multiple hidden data-attach-input="${k}" tabindex="-1" aria-hidden="true"></span>`;
}
// Over the whole box while a file is dragged over it.
export const dropHtml = (key, view = {}) => (view.drag === key ? `<div class="atdz" aria-hidden="true"><span>${icon('drop')} Drop to add</span></div>` : '');
// What a box's attachment state is, for a drawer that keeps its html until its key changes (the graph's question box).
export const attachKey = (key, view = {}) => `${(view.items?.[key] ?? []).map(f => `${f.name}:${f.size}`).join(',')}|${view.menu === key}|${view.drag === key}|${view.msg?.[key] ?? ''}|${view.rec?.key === key ? `${view.rec.state}:${view.rec.levels.length}` : ''}|${view.play ? `${view.play.id}:${view.play.on}:${view.play.t}` : ''}`;
