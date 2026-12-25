// The cell-state study: draws cell-states.json with the app's own cell (web/ui/cells.js). No query: the grammar, every group, its rows
// and fixes, the hidden group and the combinations the engine rules out. ?view=pair&g=<id>: one group before (today) and after (its
// picked fix, or its fixes when none is picked yet) in dark and light, the owner's picture.
import { cellHtml } from '../../web/ui/cells.js';
import { esc } from '../../web/ui/html.js';
import { todayCell } from './cell-states-model.js';

const z3 = (h, z) => (z ? `<span class="z3">${h}</span>` : h);
const today = (cell, z = false) => { const { letter, ...o } = todayCell(cell); return z3(cellHtml(letter, o), z); };
// A fix cell: an app cell (as), with a badge or a line to the cell it waits on, or a look named by fill, tone, ring and glyph.
const fixCell = (d, z = false) => {
  if (d.as) {
    const c = cellHtml(d.as, { cls: d.badge ? "bdg" : '' });
    return z3(d.line ? `<span class="lnk">${c}<i class="ln"></i>${cellHtml(d.line)}</span>` : c, z);
  }
  return z3(`<i class="c fx" aria-hidden="true" data-fill="${d.fill}" data-tone="${d.tone}" data-ring="${d.ring}"${d.glyph ? ` data-glyph="${d.glyph}"` : ''}></i>`, z);
};
const src = r => (r.from ?? []).map(l => `<code>${esc(l)}</code>`).join('');
const VERDICT = g => (g.verdict === 'keep' ? 'Keep' : g.verdict === 'hidden' ? 'No cell' : g.pick ? `Picked ${g.pick}` : 'Pick one');

const rowsTable = (rows, full) => `<table><tr><th>Size</th><th>×3</th><th>Hover word</th><th>When</th>${full ? '<th>Code</th>' : ''}</tr>${rows.map(r => `<tr>
  <td class="cl">${today(r.cell)}</td><td class="big">${today(r.cell, true)}</td><td class="w">${esc(r.hover)}</td><td class="mut">${esc(r.facts)}</td>${full ? `<td class="src">${src(r)}</td>` : ''}</tr>`).join('')}</table>`;

const side = (f, cls) => `<div class="side ${cls}"><div class="row">${fixCell(f.draw)}${fixCell(f.draw, true)}<span class="tipw">${esc(f.word)}</span></div></div>`;
const fixCard = (g, f) => `<div class="fx-card${g.pick === f.key ? ' picked' : ''}"><div class="h"><b>${g.pick === f.key ? 'Picked' : 'Fix'} ${esc(f.key)}</b>${esc(f.look)}</div><div class="pair">${side(f, 'dk')}${side(f, 'lt')}</div></div>`;
const fixes = (g, list = g.fixes) => (list?.length ? `<div class="fixes" style="--n:${list.length}">${list.map(f => fixCard(g, f)).join('')}</div>` : '');

const head = g => `<header><div class="t"><h2>${esc(g.name)}</h2><span class="v ${g.verdict}${g.pick ? ' pk' : ''}">${VERDICT(g)}</span></div>
  <p><b>Needs:</b> ${esc(g.needs)}</p>${g.wrong && !g.pick ? `<p class="wrong"><b>Reads wrong:</b> ${esc(g.wrong)}</p>` : ''}${g.hiddenBy ? `<p class="mut"><code>${esc(g.hiddenBy)}</code></p>` : ''}</header>`;

const EG = {
  glyph: ['d', 'q', 'a', 'g'].map(l => z3(cellHtml(l), true)).join(''),
  line: fixCell({ as: 'n', line: 'd' }, true),
  motion: today('r', true) + today('a', true) + today('g', true),
};
const grammar = j => `<div class="box"><h3>One grammar for every cell</h3><div class="gram">${j.grammar.map(s => `<b>${esc(s.sign)}</b><span>${esc(s.means)}${s.still ? `<br><span class="mut">Still sign: ${esc(s.still)}</span>` : ''}</span><span class="eg">${EG[s.sign] ?? ''}</span>`).join('')}</div><p class="mut">${esc(j.grammarNote ?? '')}</p></div>`;

const full = j => { const shown = j.groups.filter(g => g.verdict !== 'hidden'); return `<h1>Every ticket cell state the engine can reach</h1>
  <p class="mut">${j.rows.filter(r => shown.some(g => g.id === r.group)).length} combinations in ${shown.length} groups, from <code>${esc(j.engine)}</code> src/stage.mjs and web/model/cells.js. Cells keep their size and place; ×3 is only to read them.</p>
  ${grammar(j)}
  ${j.groups.map(g => `<section class="grp">${head(g)}${rowsTable(j.rows.filter(r => r.group === g.id), true)}${fixes(g, g.pick ? g.fixes.filter(f => f.key === g.pick) : g.fixes)}</section>`).join('')}
  <div class="box"><h3>Ruled out: ${j.impossible.length} combinations the code never makes</h3><table><tr><th>Combination</th><th>Why not</th><th>Line</th></tr>
  ${j.impossible.map(x => `<tr><td>${esc(x.combo)}</td><td class="mut">${esc(x.why)}</td><td><code>${esc(x.line)}</code></td></tr>`).join('')}</table></div>`; };

// Before: each distinct look of the group today, with its hover words. After: the pick, or every fix to pick from.
const before = (j, g) => { const by = new Map(); for (const r of j.rows.filter(r => r.group === g.id)) by.set(r.cell, [...new Set([...(by.get(r.cell) ?? []), r.hover])]);
  return `<div class="bef"><h3>Before</h3>${[...by].map(([c, ws]) => `<div class="row">${today(c)}${today(c, true)}<span class="ws">${ws.map(w => `<span class="tipw">${esc(w)}</span>`).join('')}</span></div>`).join('')}</div>`; };
const pair = (j, g, only) => `<section class="grp pr">${head(g)}<div class="ba">${before(j, g)}<div class="arw">→</div><div class="aft"><h3>${g.pick ? 'After' : 'After: pick one'}</h3>${fixes(g, only ? g.fixes.filter(f => f.key === only) : g.pick ? g.fixes.filter(f => f.key === g.pick) : g.fixes)}</div></div></section>`;

const j = await (await fetch('cell-states.json')).json();
const q = new URLSearchParams(location.search), m = document.getElementById('m');
const g = q.get('view') === 'pair' && j.groups.find(x => x.id === q.get('g'));
const only = q.get('f');
if (g) m.className = `one n${g.pick || only ? 1 : g.fixes.length}`;
m.innerHTML = g ? pair(j, g, only) : full(j);
document.title = String(document.documentElement.scrollHeight);
