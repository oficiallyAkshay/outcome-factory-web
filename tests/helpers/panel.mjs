// Reading the step panel's markup (web/card/step-panel.js) in a test: its tabs, answer, dot line, notes and chart data.
export const text = h => h.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
const unesc = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
// [id, selected, words under the name] for each tab; a day or a span reads as its words.
export const tabs = h => [...h.matchAll(/<button type="button" role="tab" class="lc-sg[^"]*" id="lc-tab-[a-z]+" data-tab="([a-z]+)" aria-selected="(true|false)"[^>]*><b>[^<]+<\/b>([^<]*(?:<span[^>]*><\/span>)?)<\/button>/g)].map(x => [x[1], x[2] === 'true', text(x[3])]);
export const selected = h => tabs(h).find(t => t[1])?.[0];
export const answer = h => text(h.match(/<span class="lx-big[^"]*">(.*?)<\/span>/)?.[1] ?? '');
export const chart = h => { const m = h.match(/data-pc="([^"]*)"/); return m && JSON.parse(unesc(m[1])); };
export const values = h => (chart(h)?.points ?? []).filter(p => p.v != null).map(p => p.v);
// The quiet lines under the words, each with its date.
export const notes = h => { const m = h.match(/<span class="lx-notes" data-key="notes">((?:<span>[^<]*<\/span>)*)<\/span>/); return m ? [...m[1].matchAll(/<span>([^<]*)<\/span>/g)].map(x => unesc(x[1])) : []; };
export const count = (h, re) => (h.match(new RegExp(re.source ?? re, 'g')) ?? []).length;
export const mark = h => h.match(/^<span class="lc-h"><span class="oc-fp ([a-z -]+)" role="img" aria-label="([^"]+)">/)?.slice(1);
