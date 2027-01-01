// The Timeline tab of the step panel, newest first, one unbroken line: now, the fixes, the first check, the work before it.
// Pure markup from panelModel(...).timeline. A date is the reader's own day and clock time; an age is a rel() span.
import { esc } from '../ui/html.js';
import { cellHtml } from '../ui/cells.js';
import { rel } from '../ui/time.js';
import { makeHash } from '../model/route.js';

const etAt = t => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export const ticketRow = l => `<a class="lc-tk" href="${makeHash({ view: 'ticket', ticket: l.id })}" data-oc-go data-tk-link="${esc(l.id)}">${cellHtml(l.state, { cls: 'lc-sq', holder: l.holder })}<span class="lc-id">${esc(l.id)}</span><span>${esc(l.title)}</span></a>`;
const list = ls => (ls.length ? `<span class="lc-tks">${ls.map(ticketRow).join('')}</span>` : '');
// Open fixes stand in the open; the done ones fold. data-k keeps the fold open through a draw (card/hover.js).
function fixes(ls) {
  const open = ls.filter(l => l.state !== 'd'), done = ls.filter(l => l.state === 'd');
  return `${list(open)}${done.length ? `<details data-k="tl-done" data-keep-open><summary>${done.length} done</summary>${list(done)}</details>` : ''}`;
}
const dot = k => `<i class="lx-dot${k ? ` ${k}` : ''}"></i>`;
// A group of tickets wears the cell of its most active one.
const stateOf = ls => { const l = ls.find(x => x.state === 'r') ?? ls.find(x => x.state !== 'd'); return ls.length ? cellHtml(l?.state ?? 'd', { cls: 'lc-sq', holder: l?.holder }) : dot('none'); };
const NODE = { now: () => dot('wait'), first: () => dot(''), fix: e => stateOf(e.links), work: e => stateOf(e.links) };

// node: the mark of the newest row (the fingerprint); side: what stands at the end of its title (Check now); meta: its dot line, the
// Proof tab's own (when it was checked, how often, what the check does now).
export function timelineHtml(timeline, { node = '', side = '', meta = '' } = {}) {
  const step = e => {
    const now = e.type === 'now';
    const title = now && side ? `<span class="lx-hero"><b>${esc(e.title)}</b>${side}</span>` : `<b>${esc(e.title)}</b>`;
    const sub = now && meta && !e.pick ? '' : now ? (e.at == null ? '' : `${e.pick ? '' : 'Checked '}${rel(e.at, 'sago')}`) : [e.sub && esc(e.sub), e.type === 'first' && e.at != null && esc(etAt(e.at))].filter(Boolean).join(' • ');
    const body = e.type === 'fix' ? fixes(e.links) : list(e.links);
    return `<span class="lx-step"><span class="lx-node">${(now && node) || NODE[e.type](e)}</span><span class="lx-body">${title}${now && !e.pick ? meta : ''}${sub ? `<span class="lx-sub">${sub}</span>` : ''}${body}</span></span>`;
  };
  return `<span class="lc-sec lx-tl">${timeline.map(step).join('')}</span>`;
}
