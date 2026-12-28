// The code viewer of a question (design draft for OSS-9689). One folded row says what is inside; one part for each file below it.
// Code is drawn as escaped text and never runs. The colours here come from a small stand-in for the design picture only: the build swaps it
// for the vendored highlighter, loaded when a viewer opens.
import { esc } from './html.js';
import { plural } from '../model/words.js';

const TOKEN = /(\/\/.*$)|('[^']*'|"[^"]*"|`[^`]*`)|\b(const|let|return|if|else|import|from|export|function|async|await|new|throw|for|of)\b|\b(\d+)\b/g;
function colour(text) {
  let out = '', at = 0;
  for (const m of text.matchAll(TOKEN)) {
    out += esc(text.slice(at, m.index));
    out += `<i class="${m[1] ? 'tc' : m[2] ? 'ts' : m[3] ? 'tk' : 'tn'}">${esc(m[0])}</i>`;
    at = m.index + m[0].length;
  }
  return out + esc(text.slice(at));
}
const sum = files => {
  const rows = files.flatMap(f => f.lines).filter(l => !l.hidden);
  const add = rows.filter(l => l.s === '+').length, del = rows.filter(l => l.s === '-').length;
  return { add, del, hidden: files.reduce((n, f) => n + f.lines.filter(l => l.hidden).length, 0) };
};
export function codeSummary(files) {
  const s = sum(files), kept = s.add + s.del;
  return `${plural(files.length, 'file')}, ${kept ? `${plural(s.add, 'line')} added, ${s.del} removed` : `${plural(files.reduce((n, f) => n + f.lines.length, 0), 'line')}`}`;
}
const row = l => l.hidden
  ? `<div class="cvr hid"><span class="cvs"></span><span class="cvt">${plural(l.hidden, 'line')} hidden: ${esc(l.why)}</span></div>`
  : `<div class="cvr ${l.s === '+' ? 'add' : l.s === '-' ? 'del' : ''}"><span class="cvs" aria-label="${l.s === '+' ? 'added' : l.s === '-' ? 'removed' : 'unchanged'}">${l.s === ' ' ? '' : l.s === '-' ? '−' : '+'}</span><code class="cvt">${colour(l.x)}</code></div>`;
export function codeViewer(files, { open = false, label = 'The code the question is about' } = {}) {
  if (!files?.length) return '';
  const parts = files.map(f => {
    const s = sum([f]);
    return `<section class="cvf" aria-label="${esc(f.name)}"><h4 class="cvh"><span class="cvn">${esc(f.name)}</span><small>${s.add ? `+${s.add}` : ''}${s.del ? ` −${s.del}` : ''}</small></h4><div class="cvb" tabindex="0" role="group" aria-label="Lines of ${esc(f.name)}">${f.lines.map(row).join('')}</div></section>`;
  }).join('');
  return `<details class="cv"${open ? ' open' : ''}><summary class="cvsum" aria-label="${esc(label)}: ${esc(codeSummary(files))}"><span class="cvc" aria-hidden="true"></span><b>Code</b><span class="cvm">${esc(codeSummary(files))}</span></summary><div class="cvparts">${parts}</div></details>`;
}
