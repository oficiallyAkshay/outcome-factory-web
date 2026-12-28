// The Edit proof drawer, pure markup: the form on the left (goal, hold, how often, source) and the live preview on the right (the goal
// sentence and its chart, the checks, the hold, what comes next, the changes). Everything is drawn from the edit in S.pedit
// (ctl/proof.js) and the engine's rules (model/proof-preview.js); nothing here reads the page or sends a request.
import { esc } from '../ui/html.js';
import { duration } from '../model/words.js';
import { shareIcon } from '../ui/icons.js';
import { S } from '../core/store.js';
import { windowMs, preview, changesOf, meets, valueOf, SOURCES, SPANS, DAYS, EVENTS } from '../model/proof-preview.js';
import { proofFrom, sentence, rhythm, sourceLine, amount, spanWord, etAt, etDay, etTime, draftOf, FAMILY, FAMILY_WORD, CMP_WORD, CMP_ORDER,
  PRESETS, EVENT_WORD, SOURCE_WORD, FIELD_WORD, MACHINES, SOURCE_FIELDS } from '../model/proof-draft.js';

const E = () => S.pedit;
// Lucide icons (ISC licence), drawn inline.
const PATH = { x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', 'undo-2': '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/>',
  'rotate-ccw': '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>', info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>', 'trending-down': '<path d="M16 17h6v-6"/><path d="m22 17-8.5-8.5-5 5L2 7"/>',
  type: '<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" x2="15" y1="20" y2="20"/><line x1="12" x2="12" y1="4" y2="20"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>', 'chevron-right': '<path d="m9 18 6-6-6-6"/>' };
const I = (n, s = 16) => (n === 'pen' ? shareIcon('pen', s) : `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATH[n]}</svg>`);
const cap = s => String(s).replace(/^./, c => c.toUpperCase());
export const nextProof = () => proofFrom(E().draft, E().now);
export const calc = () => preview(E().stored.proof, nextProof(), E().stored.checks, E().now);
export const dirty = () => changesOf(E().stored.proof, nextProof()).length > 0;
// ---------- words ----------
const windowWord = w => (w ? `Hold ${spanWord(w)}` : 'No window');
const changeWord = (c, p) => {
  if (c.field === 'target') return c.to === 'yes' || c.from === 'yes' ? { from: wordOfTarget(c.from), to: wordOfTarget(c.to) } : { from: wordOfTarget(c.from), to: wordOfTarget(c.to) };
  if (c.field === 'window') return { from: windowWord(c.from), to: windowWord(c.to) };
  if (c.field === 'trigger') return { from: rhythm(c.from), to: rhythm(c.to) };
  if (c.field === 'source') return { from: sourceLine(c.from), to: sourceLine(c.to) };
  return { from: String(c.from ?? 'None'), to: String(c.to ?? 'None') };
};
const wordOfTarget = t => (t === 'yes' ? 'Yes' : `${CMP_WORD[t.comparison]} ${amount(t.number, t.unit)}`);
const FIELD_NAME = { target: 'Target', window: 'Window', trigger: 'How often', source: 'Source', readOn: 'Read on', measure: 'What is counted' };
const suggestTitle = p => sentence(p).replace(/\.$/, '');

// ---------- the chart: one line, one hairline, one end mark ----------
export const CH = {};
export function chartHtml(a, w) {
  const { rows, target, now } = a, H = 128, top = 10, bot = 24, W = Math.max(240, Math.floor(w));
  const bad = target !== 'yes' && !Number.isFinite(target.number);
  const yes = target === 'yes', goal = yes ? 1 : (Number.isFinite(target.number) ? target.number : 0), label = yes ? 'Yes' : `${CMP_WORD[target.comparison]} ${amount(target.number, target.unit)}`;
  if (bad) return '<span class="ep-none">Fix the amount to see the chart.</span>';
  const pts = rows.filter(r => Number.isFinite(r.value) || (yes && typeof r.value === 'boolean')).map(r => ({ ...r, y: yes ? (valueOf('yes', r.value) ? 1 : 0) : r.value })).sort((x, y) => x.made - y.made);
  if (!pts.length) return `<span class="ep-none">${rows.length ? 'No earlier check can be drawn in this unit.' : 'No check yet.'}</span>`;
  const right = Math.ceil(label.length * 6.8) + 14, x0 = Math.min(...pts.map(p => p.made)), x1 = Math.max(now, ...pts.map(p => p.made));
  const ys = [...pts.map(p => p.y), goal, ...(a.was && a.was !== 'yes' && Number.isFinite(a.was.number) && a.was.unit === target.unit ? [a.was.number] : [])], lo = yes ? 0 : Math.min(...ys), hi = yes ? 1 : Math.max(...ys), pad = (hi - lo || 1) * .15;
  const X = t => 3 + ((t - x0) / (x1 - x0 || 1)) * (W - right - 8), Y = v => top + (1 - (v - (lo - pad)) / ((hi + pad) - (lo - pad))) * (H - top - bot);
  const cnt = pts.filter(p => p.counted), gy = Y(goal);
  const wasT = a.was && a.was !== 'yes' && !yes && Number.isFinite(a.was.number) && a.was.unit === target.unit ? a.was : null;
  let g = `<line x1="0" x2="${W - right + 4}" y1="${gy}" y2="${gy}" stroke="var(--edge)" stroke-width="1" shape-rendering="crispEdges"/><text x="${W}" y="${gy + 4}" text-anchor="end" fill="var(--muted)" font-size="12">${esc(label)}</text>`;
  if (wasT) { const wy = Y(wasT.number); g += `<line x1="0" x2="${W - right + 4}" y1="${wy}" y2="${wy}" stroke="var(--faint)" stroke-width="1" shape-rendering="crispEdges"/><text x="${W}" y="${wy + 4}" text-anchor="end" fill="var(--faint)" font-size="12">Was ${esc(amount(wasT.number, wasT.unit))}</text>`; }
  for (let i = 1; i < cnt.length; i++) g += `<line x1="${X(cnt[i - 1].made)}" y1="${Y(cnt[i - 1].y)}" x2="${X(cnt[i].made)}" y2="${Y(cnt[i].y)}" stroke="${cnt[i].pass ? 'var(--dim)' : 'var(--bad)'}" stroke-width="2" stroke-linecap="round"/>`;
  for (const p of pts.filter(p => !p.counted)) g += `<circle cx="${X(p.made)}" cy="${Y(p.y)}" r="3" fill="none" stroke="var(--faint)" stroke-width="1.25"><title>${esc(`${yes ? (p.y ? 'Yes' : 'No') : p.value} \u2022 ${etAt(p.made)} \u2022 does not count`)}</title></circle>`;
  const end = cnt.at(-1);
  if (end) g += `<circle cx="${X(end.made)}" cy="${Y(end.y)}" r="4.5" fill="${end.pass ? 'var(--text)' : 'var(--bad)'}" stroke="var(--surf2)" stroke-width="2.5"><title>${esc(`${yes ? (end.y ? 'Yes' : 'No') : end.value} \u2022 ${etAt(end.made)}`)}</title></circle>`;
  const same = etDay(x0) === etDay(x1), t = v => (same ? etTime(v) : etDay(v));
  const axis = `<text x="0" y="${H - 4}" fill="var(--muted)" font-size="12">${esc(t(x0))}</text><text x="${W - right}" y="${H - 4}" text-anchor="end" fill="var(--muted)" font-size="12">Now</text>`;
  const sum = `${cnt.length} counted checks${pts.length > cnt.length ? `, ${pts.length - cnt.length} that do not count` : ''}. ${label}.`;
  return `<svg class="ep-c" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(sum)}">${g}${axis}</svg>`;
}
// ---------- the drawer ----------
const chips = (k, val, opts, label) => `<div class="ep-chips" role="radiogroup" aria-label="${esc(label)}">${opts.map(([v, w]) => `<label class="ep-chip"><input type="radio" name="${k}" value="${esc(v)}" data-k="${k}"${String(v) === String(val) ? ' checked' : ''}><span>${esc(w)}</span></label>`).join('')}</div>`;
const field = (grp, label, body, help = '') => `<div class="ep-f" data-grp="${grp}"><span class="ep-l">${esc(label)}</span>${body}${help ? `<span class="ep-help">${esc(help)}</span>` : ''}<span class="ep-fault" data-fault="${grp}" role="alert"></span></div>`;
const inp = (k, v, label, o = {}) => `<input class="ep-in${o.cls ? ` ${o.cls}` : ''}" data-k="${k}" value="${esc(v)}" aria-label="${esc(label)}" ${o.type ? `type="${o.type}"` : 'type="text"'} ${o.ph ? `placeholder="${esc(o.ph)}"` : ''} ${o.mode ? `inputmode="${o.mode}"` : ''} autocomplete="off" spellcheck="false">`;
const sel = (k, v, opts, label, cls = '') => `<select class="ep-in ep-sel${cls ? ` ${cls}` : ''}" data-k="${k}" aria-label="${esc(label)}">${opts.map(([a, b]) => `<option value="${esc(a)}"${a === v ? ' selected' : ''}>${esc(b)}</option>`).join('')}</select>`;

function goalHtml(d) {
  const yes = d.family === 'yes', units = FAMILY[d.family];
  const presets = `<div class="ep-pre">${PRESETS.map(p => `<button type="button" class="ep-pb2" data-act="pedit:preset" data-id="${p.id}">${esc(p.word)}</button>`).join('')}</div>`;
  const type = field('type', 'Type', sel('family', d.family, Object.entries(FAMILY_WORD), 'Type of goal'));
  const dir = yes ? '' : field('dir', 'Direction', sel('cmp', d.cmp, CMP_ORDER.map(c => [c, CMP_WORD[c]]), 'Direction'));
  const amt = yes ? '' : field('target', 'Amount', `<span class="ep-row">${inp('number', d.number, 'Amount', { cls: 'ep-n', mode: 'decimal' })}${units.length > 1 ? sel('unit', d.unit, units.map(u => [u, u]), 'Unit') : `<span class="ep-unit">${esc(units[0])}</span>`}</span>`);
  const meas = field('measure', yes ? 'What is true' : 'What is counted', inp('measure', d.measure, yes ? 'What is true' : 'What is counted', { ph: yes ? 'The release is public' : 'Failing files' }));
  return `<section class="ep-s" aria-labelledby="h-goal"><h3 id="h-goal">Goal</h3>${presets}<div class="ep-g3">${type}${dir}${amt}</div>${meas}</section>`;
}
function holdHtml(d) {
  const body = `<span class="ep-row">${chips('win', d.win ? 'on' : 'off', [['off', 'None'], ['on', 'Hold for']], 'Window')}`
    + (d.win ? `${inp('wcount', d.wcount, 'Window length', { cls: 'ep-n', mode: 'numeric' })}${sel('wunit', d.wunit, SPANS.map(u => [u, u]), 'Window unit')}` : '') + '</span>'
    + (d.win ? `<span class="ep-l ep-l2">Why it must hold this long</span>${inp('wreason', d.wreason, 'Why it must hold this long', { ph: 'A short dip is not a fix' })}` : '');
  return `<section class="ep-s" aria-labelledby="h-hold"><h3 id="h-hold">Hold</h3>${field('window', 'Window', body)}</section>`;
}
function rhythmHtml(d) {
  const kind = d.trig === 'event' ? 'event' : d.clock;
  let more = '';
  if (kind === 'every') more = `<span class="ep-row">${inp('every', d.every, 'Every', { cls: 'ep-n', mode: 'numeric' })}${sel('eunit', d.eunit, SPANS.map(u => [u, u]), 'Every unit')}</span>`;
  else if (kind === 'daily' || kind === 'weekly') more = `<span class="ep-row">${kind === 'weekly' ? sel('day', d.day, DAYS.map(x => [x, x]), 'Day') : ''}${inp('at', d.at, 'Time, Eastern', { type: 'time', cls: 'ep-t' })}<span class="ep-unit">Eastern</span></span>`;
  else more = sel('event', d.event, EVENTS.map(e => [e, EVENT_WORD[e]]), 'Event', 'ep-grow') + (d.event === 'proof-met' ? (E().others?.length ? sel('line', d.line, [['', 'Pick a step'], ...E().others.map(o => [o.key, o.text])], 'The step it waits for', 'ep-grow') : inp('line', d.line, 'The step it waits for', { ph: 'Step key' })) : '');
  const help = '';
  return `<section class="ep-s" aria-labelledby="h-r"><h3 id="h-r">How often</h3>${field('trigger', 'Checked', chips('rk', kind, [['every', 'Every'], ['daily', 'Daily'], ['weekly', 'Weekly'], ['event', 'When something happens']], 'How often') + more, help)}</section>`;
}
function sourceHtml(d) {
  const s0 = E().stored.proof.source, s = d.source, fields = SOURCE_FIELDS(s.type).filter(k => k !== 'select');
  const ro = line => `<span class="ep-sr"><span class="ep-l">${esc(line[0])}</span><span class="ep-ro">${esc(line[1])}</span></span>`;
  const sum = `<div class="ep-srcsum">${ro(['Source', sourceLine(s0)])}${ro(['Read on', E().stored.proof.readOn])}${s0.type === 'judged-text' ? ro(['Question', s0.question]) : ''}</div>`;
  const form = `<div class="ep-srcform">${field('source', 'Type of source', sel('stype', s.type, Object.keys(SOURCES).map(t => [t, SOURCE_WORD[t]]), 'Type of source'))}`
    + fields.map(k => `<div class="ep-f"><span class="ep-l">${esc(FIELD_WORD[k] ?? cap(k))}</span>${inp(`s.${k}`, s[k] ?? '', FIELD_WORD[k] ?? k, { cls: ['url', 'read', 'path', 'command', 'query'].includes(k) ? 'mono' : '' })}</div>`).join('')
    + (SOURCES[s.type].select ? `<div class="ep-f"><span class="ep-l">Read rule</span>${inp('s.select', s.select ?? '', 'Read rule', { cls: 'mono', ph: 'number, field:path, count:path or match:regex' })}</div>` : '')
    + (s.type === 'judged-text' ? `<div class="ep-f"><span class="ep-l">Evidence</span><span class="ep-ro">${(s.evidence ?? []).length} typed source${(s.evidence ?? []).length === 1 ? '' : 's'}, kept as they are</span></div>` : '')
    + field('readOn', 'Read on', sel('readOn', d.readOn, [['anywhere', 'Anywhere'], ...MACHINES.map(m => [m, cap(m)])], 'Read on'))
    + `<p class="ep-warn" data-srcwarn hidden>${I('history', 14)}<span>Earlier checks stop counting. The count starts again.</span></p></div>`;
  return `<section class="ep-s" aria-labelledby="h-src"><h3 id="h-src">Source</h3>${E().srcOpen ? form : sum}<div class="ep-srcact"><button type="button" class="ep-tb" data-act="pedit:src">${E().srcOpen ? 'Hide source' : 'Change source'}</button></div></section>`;
}
function previewShell() { return `<aside class="ep-pv" aria-label="Live preview"><div data-pv></div></aside>`; }
export const shellHtml = () => `<div class="ep-scrim" data-act="pedit:close"></div><aside class="ep-drawer on" role="dialog" aria-modal="true" aria-labelledby="dlg-t">${drawerHtml()}</aside><span class="sr" id="pe-live" aria-live="polite"></span>`;
export function drawerHtml() {
  const d = E().draft;
  return `<div class="ep-dh"><div class="ep-dt"><h2 id="dlg-t" tabindex="-1">Edit proof</h2></div>
    <span class="ep-dbtn"><button type="button" class="ep-icb" data-act="pedit:reset" aria-label="Undo all changes" title="Undo all changes">${I('undo-2', 16)}</button><button type="button" class="ep-icb" data-act="pedit:close" aria-label="Close" title="Close">${I('x', 16)}</button></span></div>
    <div class="ep-two"><div class="ep-sc">${goalHtml(d)}${holdHtml(d)}${rhythmHtml(d)}${sourceHtml(d)}</div>${previewShell()}</div>
    <div class="ep-foot" data-foot></div>`;
}

// ---------- the live parts ----------
export function pvHtml(P) {
  const p = nextProof(), any = P.changes.length > 0, st = P.state;
  const cnt = P.rows.filter(r => r.counted);
  const pass = cnt.filter(r => r.pass).length;
  const why = [...new Set(P.rows.filter(r => !r.counted && !r.manual).map(r => r.why))];
  const counts = `${cnt.length} of ${P.rows.length} count${cnt.length ? `, ${pass} pass` : ''}`;
  const csub = P.lost ? `${P.lost} stay as history: ${why.join(', ')}` : cnt.length ? `${cnt.length - pass} miss${cnt.length - pass === 1 ? '' : 'es'}` : '';
  const notes = [];
  if (any && p.measure && !P.faults.length && (P.changes.some(c => c.field === 'measure') || E().draft.family !== draftOf(E().stored.proof, E().now).family)) notes.push(['title', `Title may not fit. Suggested: \u201C${suggestTitle(p)}\u201D.`, suggestTitle(p)]);
  const faults = P.faults.length ? `<ul class="ep-fl">${P.faults.map(f => `<li>${esc(faultList(f))}</li>`).join('')}</ul>` : '';
  const wasP = E().stored.proof, wasCk = E().stored.checks.filter(c => c.counts !== false && !c.manual);
  const wasPass = wasCk.filter(c => meets(wasP.target, valueOf(wasP.target, c.value))).length;
  const miss = cnt.length - pass, hist = P.rows.length - cnt.length;
  const { window: held } = p, span = windowMs(held), runMs = st.run && st.at ? E().now - st.at : 0;
  const sec = (h, body) => `<section class="ep-ps"><h4>${h}</h4>${body}</section>`;
  const kv = (l, v, sb) => `<div class="ep-cell"><span class="ep-l">${esc(l)}</span><b>${esc(v)}</b>${sb ? `<span class="ep-sub">${esc(sb)}</span>` : ''}</div>`;
  let next, nsub = '';
  if (P.next.why === 'invalid') next = '\u2014';
  else if (P.next.at == null) { next = 'On the event'; }
  else if (P.trigEdited && any) { next = 'On save'; nsub = rhythm(p.trigger); }
  else if (P.next.at - E().now < 30000) next = 'Due now';
  else { next = `In ${duration(P.next.at - E().now, 'short')}`; nsub = etAt(P.next.at); }
  const early = st.state === 'met' ? 'On save' : P.earliestWhy === 'event' ? (P.span ? `Not before ${etAt(P.need)}` : 'First passing event') : P.earliestWhy === 'invalid' ? '\u2014' : etAt(P.earliest);
  const cmpHead = any ? `${wasPass} \u2192 ${pass}` : `${pass}`;
  const marks = P.rows.slice().sort((a, b) => a.made - b.made).map(r => `<i class="ep-mk ${!r.counted ? 'h' : r.pass ? 'p' : 'm'}" title="${esc(`${etAt(r.made)}${r.counted ? (r.pass ? ' \u2022 passes' : ' \u2022 misses') : ` \u2022 ${r.why ?? 'does not count'}`}`)}"></i>`).join('');
  const checks = sec('Checks', `<div class="ep-kvs">${kv('Pass', cmpHead, any ? 'Before \u2192 after this edit' : `of ${cnt.length} counted`)}${kv('Miss', String(miss))}${kv('History', String(hist), hist ? [...new Set(P.rows.filter(r => !r.counted && !r.manual).map(r => r.why))].join(', ') : 'Count as before')}</div><div class="ep-marks" role="img" aria-label="${pass} pass, ${miss} miss, ${hist} history">${marks}</div><div class="ep-key"><span><i class="ep-mk p"></i>Pass</span><span><i class="ep-mk m"></i>Miss</span><span><i class="ep-mk h"></i>History</span></div>`);
  const hold = sec('Hold', span ? `<div class="ep-kvs">${kv('Needs', duration(span, 'short'), held?.reason || '')}${kv('Run so far', st.state === 'met' ? duration(span, 'short') : duration(runMs, 'short'), st.state === 'met' ? 'Met' : st.run ? `Since ${etAt(st.at)}` : 'Not running')}</div><div class="ep-bar"><i style="width:${Math.min(100, Math.round(((st.state === 'met' ? span : runMs) / span) * 100))}%"></i></div>` : `<div class="ep-kvs">${kv('Needs', 'One passing check')}</div>`);
  const when = sec('Next', `<div class="ep-kvs">${kv('Next check', next, nsub)}${kv('Earliest met', early, P.earliestWhy === 'event' ? '' : st.state === 'met' ? '' : 'If every check passes')}</div>`);
  const tn = notes.filter(n => n[0] === 'title');
  const goalBlock = `<section class="ep-ps"><h4>Goal</h4><p class="ep-goal2">${esc(sentence(p))}</p><div class="ep-viz" data-chart="pv"></div>${faults}${tn.map(([k, t, copy]) => `<p class="ep-note ${k}"><span>${esc(t)}</span><button type="button" class="ep-icb sm" data-act="pedit:copy" data-t="${esc(copy)}" aria-label="Copy the suggested title" title="Copy the suggested title">${I('copy', 14)}</button></p>`).join('')}</section>`;
  CH.pv = { rows: P.rows, target: p.target, now: E().now, was: any && changesOf(E().stored.proof, p).some(c => c.field === 'target') ? E().stored.proof.target : null };
  const chg2 = P.changes.length ? sec('Changes', `<div class="ep-chg">${P.changes.map(c => { const w = changeWord(c); return `<div class="ep-cg"><b>${FIELD_NAME[c.field]}</b><span class="ep-was">${esc(w.from)}</span><span class="ep-now">${esc(w.to)}</span></div>`; }).join('')}</div>`) : '';
  return goalBlock + checks + hold + when + chg2;
}

// A fault beside its field: the sub-field and the engine's reason. In the preview list: led by the field name.
const sub = f => { const b = f.field.split('.')[1]; return b ? `${FIELD_WORD[b] ?? cap(b)}: ` : ''; };
export const faultLine = f => `${sub(f)}${cap(f.reason)}`;
const faultList = f => `${FIELD_NAME[f.field.split('.')[0]] ?? cap(f.field)}. ${sub(f)}${cap(f.reason)}`;
export const GRP = f => { const a = f.split('.')[0]; return a === 'target' ? 'target' : a === 'window' ? 'window' : a === 'trigger' ? 'trigger' : a === 'source' ? 'source' : a === 'readOn' ? 'readOn' : a === 'measure' ? 'measure' : 'save'; };
export function shownFaults(P) { return E().attempted ? P.faults : P.faults.filter(f => E().touched.has(GRP(f.field))); }

export function footHtml(P) {
  if (E().confirm) return `<span class="ep-fm" role="alert"><b>Throw away your changes?</b> <span>${P.changes.length} change${P.changes.length === 1 ? '' : 's'} will be lost.</span></span><span class="ep-fb"><button type="button" class="ep-btn" data-act="pedit:keep">Keep editing</button><button type="button" class="ep-btn bad" data-act="pedit:discard">Discard</button></span>`;
  const n = P.changes.length, msg = E().msg || (n ? 'Unsaved changes' : 'No changes');
  return `<span class="ep-fm${E().msg ? ' err' : ''}" ${E().msg ? 'role="alert"' : ''}>${esc(msg)}</span><span class="ep-fb"><button type="button" class="ep-btn" data-act="pedit:close">Cancel</button><button type="button" class="ep-btn acc" data-act="pedit:save"${n && !E().sending ? '' : ' disabled'}>${E().sending ? 'Saving\u2026' : P.loose.length && !P.faults.length ? 'Save easier goal' : 'Save'}</button></span>`;
}
