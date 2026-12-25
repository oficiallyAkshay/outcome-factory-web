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

function card(c) {
  return `<span class="mc" role="tooltip"><span class="mc-h"><b>${esc(c.head)}</b>${c.sub ? `<span>${esc(c.sub)}</span>` : ''}</span>`
    + `${c.bar ? bar(c.bar) : ''}${c.chart ? chart(c.chart) : ''}${(c.tables ?? []).map(table).join('')}`
    + `${c.asOf ? `<span class="mc-note">Read ${rel(c.asOf, 'ago')}</span>` : ''}${c.note ? `<span class="mc-note">${esc(c.note)}</span>` : ''}</span>`;
}

const value = x => `${x.dot ? `<i class="mtr-dot ${esc(x.dot)}" aria-hidden="true"></i>` : ''}<b>${esc(x.value)}</b>${x.since ? ` <span>${rel(x.since, 'dur')}${x.exact ? '' : '+'}</span>` : ''}`;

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
