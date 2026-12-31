// The meters under the graph tools: a small label beside its value, and a card on hover, focus or click. Pure markup from model/meters.js.
import { esc } from '../ui/html.js';
import { rel } from '../ui/time.js';

const cell = (c, tag, n) => `<${tag}${n ? ' class="n"' : ''}>${c && typeof c === 'object' ? ('chip' in c ? `<span class="mc-chip ${esc(c.tone)}">${esc(c.chip)}</span>` : rel(c.since, c.mode)) : esc(c)}</${tag}>`;
const table = t => `<table class="mc-t">${t.head ? `<tr>${t.head.map((c, i) => cell(c, 'th', i)).join('')}</tr>` : ''}${t.rows.map(r => `<tr>${r.map((c, i) => cell(c, 'td', i)).join('')}</tr>`).join('')}</table>`;

function bar(parts) {
  const ps = parts.filter(p => p.n > 0), sum = ps.reduce((a, p) => a + p.n, 0);
  if (!sum) return '';
  return `<div class="mc-bar" aria-hidden="true">${ps.map(p => `<i class="${esc(p.tone)}" style="flex-basis:${((p.n / sum) * 100).toFixed(1)}%"></i>`).join('')}</div>`
    + `<div class="mc-leg">${ps.map(p => `<span><i class="${esc(p.tone)}"></i><b>${esc(p.show)}</b> ${esc(p.label)}</span>`).join('')}</div>`;
}

// A line over its two axes: the top value and zero on the left, the span under it, and a dashed reference line when given.
function chart({ values, max = 0, unit = '', ref = null, refLabel = '', label }) {
  const w = 240, h = 48, hi = Math.max(max, ...values, ref == null ? 0 : ref * 1.25, 1);
  const y = v => (h - 1 - (v / hi) * (h - 2)).toFixed(1);
  const pts = values.map((v, i) => `${((i * w) / (values.length - 1)).toFixed(1)},${y(v)}`).join(' ');
  const top = `${Number.isInteger(hi) ? hi : hi.toFixed(1)}${unit}`;
  return `<div class="mc-cap">${esc(label)}${ref == null ? '' : ` · dashed: ${esc(refLabel)}`}</div><div class="mc-chart"><span>${esc(top)}</span><span>0${esc(unit)}</span>`
    + `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${ref == null ? '' : `<line x1="0" x2="${w}" y1="${y(ref)}" y2="${y(ref)}"></line>`}<polyline points="${pts}"></polyline></svg></div>`;
}

export function card(c) {
  return `<span class="mc" role="tooltip"><span class="mc-h"><b>${esc(c.head)}</b>${c.sub ? `<span>${esc(c.sub)}</span>` : ''}</span>`
    + `${c.bar ? bar(c.bar) : ''}${c.chart ? chart(c.chart) : ''}${(c.tables ?? []).map(table).join('')}`
    + `${c.asOf ? `<span class="mc-note">Read ${rel(c.asOf, 'ago')}</span>` : ''}${c.note ? `<span class="mc-note">${esc(c.note)}</span>` : ''}</span>`;
}

export const FLAME = '<svg class="mtr-flame" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z"/></svg>';
const value = x => `${x.flame ? FLAME : ''}${x.dot ? `<i class="mtr-dot ${esc(x.dot)}" aria-hidden="true"></i>` : ''}<b>${esc(x.value)}</b>${x.since ? ` <span>${rel(x.since, 'dur')}${x.exact ? '' : '+'}</span>` : ''}`;

const meter = x => `<span class="mtr${x.tone ? ` ${x.tone}` : ''}${x.faint ? ' faint' : ''}" data-key="${esc(x.key)}" tabindex="0">`
  + `<span class="mtr-k">${esc(x.label)}</span><span class="mtr-v">${value(x)}</span>${card(x.card)}</span>`;

// names: { machine, remote } when there are two machines, each then a row that starts with its name (model/meters.js machineNames).
export function metersHtml(list, names = null) {
  if (!list.length) return '';
  const group = g => {
    const of = list.filter(x => x.group === g), name = names?.[g];
    return of.length ? `<span class="mtr-g" data-key="${g}"${name ? ` role="group" aria-label="${esc(name)}"` : ''}>${name ? `<b class="mtr-n">${esc(name)}</b>` : ''}${of.map(meter).join('')}</span>` : '';
  };
  return group('machine') + group('remote') + group('limits');
}

// The footer's figures: one icon and its number for a machine (the word is the hover), a flame and "Hot" when it runs hot; the limits keep their words.
const ICON = {
  load: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
  ram: '<path d="M6 19v-3M10 19v-3M14 19v-3M18 19v-3M8 11V9M12 11V9M16 11V9M2 15h20"/><path d="M2 7a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v1.1a2 2 0 0 0 0 3.837V17a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-5.1a2 2 0 0 0 0-3.837Z"/>',
  disk: '<path d="M22 12H2M6 16h.01M10 16h.01"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
};
const icon = k => `<svg class="fm-i" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k] ?? ''}</svg>`;
export const footMeter = x => {
  const k = String(x.key).replace(/^remote-/, '');
  const hov = x.card ? card(x.card) : '';
  return `<span class="fm${x.hot ? ' hot' : ''}${x.tone ? ` ${x.tone}` : ''}${x.faint ? ' faint' : ''}" tabindex="0" aria-label="${esc(x.label)}">${icon(k)}<b>${esc(x.value)}</b>${hov}</span>`;
};
export const footLimit = x => `<span class="fl${x.tone ? ` ${x.tone}` : ''}" tabindex="0"><span>${esc(x.label)}</span><b>${esc(x.value)}</b>${x.card ? card(x.card) : ''}</span>`;
