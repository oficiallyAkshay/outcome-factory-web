// The proof editor in the step panel, pure:
// the head, the tabs with Proof "Editing", then one field a part of the proof, each picked from the engine's fixed list:
// Target (Yes, or a comparison, a number and a unit), Time window (none, or a count, a unit and its reason), Trigger (a clock, daily,
// weekly or every so often, or one of the engine's events): how often the proof is checked. The source and question the planner wrote,
// and where it is read, stay read only behind a fold: nobody edits them. The engine's named fault shows under the field it names. A target or window that the draft makes looser says it is the owner's own edit.
// proofFormHtml(l, ed, now): l is the line of the card model, ed the edit (ctl/proof.js: { draft, was, faults, msg, sending, others }).
import { esc } from '../ui/html.js';
import { COMPARISONS, UNITS, SPANS, DAYS, EVENTS, SOURCES, proofFrom, loosens } from '../model/proof-edit.js';
import { panelModel } from '../model/step-panel.js';
import { headHtml, tabsHtml } from './step-head.js';

const CMP = { '=': '=', '!=': '≠', '<': '<', '<=': '≤', '>': '>', '>=': '≥' };
const inUnit = (n, u) => (u === 'percent' ? `${n}%` : u === 'dollars' ? `$${n}` : u === 'count' || !u ? `${n}` : `${n} ${n === 1 ? u.replace(/s$/, '') : u}`);
const targetOf = t => (t === 'yes' ? 'Yes' : `${CMP[t.comparison] ?? t.comparison} ${inUnit(t.number, t.unit)}`);
const spanOf = w => inUnit(w.count, w.unit);
const UNIT = { count: 'count', percent: 'percent', seconds: 'seconds', minutes: 'minutes', hours: 'hours', days: 'days', bytes: 'bytes', dollars: 'dollars' };
export const EVENT_WORD = { 'ticket-done': 'A ticket is done', 'pr-merged': 'A pull request merges', 'ci-finished': 'CI finishes', 'release-published': 'A release is published',
  'run-ended': 'A run ends', 'report-landed': 'A report lands', 'proof-met': 'Another step\'s proof is met' };
export const SOURCE_WORD = { 'pull-request': 'Pull request', 'ci-check': 'CI check', 'github-query': 'GitHub search', 'web-page': 'Web page', file: 'File', command: 'Command',
  'board-query': 'Board query', metric: 'Metric', 'judged-text': 'Judged text' };
const SUB_WORD = { repo: 'Repository', owner: 'Owner', number: 'Number', workflow: 'Workflow', branch: 'Branch', query: 'Query', url: 'Address', read: 'Value at',
  path: 'Path', command: 'Command', provider: 'Provider', name: 'Name', text: 'Text', question: 'Question' };
const MONO = new Set(['url', 'read', 'path', 'command', 'query']);

// A control of the draft: data-pe names the draft key it sets; data-sub the engine's field it maps to.
const bad = (ed, f, sub) => !!ed.faults?.[f]?.some(x => x.sub === sub || (sub == null && x.sub == null));
const inv = (ed, f, sub) => (bad(ed, f, sub) ? ' aria-invalid="true"' : '');
const sel = (ed, f, sub, key, value, opts, label, cls = '') => `<select class="inp pe-sel${cls}" data-pe="${key}" aria-label="${esc(label)}"${inv(ed, f, sub)}>${opts.map(([v, w]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(w)}</option>`).join('')}</select>`;
const inp = (ed, f, sub, key, value, label, cls = '', type = 'text') => `<input class="inp pe-in${cls}" type="${type}" data-pe="${key}" value="${esc(value)}" aria-label="${esc(label)}"${inv(ed, f, sub)}>`;
// A switch of 2 or 3 words that sets one value (a tab switcher, never a drop-down).
const seg = (key, value, opts, label) => `<span class="pe-seg" role="radiogroup" aria-label="${esc(label)}">${opts.map(([v, w]) => `<button type="button" role="radio" aria-checked="${v === value}" class="${v === value ? 'on' : ''}" data-act="pedit:set" data-k="${key}" data-v="${esc(v)}">${esc(w)}</button>`).join('')}</span>`;
const faultHtml = (ed, f) => (ed.faults?.[f]?.length ? ed.faults[f].map(x => `<span class="pe-fault" role="alert">${esc(x.sub ? `${SUB_WORD[x.sub] ?? cap(x.sub)}: ${x.reason}` : cap(x.reason))}</span>`).join('') : '');
const cap = s => String(s).replace(/^./, c => c.toUpperCase());
const fld = (ed, f, label, body, extra = '') => `<span class="pe-fld${ed.faults?.[f]?.length ? ' bad' : ''}" data-fld="${f}"><span class="pe-l">${label}${extra}</span>${body}${faultHtml(ed, f)}</span>`;
const row = (...xs) => `<span class="pe-row">${xs.join('')}</span>`;
// What the draft loosens, in words, beside the Target and Time window labels: { target, window }, null for one it does not loosen.
// The controller sets these again as the owner types (data-own).
export function ownWords(ed, now) {
  const d = ed.draft, l = loosens(ed.was, proofFrom(d, now)), w = ed.was;
  return { target: l.target && w?.target ? `Looser than ${targetOf(w.target)} · your own edit` : null,
    window: l.window && w?.window ? `${d.win ? `Shorter than ${spanOf(w.window)}` : `No window, was ${spanOf(w.window)}`} · your own edit` : null };
}
const ownHtml = (k, text) => `<span class="pe-own" data-own="${k}"${text ? '' : ' hidden'}>${esc(text ?? '')}</span>`;

function target(ed, d, own) {
  const hint = ownHtml('target', own);
  const cmp = d.kind === 'yes' ? '' : sel(ed, 'target', 'comparison', 'comparison', d.comparison, COMPARISONS.map(c => [c, CMP[c]]), 'Comparison', ' pe-cmp')
    + inp(ed, 'target', 'number', 'number', d.number, 'Target number', ' pe-n') + sel(ed, 'target', 'unit', 'unit', d.unit, UNITS.map(u => [u, UNIT[u]]), 'Unit');
  return fld(ed, 'target', 'Target', row(seg('kind', d.kind, [['yes', 'Yes'], ['compare', 'Compare']], 'Target kind'), cmp), hint);
}
function windowFld(ed, d, own) {
  const hint = ownHtml('window', own);
  const body = d.win ? row(seg('win', 'on', [['off', 'None'], ['on', 'Hold for']], 'Time window'), inp(ed, 'window', 'count', 'count', d.count, 'Window count', ' pe-n'), sel(ed, 'window', 'unit', 'wunit', d.wunit, SPANS.map(u => [u, u]), 'Window unit'))
    + inp(ed, 'window', 'reason', 'reason', d.reason, 'Why this window', ' pe-why').replace('<input ', '<input placeholder="Why it must hold this long" ')
    : row(seg('win', 'off', [['off', 'None'], ['on', 'Hold for']], 'Time window'), '<span class="pe-hint">One check-in meets it</span>');
  return fld(ed, 'window', 'Time window', body, hint);
}
function trigger(ed, d) {
  let rest;
  if (d.trig === 'event') {
    rest = row(sel(ed, 'trigger', 'event', 'event', d.event, EVENTS.map(e => [e, EVENT_WORD[e]]), 'Event', ' pe-grow'));
    if (d.event === 'proof-met') rest += row(sel(ed, 'trigger', 'line', 'line', d.line, [['', 'Pick a step'], ...(ed.others ?? []).map(o => [o.key, o.text])], 'The step it waits for', ' pe-grow'));
  } else {
    const kind = seg('clock', d.clock, [['daily', 'Daily'], ['weekly', 'Weekly'], ['every', 'Every']], 'Clock');
    const time = inp(ed, 'trigger', 'at', 'at', d.at, 'Time, Eastern', ' pe-t', 'time');
    rest = row(kind, d.clock === 'every' ? `${inp(ed, 'trigger', 'every', 'every', d.every, 'Every', ' pe-n')}${sel(ed, 'trigger', 'unit', 'eunit', d.eunit, SPANS.map(u => [u, u]), 'Every unit')}`
      : `${d.clock === 'weekly' ? sel(ed, 'trigger', 'day', 'day', d.day, DAYS.map(x => [x, x]), 'Day') : ''}<span class="pe-hint">at</span>${time}<span class="pe-hint">Eastern</span>`);
  }
  return fld(ed, 'trigger', 'Trigger', row(seg('trig', d.trig, [['clock', 'Clock'], ['event', 'Event']], 'Trigger')) + rest);
}
// The source and question the planner wrote, and where it is read: read only, folded under the fields the owner edits. The engine
// still names a fault of either, so it shows under the fold.
export function sourceFoldHtml(ed) {
  const s = ed.was?.source ?? {}, spec = SOURCES[s.type], keys = spec ? [...(spec.scope ?? []).filter(k => k in s), ...spec.fields] : Object.keys(s).filter(k => k !== 'type');
  const ro = (label, v, mono) => `<span class="pe-sr"><span class="pe-sl">${esc(label)}</span><span class="pe-ro${mono ? ' mono' : ''}">${esc(v == null || v === '' ? '—' : String(v))}</span></span>`;
  const rows = [ro('Type', SOURCE_WORD[s.type] ?? s.type), ...keys.map(k => ro(SUB_WORD[k] ?? cap(k), s[k], MONO.has(k))), ro('Read on', ed.was?.readOn === 'anywhere' || ed.was?.readOn == null ? 'Anywhere' : ed.was.readOn, false)];
  return `<span class="pe-fld${ed.faults?.source?.length || ed.faults?.readOn?.length ? ' bad' : ''}" data-fld="source"><details class="lc-more pe-src fold" data-k="pe-src" data-keep-open><summary>Source and question</summary><span class="pe-sub">${rows.join('')}</span></details>${faultHtml(ed, 'source')}${faultHtml(ed, 'readOn')}</span>`;
}
export function proofFormHtml(l, ed, now) {
  const d = ed.draft, own = ownWords(ed, now);
  const p = panelModel({ ...l, card: { ...l.card, spec: ed.was } });
  const head = headHtml(p) + tabsHtml({ tabs: p.tabs.map(t => (t.id === 'proof' ? { ...t, sub: 'Editing' } : t)), selected: 'proof', disabled: true });
  const msg = ed.faults?.save?.length || ed.msg ? `<span class="pe-fault" role="alert">${esc(ed.msg ?? cap(ed.faults.save.map(x => x.reason).join('; ')))}</span>` : '';
  return `${head}<span class="lc-sec"><span class="pe-form">${target(ed, d, own.target)}${windowFld(ed, d, own.window)}${trigger(ed, d)}${sourceFoldHtml(ed)}</span></span>`
    + `<span class="pe-foot">${msg}<button type="button" class="btn sm ghost" data-act="pedit:cancel">Cancel</button><button type="button" class="btn sm acc" data-act="pedit:save"${ed.sending ? ' disabled' : ''}>${ed.sending ? 'Saving…' : 'Save'}</button></span>`;
}
