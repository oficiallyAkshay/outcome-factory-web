// The step panel's data: panelModel(line, { check }) -> one object every view reads. `line` is a row of cardModel (model/card.js:
// { text, met, ok, proof, cells, card }), `check` its Check now ask (S.pcheck: { busy, msg, since? }). Pure: no DOM, no clock, so a
// time is a number (ms) the view words. Every fact is the engine's; only words are made here. An engine that sends none of the new
// fields (waitsOn, baseline, stalled, goalDate, kind, items, phase, pick) gives the same panel from what it does send.
import { plural, cap, duration } from './words.js';
import { toLocal } from './proof-edit.js';
import { engineTime } from './local-time.js';

const MS = { minutes: 6e4, hours: 36e5, days: 864e5 };
const PASS = { '=': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b };
const meets = (t, v) => (t === 'yes' ? v === true || v === 1 : typeof v === 'number' && !!PASS[t.comparison]?.(v, t.number));
const EVENT = { 'ticket-done': 'a ticket is done', 'pr-merged': 'a pull request merges', 'ci-finished': 'CI finishes', 'release-published': 'a release is published',
  'run-ended': 'a run ends', 'report-landed': 'a report lands', 'proof-met': 'the proof it waits for is met' };

// ---- words for numbers and lengths of time ----
const SHORT = { seconds: 's', minutes: 'min', hours: 'h', days: 'd' };
const three = n => Number(n.toPrecision(3));
function inUnit(n, u) {
  if (u === 'bytes') { const [d, w] = [[1024 ** 3, 'GB'], [1024 ** 2, 'MB'], [1024, 'KB']].find(([d]) => Math.abs(n) >= d) ?? [1, 'B']; return `${three(n / d)} ${w}`; }
  return u === 'percent' ? `${three(n)}%` : u === 'dollars' ? `$${n}` : SHORT[u] ? `${three(n)} ${SHORT[u]}` : `${n}`;
}
const spanWords = w => plural(w.count, w.unit.replace(/s$/, ''));
// The measure's words after the number; a unit it repeats ("5 minutes minutes for…") is left out.
const measureWords = (sp, comma) => {
  const t = sp.target, m = sp.measure ?? '';
  if (t === 'yes' || !t.unit || t.unit === 'count') return comma ? null : m;
  const open = t.unit === 'percent' ? '(?:%|percent)' : t.unit === 'dollars' ? '(?:\\$|dollars?)' : `${t.unit.replace(/s$/, '')}s?`;
  // With `comma`: the words after a unit and a comma that open the measure ("minutes, the slowest of…"), else null.
  if (comma) return m.match(new RegExp(`^${open},\\s*(\\S.*)$`, 'is'))?.[1] ?? null;
  return m.replace(new RegExp(`^${open}\\s+`, 'i'), '');
};
// A daily or weekly time is the engine's UTC HH:MM, said in the reader's own time zone. `ref` (a time the engine sent) picks summer or winter time.
function clockWords(trigger, ref) {
  const { at, day } = toLocal(trigger.at, trigger.day ? cap(trigger.day.toLowerCase()) : null, ref), [h, m] = at.split(':').map(Number);
  return `${day ? `Every ${day}` : 'Daily'} at ${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

// ---- the form of the chart, from the proof's kind, else from its target ----
function targetForm(t) {
  // One of one is a yes or no: a cell a reading, not a line from 0 to 1.
  if (t === 'yes' || (t.number === 1 && (t.unit ?? 'count') === 'count' && /^(>=|=)$/.test(t.comparison))) return 'yesno';
  const down = t.comparison === '<' || t.comparison === '<=';
  if (t.number === 0 && (down || t.comparison === '=')) return 'fall';
  // A share under a ceiling stays a limit: its bar would read as a share still to reach.
  if (down || t.comparison === '!=') return 'limit';
  return t.unit === 'percent' ? 'share' : 'climb';
}
// streak and list draw named items, so with none they fall back to the target's form; before-after needs the value it started from.
// The engine keeps the first items of a long list, so a cut one does not hold the newest cases: no streak is drawn from it.
function formOf(sp, items, itemsCut, baseline) {
  if (items.length && (sp.kind === 'list' || (sp.kind === 'streak' && !itemsCut))) return sp.kind;
  if (sp.kind === 'before-after' && baseline && sp.target !== 'yes') return 'change';
  return targetForm(sp.target);
}

// One of them: "files left" is "file left", "crashes in the log" is "crash in the log".
// A longer measure is a clause with a verb of its own ("files outside the docs still use the old name"): one of those is "left".
const one = words => (words.split(' ').length > 4 ? 'left' : words).replace(/^([a-z]+(?:sh|ch|ss|x))es\b/i, '$1').replace(/^([a-z]+[^s])s\b/i, '$1');

// The check-ins of the present source: a change of source keeps the earlier ones as history, which read another thing.
function presentChecks(card) {
  const cut = (card.edits ?? []).filter(e => (e.changes ?? []).some(x => x.field === 'source' || x.field === 'readOn')).at(-1)?.at;
  const all = card.checkIns ?? [];
  return cut == null ? all : all.filter(x => x.made > cut);
}

// ---- what the check does now ----
// The engine's phase of a check that is on: running, queued or held. An older engine sends none and calls every due check running,
// also while it waits minutes for a turn: held when it says what holds it, else queued, so a light turns only when a read is known.
export const phaseOf = next => (next?.kind === 'running' ? next.phase ?? (next.holds ? 'held' : 'queued') : null);
// asked: your Check now. running, queued, held: the engine's phase (phaseOf).
function actOf(mark, next, check) {
  const act = (mode, more = {}) => ({ mode, at: null, since: null, why: null, ...more });
  if (check?.busy) return act('asked', { since: check.since ?? null });
  if (mark !== 'waiting' || !next) return act('none');
  if (next.kind === 'running') {
    const phase = phaseOf(next);
    if (phase === 'running') return act(next.manual ? 'asked' : 'running', { since: next.started ?? next.at ?? null });
    // A check you asked for that has not left the line yet carries the time of the read, not of the ask: no wait is shown for it.
    return act(phase, { since: phase === 'queued' && next.manual ? null : next.at ?? null, why: phase === 'held' && next.holds ? cap(next.holds) : null });
  }
  return act('wait', { at: next.kind === 'event' ? null : next.at ?? null });
}
export const RING = { running: 'run', asked: 'run', queued: 'queue', held: 'queue' };

function metaOf(sp, card, checkedAt) {
  const t = sp?.trigger, out = { checkedAt, every: null, event: null };
  if (t?.type === 'event') out.event = `When ${t.event === 'proof-met' && card.next?.lineText ? `${card.next.lineText} is met` : EVENT[t.event] ?? `${t.event} comes`}`;
  else if (t?.every) out.every = `Every ${duration(t.every * (MS[t.unit] ?? 0), 'short')}`;
  else if (t?.at) out.every = clockWords(t, card.next?.at ?? checkedAt ?? 0);
  return out;
}

// ---- the answer: the big value and the words after it ----
function answerOf({ mark, sp, card, last, soFar = null, baseline, items, itemsCut, form, waitsFor, open }) {
  const say = (num, unit, tone) => ({ num, unit, tone });
  // No reading yet: the same headline as a read proof, with a dash where the number will be.
  if (!last && mark !== 'met' && sp && card.checkIns !== null) {
    if (soFar) return say(soFar.num, soFar.unit, 'wait');
    const t = sp.target, words = measureWords(sp);
    if (t === 'yes') return say('–', sp.measure ?? '', 'wait');
    const n = inUnit(t.number, t.unit), of = words ? `${n} ${words}` : n;
    if (form === 'limit') return say('–', `• ${t.comparison === '!=' ? 'Not' : 'Limit'} ${n}`, 'wait');
    if (form === 'share') return say('–', `• Needs ${n}`, 'wait');
    return say('–', form === 'fall' ? `goal ${of}` : `of ${of}`, 'wait');
  }
  if (!last) {
    if (mark === 'met') return say('Met', card.checkIns ? 'by a review' : '', 'ok');
    // An older engine sends no check-ins at all: that there are none is not claimed.
    return say(card.checkIns === null ? 'Waiting' : 'Not checked yet', '', 'wait');
  }
  const t = sp.target, ok = meets(t, last.value);
  // A miss is red only while no build ticket is open to fix it.
  const tone = mark === 'met' || ok ? 'ok' : open ? 'wait' : 'miss';
  if (form === 'list' && !itemsCut) return say(String(items.filter(i => i.ok).length), `of ${items.length} pass`, tone);
  if (t === 'yes') {
    if (form === 'streak') { const miss = items.map(i => !!i.ok).lastIndexOf(false); return say(String(items.length - 1 - miss), 'in a row', tone); }
    return say(meets(t, last.value) ? 'Yes' : 'No', '', tone);
  }
  const num = typeof last.value === 'number' ? inUnit(last.value, t.unit) : last.value ? 'Yes' : 'No', words = measureWords(sp);
  if (form === 'change') return say(num, `was ${inUnit(baseline.value, t.unit)}`, tone);
  if (form === 'streak') return say(num, `of ${t.number} in a row`, tone);
  if (form === 'fall') {
    // "of …" measures say what survives: none wrong reads as 100%.
    if (/^of /i.test(words)) return last.value === 0 ? say('100%', words, tone) : say(num, 'bad', tone);
    return say(num, (last.value === 1 ? one(words) : words) || 'left', tone); // 1 file, 2 files
  }
  if (form === 'limit') return say(num, `• ${t.comparison === '!=' ? 'Not' : 'Limit'} ${inUnit(t.number, t.unit)}`, tone);
  if (form === 'share') return say(num, `• Needs ${inUnit(t.number, t.unit)}`, tone);
  return say(num, `of ${inUnit(t.number, t.unit)}${words ? ` ${words}` : ''}`, tone);
}

// ---- the chart ----
// A failed reading is `miss` (drawn red) when no ticket of the step was open or done after it, else `wait`: work was on the way.
function pointsOf(t, checks, cells) {
  return checks.map(x => {
    if (x.kind !== 'value') return { t: x.made, v: null, ok: false, kind: x.kind, reason: x.reason || 'no reason given' };
    const ok = meets(t, x.value), fixing = cells.some(c => c.c !== 'd' || (c.at ?? 0) >= x.made);
    return { t: x.made, v: Number(x.value), ok, kind: ok ? 'ok' : fixing ? 'wait' : 'miss', ...(x.manual ? { manual: true } : {}) };
  });
}
// The time the engine says the count has held since (read from its reason: no field gives it). A counted miss at or after it means the reason
// is out of date: then none.
function heldSince(sp, card, checks) {
  // A year the words leave out is the year of the newest check-in.
  const at = sp.window ? engineTime(card.reason, '^held since ', checks.at(-1)?.made) : null;
  if (at == null) return null;
  return checks.some(x => x.kind === 'value' && x.counts !== false && x.made >= at && !meets(sp.target, x.value)) ? null : at;
}
// The list read sends only the newest check-ins. A count held since before the oldest counted one shown, with every counted one
// passing, is a cut list: the chart says that earlier readings are not shown.
function cutSince(sp, card, checks) {
  const at = heldSince(sp, card, checks), xs = checks.filter(x => x.kind === 'value' && x.counts !== false);
  return at != null && xs.length && xs.every(x => meets(sp.target, x.value)) && at < xs[0].made - (xs[0].made % 60_000) ? at : null;
}
function chartOf({ mark, sp, card, form, checks, cells, items, itemsCut, baseline, answer }) {
  const t = sp.target, points = pointsOf(t, checks, cells);
  // A proof met with nothing read and no items (met by a review) has no picture: the answer says it.
  if (!points.some(p => p.v != null) && !items.length && form !== 'list' && mark === 'met') return null;
  const cut = cutSince(sp, card, checks);
  return { ...(cut != null ? { cutSince: cut } : {}), form, points, goal: t === 'yes' ? { comparison: '=', number: 1, unit: null } : { comparison: t.comparison, number: t.number, unit: t.unit ?? 'count' },
    // The unit after a value: the engine's own (the chart shortens it), else for a count the words the answer says.
    unit: t === 'yes' ? '' : t.unit && t.unit !== 'count' ? t.unit : form === 'fall' && !/^of /i.test(measureWords(sp)) ? measureWords(sp) || 'left' : form === 'fall' ? answer.unit : measureWords(sp),
    window: sp.window ?? null, items, itemsCut, baseline };
}

// ---- the words ----
const stop = s => (s ? `${cap(s).replace(/[.\s]+$/, '')}.` : '');
function goalSentence(sp) {
  const t = sp.target;
  if (t === 'yes') return stop(sp.measure ? `Goal: ${sp.measure}` : 'Goal: yes');
  // A goal of zero reads as the good state: "no <measure>".
  const words = measureWords(sp);
  if (targetForm(t) === 'fall' && words) return stop(`Goal: ${/^of /i.test(words) ? '100%' : 'no'} ${words}`);
  // All of something is only "100%": no "at least".
  const all = t.unit === 'percent' && t.number >= 100;
  const least = (t.comparison === '>=' && !all) || t.comparison === '>' ? 'at least ' : t.comparison === '<=' ? 'at most ' : t.comparison === '<' ? 'under ' : t.comparison === '!=' ? 'not ' : '';
  const rest = measureWords(sp, true);
  if (rest) return stop(`Goal: ${least}${inUnit(t.number, t.unit)}, ${rest}`);
  return stop(`Goal: ${least}${inUnit(t.number, t.unit)}${words ? ` ${words}` : ''}`);
}
// A goal whose every word (the number, the noun, a unit, a window) the line's title already says is not shown again. "at least" is implied.
const stem = w => w.replace(/(ing|ed|es|s)$/, '');
const wordsOf = s => (s.toLowerCase().match(/[\p{L}\p{N}%$]+(?:\.\d+)?/gu) ?? []).map(stem);
export function goalRepeatsTitle(goal, title) {
  const have = new Set(wordsOf(title ?? ''));
  const need = wordsOf(String(goal).replace(/^Goal:\s*/i, '').replace(/\bat least\b/i, ''));
  return need.length > 1 && need.every(w => have.has(w));
}
// Why it waits, one note: the engine's waitsOn, else what an older engine's facts show. A value not at its target says so itself: no note.
const WAITS = {
  'first-check': () => 'Waits for its first check',
  window: ({ sp }) => (sp.window ? `Must hold for ${spanWords(sp.window)}` : 'Must keep holding'),
  tickets: ({ waitsFor }) => `Waits for ${plural(waitsFor, 'ticket')}`,
  'last-check': () => 'Needs one good check after the last merge',
  date: () => 'Runs until the date in its words',
};
const SIGNIFICANT = new Set(['target', 'window', 'trigger', 'source', 'readOn']);
// The source's own "only n of m ... yet" sentence is the whole note; the engine's wording around it and the shell's exit line are left out.
const pendingOf = reason => (/\bonly \d+ of \d+\b[^\n;]*?\byet\b/i.exec(reason) ?? /\bnot landed yet\b[^\n]*/i.exec(reason))?.[0].replace(/\/bin\/sh exited \d+: (error: )?/g, '') ?? null;
function notesOf({ mark, sp, card, l, checks, last, waitsFor, openCount }) {
  const out = [], add = (text, at) => out.push(at == null ? { text } : { text, at });
  // Locked: the answer already says what it waits for, so only what it then has to keep is added.
  if (mark === 'locked') { if (sp.window) add(`Must hold for ${spanWords(sp.window)}`); return out; }
  if (mark === 'met') {
    // When it was met: the newest passing reading, else the day a review marked it.
    const at = checks.filter(x => x.kind === 'value' && x.counts !== false && meets(sp.target, x.value)).at(-1)?.made ?? card.metAt;
    if (at != null) add('Met', at);
    if (card.waitsFor > 0) add(`Waits for ${plural(card.waitsFor, 'ticket')}`);
    return out;
  }
  if (mark === 'waiting') {
    if (l.proof === 'not met') add('The due date passed and the target is not met');
    const why = card.waitsOn !== undefined ? card.waitsOn : last || card.checkIns === null ? null : 'first-check';
    if (why && WAITS[why]) add(WAITS[why]({ sp, waitsFor }));
    if (sp.window && why !== 'window') add(WAITS.window({ sp })); // what it has to keep is said whatever it waits on
    const held = heldSince(sp, card, checks);
    if (held != null) { add('Good since', held); add('Met if it stays good', held + sp.window.count * (MS[sp.window.unit] ?? 0)); }
    const ed = (card.edits ?? []).filter(e => (e.changes ?? []).some(x => SIGNIFICANT.has(x.field))).at(-1);
    if (ed && !checks.some(x => x.made > ed.at && x.counts !== false && x.kind === 'value')) add('Count started again: the proof was changed', ed.at);
    else if (/restart|again|unlock/i.test(card.reason ?? '')) add(`Count started again: ${card.reason}`);
  }
  if (card.stalled) add(`No change in ${plural(card.stalled.days, 'day')}`, card.stalled.since);
  // With no clock here, the date has passed once a check was made after it.
  if (card.goalDate != null) add((checks.at(-1)?.made ?? 0) > card.goalDate ? 'Goal date passed' : 'Goal date', card.goalDate);
  const newest = checks.at(-1);
  if (newest?.kind === 'skipped') add(`Skipped: ${newest.reason || 'no reason given'}`, newest.made);
  return out;
}

// ---- the timeline, newest first: now, the fixes, the first check, the work before it ----
const link = c => ({ id: c.id, title: c.title, state: c.c, ...(c.holder ? { holder: c.holder } : {}) });
const links = cells => [...cells].sort((a, b) => (a.c === 'd') - (b.c === 'd') || (b.at ?? 0) - (a.at ?? 0)).map(link);
const doneOf = cells => cells.filter(c => c.c === 'd').length;
function timelineOf({ mark, cells, values, answer, checkedAt, pick }) {
  const out = [], first = values[0], words = a => `${a.num}${a.unit ? ` ${a.unit}` : ''}`;
  if (mark !== 'locked') out.push({ at: checkedAt, type: 'now', title: words(answer), links: [], ...(pick ? { pick: true } : {}) });
  // A ticket open now, or done after the first check, is a fix; the rest is the work before it. With no check yet, all of it is.
  const fixes = first ? cells.filter(c => c.c !== 'd' || (c.at ?? 0) > first.made) : [], before = cells.filter(c => !fixes.includes(c));
  if (fixes.length) out.push({ at: Math.max(first.made, ...fixes.map(c => c.at ?? c.since ?? 0)), type: 'fix', title: 'Fixes', sub: `${doneOf(fixes)} of ${fixes.length} done`, links: links(fixes) });
  else if (first && mark === 'waiting' && !meets(first.target, values.at(-1).value)) out.push({ at: null, type: 'fix', title: 'Fixes', sub: 'None filed yet', links: [] });
  if (first && values.length > 1) out.push({ at: first.made, type: 'first', title: 'First check', sub: first.words, links: [] });
  if (before.length) {
    const done = doneOf(before);
    out.push({ at: Math.max(0, ...before.map(c => c.at ?? 0)) || null, type: 'work', title: first ? 'Work before the first check' : 'Work',
      sub: done === before.length ? `${plural(done, 'ticket')} done` : `${done} of ${before.length} done`, links: links(before) });
  }
  return out;
}

// ---- the tabs ----
const workSub = cells => (cells.length ? `${doneOf(cells)} of ${cells.length} done` : 'No tickets');
const tabsOf = list => list.map(([id, label, sub]) => ({ id, label, sub }));
function proofSub(mark, form, answer, last, target) {
  if (!last) return mark === 'met' ? 'Met' : answer.num === 'Waiting' ? 'Waiting' : /^\d+ of \d+$/.test(answer.num) ? answer.num : 'Not checked';
  if (form === 'fall') return answer.num === '100%' ? '100%' : `${inUnit(last.value, target.unit)} left`;
  if (form === 'list' && /^of /.test(answer.unit)) return `${answer.num} ${answer.unit.replace(/ pass$/, '')}`;
  return answer.num;
}

export function panelModel(l, { check = null } = {}) {
  const card = l.card ?? {}, cells = l.cells ?? [], openCount = cells.length - doneOf(cells);
  const pick = l.met && card.pick ? card.pick : null;
  const sp = l.proof && card.spec?.target != null ? card.spec : null;
  const type = pick ? 'pick' : sp ? 'proof' : 'plain';
  // `not met` is no proof state any more: an older engine's reads as waiting, with a note.
  const mark = pick || (type === 'plain' && l.met) ? 'met' : type === 'proof' ? (l.proof === 'locked' || l.proof === 'met' ? l.proof : 'waiting') : 'waiting';

  const checks = sp ? presentChecks(card) : [], values = checks.filter(x => x.kind === 'value');
  const last = values.filter(x => x.counts !== false).at(-1) ?? values.at(-1) ?? null;
  // The items of the value shown: an earlier check's names never stand beside a newer value.
  const items = (last?.items ?? []).map(i => ({ name: i.name, ok: !!i.ok, url: i.url ?? null })), itemsCut = last?.itemsCut ?? 0;
  // The engine's baseline, else none: an older engine's oldest reading is not known to be from before the work.
  const baseline = card.baseline ?? null;
  const form = sp ? formOf(sp, items, itemsCut, baseline) : null;
  const waitsFor = card.waitsFor || openCount || 1;
  const checkedAt = checks.at(-1)?.made ?? null;

  const unread = checks.at(-1)?.kind === 'unread' ? checks.at(-1) : null;
  // A source that says its number is not there yet ("only 2 of 6 ... yet", or the engine's "not landed yet") is a wait, not a fault:
  // the same wording the engine reads as pending (its src/option-refused.mjs SOURCE_PENDING). It is a note, never the red alert.
  const pending = unread ? pendingOf(unread.reason ?? '') : null;
  // "only 3 of 4 releases have run yet": the count is known, so it is the headline until the number itself is there.
  const part = last || mark === 'locked' ? null : /\bonly (\d+) of (\d+) ([^\n;]{1,40}?) (?:have|has)(?: been)? run\b/i.exec(pending ?? '');
  const soFar = part ? { num: `${part[1]} of ${part[2]}`, unit: `${part[3]} so far`, all: part[2] } : null;

  let answer;
  if (pick) answer = { num: 'You picked', unit: '', tone: 'ok' };
  else if (sp) answer = answerOf({ mark, sp, card, last, soFar, baseline, items, itemsCut, form, waitsFor, open: openCount > 0 });
  else if (l.met) answer = { num: 'Met', unit: 'at review', tone: 'ok' };
  else answer = l.after ? { num: 'Not started', unit: l.after, tone: 'wait' } : { num: l.say ?? (cells.length ? `${doneOf(cells)} of ${cells.length} tickets done` : 'Not met yet'), unit: '', tone: 'wait' };

  const act = type === 'proof' ? actOf(mark, card.next, check) : { mode: 'none', at: null, since: null, why: null };
  // The first check is one reading, so it is worded by the target alone.
  const firstWords = () => { const a = answerOf({ mark: 'waiting', sp, card, last: values[0], baseline, items: [], itemsCut: 0, form: targetForm(sp.target), waitsFor, open: true }); return `${a.num}${a.unit ? ` ${a.unit}` : ''}`; };
  const first = values[0] ? { made: values[0].made, value: values[0].value, target: sp.target, words: firstWords() } : null;
  const timeline = timelineOf({ mark, cells, values: first ? [first, ...values.slice(1)] : [], answer, pick, checkedAt: pick ? pick.at : checkedAt });
  const since = checks[0]?.made;
  const tabs = [['work', 'Work', workSub(cells)]];
  if (type !== 'plain') tabs.push(['proof', 'Proof', pick ? 'You picked' : proofSub(mark, form, answer, last, sp.target)]);
  tabs.push(['timeline', 'Timeline', since != null ? { text: 'Since', at: since } : pick ? { text: 'Picked', at: pick.at } : card.checkIns === null ? 'No check shown' : 'No check yet']);

  const what = card.what ?? '', question = sp?.source?.question ?? '';
  // A read running now turns the light on a met line too (the engine reads met lines on their own clock); its words stay as they are.
  const ring = RING[act.mode] ?? (type === 'proof' && mark !== 'locked' && phaseOf(card.next) === 'running' ? 'run' : null);
  const waitNote = soFar ? [{ text: `Its number comes when all ${soFar.all} are there` }] : pending ? [{ text: `Waiting for its number: ${pending}`, at: unread.made }] : [];
  const noted = type === 'proof' ? [...notesOf({ mark, sp, card, l, checks, last, waitsFor, openCount }).filter(n => !soFar || n.text !== WAITS['first-check']()), ...waitNote] : [];
  return {
    type, mark, ring, title: l.text ?? '', n: l.n ?? null,
    tabs: tabsOf(tabs),
    first: type === 'plain' ? 'work' : 'proof',
    answer, act,
    meta: type === 'proof' ? metaOf(sp, card, checkedAt) : { checkedAt: pick?.at ?? null, every: null, event: null },
    chart: type === 'proof' ? chartOf({ mark, sp, card, form, checks, cells, items, itemsCut, baseline, answer }) : null,
    goal: what ? stop(what) : sp ? (g => (goalRepeatsTitle(g, l.text) ? '' : g))(goalSentence(sp)) : type === 'plain' ? 'Needs no proof: met when its tickets merge.' : '',
    // The planner's question; with none, the target, when the step's own sentence stands above it.
    detail: stop(question) || (what && sp ? goalSentence(sp) : ''),
    notes: noted,
    alert: check?.msg ?? (unread && !pending ? `Could not read the source: ${unread.reason || 'no reason given'}` : null),
    can: { edit: !!sp, check: type === 'proof' && mark === 'waiting' },
    timeline,
    edits: card.edits ?? [], needs: card.needs ?? [], unlocks: card.unlocks ?? [],
    pick,
  };
}
