// Questions: the open question of a ticket, its options, the typed answer, and how a person reads it. Pure.
import { unlink } from './text.js';

// The open question of a ticket: the newest round with no answer (the engine's rule in router.mjs).
export function openQuestion(entries = []) {
  const qs = entries.filter(e => e.kind === 'question');
  if (!qs.length) return null;
  const last = qs.at(-1);
  return entries.some(e => e.kind === 'answer' && e.round === last.round) ? null : last;
}

// The page a question carries (body.page: an address, or { url, title }): web addresses only, never a script. An address that
// starts with / is the engine's own (api). It opens in the Mac's browser with no engine token: the engine's address gives that
// page only. null for a question with no page (an older engine sends none).
export function pageOf(q, api = '') { return pagesOf(q, api)[0] ?? null; }
// Every page a question keeps: body.page, and body.pages for a question with more than one. Each: { href, title, entry }, where
// entry is the page's own entry file as { name, hash } (page.entry as a name or an object, else the file of page.files marked entry), or null.
export function pagesOf(q, api = '') {
  const b = q?.body ?? {}, list = [...(b.page ? [b.page] : []), ...(Array.isArray(b.pages) ? b.pages : [])];
  return list.flatMap(p => {
    const raw = typeof p === 'string' ? p : p?.url ?? p?.href ?? p?.path ?? '';
    const s = String(raw ?? '').trim();
    const href = /^https?:\/\//i.test(s) ? s : s.startsWith('/') && !s.startsWith('//') && /^https?:\/\//i.test(api) ? `${api.replace(/\/+$/, '')}${s}` : null;
    if (!href) return [];
    const obj = p && typeof p === 'object', files = obj && Array.isArray(p.files) ? p.files : [];
    const e = obj ? p.entry : null;
    // files may also be a map of path to stored hash (the live shape): the entry is then the path p.entry names, else index.html.
    const map = obj && p.files && typeof p.files === 'object' && !Array.isArray(p.files) ? p.files : null;
    const mapKey = map ? (typeof e === 'string' && e in map ? e : 'index.html' in map ? 'index.html' : null) : null;
    const named = typeof e === 'string' ? files.find(f => f?.name === e || f?.hash === e) ?? { name: e, ...(mapKey ? { hash: map[mapKey] } : {}) } : e && typeof e === 'object' ? e : files.find(f => f?.entry) ?? (mapKey ? { name: mapKey, hash: map[mapKey] } : null);
    const entry = named ? { name: named.name ? String(named.name) : '', hash: named.hash ? String(named.hash) : '' } : null;
    return [{ href, title: String((obj && p.title) || 'Open page'), entry: entry && (entry.name || entry.hash) ? entry : null }];
  });
}

// The preview a question carries (body.preview: { state, url, error, output, local }): the engine starts a preview of the site at the
// question's commit. state is idle (or none), starting, ready, or failed. null when the question has no preview. On a phone the
// address must be one the phone can reach: not this Mac's loopback, and not marked local by the engine; otherwise it says to open it on the Mac.
const LOOP = /^(localhost|127(\.\d+){3}|\[?::1\]?|0\.0\.0\.0)$/i;
export function previewOf(q, { phone = false, busy = null } = {}) {
  const p = q?.body?.preview;
  if (!p || typeof p !== 'object') return null;
  let href = null, host = '';
  try { const u = new URL(String(p.url ?? '')); if (/^https?:$/.test(u.protocol)) { href = u.href; host = u.hostname; } } catch { /* no address yet */ }
  const state = ['starting', 'ready', 'failed'].includes(p.state) ? p.state : 'idle';
  const word = busy === 'starting' && state !== 'ready' ? 'starting' : state === 'ready' && !href ? 'starting' : state;
  const away = phone && (p['local'] === true || (href && LOOP.test(host)));
  return { state: word, href, away: !!away, busy, error: String(p.error ?? '').split('\n')[0].trim().slice(0, 200) || 'The preview did not start.', output: String(p.output ?? '').trim().slice(-4000) };
}

// The sign-in a question asks for (body.cause: { kind: 'sign-in', site, url, state, lookedAt, mac, here }). The engine's own settings name the
// site and its sign-in address; nothing in the question's text counts. The address must be https. null for any other question.
// state: signed-out, checking or signed-in. here: false when the engine says this window is not on that Mac. phone: this window is a phone.
// st: what the page did ({ opened, busy }). The card says one of: out (not opened yet), opened, checking, still (a look found it signed out),
// done (signed in) or away (not at that Mac: no open button).
export function signInOf(q, { phone = false, st = {} } = {}) {
  const c = q?.body?.cause;
  if (!c || typeof c !== 'object' || c.kind !== 'sign-in') return null;
  const site = String(c.site ?? '').trim().slice(0, 80);
  let href = null;
  try { const u = new URL(String(c.url ?? '')); if (u.protocol === 'https:' && !u.username && !u.password) href = u.href; } catch { /* no address */ }
  if (!site || !href) return null;
  const at = typeof c.lookedAt === 'number' ? c.lookedAt : Date.parse(c.lookedAt), lookedAt = Number.isFinite(at) ? at : null;
  const mac = String(c.mac ?? '').trim().slice(0, 60);
  const away = phone || c.here === false;
  const checking = c.state === 'checking' || !!st.busy;
  const state = away ? 'away' : c.state === 'signed-in' ? 'done' : checking ? 'checking' : lookedAt != null && (st.opened || st.looked) && c.state === 'signed-out' ? 'still' : st.opened ? 'opened' : 'out';
  return { site, href, state, lookedAt, mac, opened: !!st.opened };
}

// Question rounds in order, each with its answer (or null).
export function rounds(entries = []) {
  return entries.filter(e => e.kind === 'question').map(q => ({
    round: q.round, at: q.at, text: q.body?.text ?? '', choices: q.body?.choices ?? [], suggestion: q.body?.suggestion ?? null,
    ...(q.body?.page ? { page: q.body.page } : {}),
    ...(q.body?.pages?.length ? { pages: q.body.pages } : {}),
    ...(q.body?.preview ? { preview: q.body.preview } : {}),
    answer: entries.find(e => e.kind === 'answer' && e.round === q.round) ?? null,
    ...(q.body?.attachments?.length ? { attachments: q.body.attachments } : {}),
  }));
}

// A question's options, whatever shape the engine sent: strings, or objects with a label and more.
// Each comes back as { key, label, detail, pros, cons, image, suggested }. The suggestion is the first pick.
export function options(q) {
  const b = q?.body ?? {};
  const raw = b.choices ?? b.options ?? [];
  const sug = b.suggestion ?? b.suggested ?? null;
  // A suggestion written as a sentence still marks the option it describes: the option whose words it shares most (at least half of them).
  const words = x => String(x ?? '').toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
  const lab = c => (typeof c === 'string' ? c : c?.label ?? c?.title ?? c?.text ?? '');
  const exact = sug != null && raw.some((c, i) => sug === i || sug === lab(c) || sug === (typeof c === 'object' ? c?.key : undefined) || sug === String.fromCharCode(65 + i));
  let nearest = -1;
  if (sug != null && !exact && typeof sug === 'string') {
    // The first clause says the pick; later ones add options.
    const sw = new Set(words(sug.split(/[.:;]/)[0])); let best = 0;
    raw.forEach((c, i) => { const lw = new Set(words(lab(c))); const r = [...lw].filter(w => sw.has(w)).length; if (r >= 2 && r > best) { best = r; nearest = i; } else if (r >= 2 && r === best) nearest = -1; });
  }
  return raw.map((c, i) => {
    const o = typeof c === 'string' ? { label: c } : c ?? {};
    const key = o.key ?? String.fromCharCode(65 + i);
    const label = o.label ?? o.title ?? o.text ?? key;
    const images = [o.images, o.image].flat().filter(i => i != null && i !== '');
    return { key, label, detail: o.detail ?? o.description ?? '', pros: o.pros ?? [], cons: o.cons ?? [], image: images[0]?.src ?? images[0] ?? null, images,
      ...(safeUrl(o.url ?? o.href) ? { url: safeUrl(o.url ?? o.href) } : {}), ...(isElse(label) ? { other: true } : {}), ...(isNone(label) ? { none: true } : {}),
      suggested: sug != null && (sug === key || sug === label || sug === i || i === nearest) };
  });
}

// The engine's own words for the two exits of a pick question (src/picks.mjs): a pick of the second asks for written text.
export const ELSE = 'Something else', NONE = 'None of these';

const isElse = l => String(l ?? '').trim().toLowerCase() === ELSE.toLowerCase();

const isNone = l => String(l ?? '').trim().toLowerCase() === NONE.toLowerCase();

// A link an option opens: web addresses only, never a script.
const safeUrl = u => (/^https?:\/\//i.test(String(u ?? '').trim()) ? String(u).trim() : null);

// The options the question box and the page offer: the question's own, then Something else (a written answer), when it has any
// and does not offer its own. `own` marks the one the page adds: it is no choice of the engine, so it answers with text only.
export const answerOptions = q => {
  const o = options(q);
  return o.length && !o.some(x => x.other) ? [...o, { key: 'other', label: ELSE, detail: 'None of these: write your own answer.', other: true, own: true, pros: [], cons: [], image: null, url: null, suggested: false }] : o;
};

// The options a question view draws, in its order: the recommended answer first, then the others in their order.
// The page's own Something else is left out of a pick of several: its note box is the written answer there; the engine's own
// Something else stays an option. The number keys of the Needs page pick in this order too.
export const ownOpts = (q, many) => (q ? answerOptions(q) : []).filter(o => !(many && o.own)).map((o, i) => ({ ...o, i })).sort((x, y) => (y.suggested - x.suggested) || (x.i - y.i));

// Whether a question takes several answers at once (the study's pick-several and pick-from-links kinds): body.multi, or body.kind 'multi' or 'links'.
export const manyQ = q => q?.multi === true || q?.body?.multi === true || ['multi', 'links'].includes(q?.body?.kind ?? q?.kind); // the questions route sends multi at the top level

// The kind of a question, as the study names them: single, multi, links, text (no choices), compare (pictures), video.
export function kindOf(q) {
  const b = q?.body ?? {};
  if (b.kind === 'links') return 'links';
  if (manyQ(q)) return 'multi';
  if (!options(q).length) return 'text';
  if ((b.attachments ?? []).some(a => fileKind(a) === 'video')) return 'video';
  return 'single';
}

// The keys that are on: what a view draws and what answerFor sends, the one reading of a pick. Untouched, the suggested ones
// stand; a pick-one holds at most one key, whatever the pick holds.
export function pickedKeys(opts, pick, many) {
  const on = pick === undefined ? opts.filter(o => o.suggested && !o.other).map(o => o.key) : [pick].flat().filter(k => k !== null);
  return many ? on : on.slice(0, 1);
}

// Which cards of an answered round are marked: the choice it names, else the labels its first line lists (a pick of several is
// its labels joined by commas), each as a whole item, never a part of another label or of a written sentence.
export function answeredLabels(labels, answer) {
  if (answer?.choice) return labels.filter(l => l === answer.choice);
  let line = `, ${String(answer?.text ?? '').split('\n')[0].trim()}, `;
  const found = [];
  for (const l of [...labels].sort((a, b) => b.length - a.length)) if (line.includes(`, ${l}, `)) { found.push(l); line = line.replace(`, ${l}, `, ', '); }
  return line.replace(/[, ]/g, '') ? [] : found; // words that are no label: a written answer marks nothing
}

// The typed answer of the answer route (docs/api.md), or { error }. pick: the chosen key (one), the chosen keys (several), or undefined
// when nothing was touched (the suggested option stands for a pick-one). A pick of several is its labels joined by commas in `text`,
// with `choice` null, as the engine reads them (src/picks.mjs); a note follows on its own line, which names no label.
export function answerFor(q, pick, note = '', fileNone = false) {
  if (!q) return { error: 'no-question' };
  const round = q.round, words = String(note ?? '').trim(), opts = answerOptions(q);
  if (!opts.length) return words ? { body: { round, choice: null, text: words } } : { error: 'write-answer' };
  if (manyQ(q)) {
    const keys = pickedKeys(opts, pick, true);
    const on = opts.filter(o => keys.includes(o.key) && !o.own);
    // Nothing picked and nothing written, and the question offers "None of these": the submit button says "File none" and sends it.
    const noneOpt = opts.find(o => o.none);
    if (fileNone && !on.length && !words && noneOpt) return { body: { round, choice: null, text: noneOpt.label } };
    // Nothing picked and words written, and the question offers its own "Something else": the words are that answer.
    const elseOpt = opts.find(o => o.other && !o.own);
    if (fileNone && !on.length && words && elseOpt) return { body: { round, choice: null, text: [elseOpt.label, words].join('\n') } };
    if (!on.length && (!words || q.body?.picks)) return { error: 'pick-many' }; // an audit pick names its findings: words alone decide nothing and the engine asks again
    if (on.some(o => o.other) && !words) return { error: 'write-instead' };
    const none = on.find(o => o.none);
    const labels = (none ? [none] : on).map(o => o.label);
    return { body: { round, choice: null, text: [labels.join(', '), words].filter(Boolean).join('\n') } };
  }
  const [one] = pickedKeys(opts, pick, false);
  const chosen = opts.find(o => o.key === one) ?? null;
  if (chosen?.other && !words) return { error: 'write-answer' };
  if (!chosen && !words) return { error: 'pick-one' };
  return { body: { round, choice: chosen && !chosen.own ? chosen.label : null, text: words } };
}

// A click on option `key`: a pick-one holds that key; a pick-of-several toggles it, and "None of these" stands alone.
export function togglePick(q, cur, key) {
  if (!manyQ(q)) return key;
  const opts = options(q), none = opts.find(o => o.none)?.key;
  const on = Array.isArray(cur) ? cur : cur === undefined ? opts.filter(o => o.suggested && !o.other).map(o => o.key) : []; // untouched: the suggested ones stand
  if (on.includes(key)) return on.filter(k => k !== key);
  return key === none ? [key] : [...on.filter(k => k !== none), key];
}


// A question's attachments: blobs the engine serves by hash. A picture shows; any other file is a link.
// A file by what it is: its type, else its name (the engine stores a video, which it has no type for, as a plain binary).
export const fileKind = a => {
  const t = String(a?.type ?? ''), n = String(a?.name ?? '');
  if (/^image\//.test(t) || /\.(png|jpe?g|gif|webp|svg)$/i.test(n)) return 'image';
  if (/^video\//.test(t) || /\.(mp4|m4v|mov|webm)$/i.test(n)) return 'video';
  if (/^text\/markdown/.test(t) || /\.(md|markdown)$/i.test(n)) return 'document'; // a report or a plan: read in place, downloaded
  return 'file';
};

// An attachment that is a page's own entry file (the same stored hash as the page's entry, or the same name when either side has no
// hash) is marked entry: the page's control opens it, so no file link is drawn for it.
export const attachments = (q, api = '') => (q?.body?.attachments ?? []).map(a => {
  const entry = pagesOf(q, api).some(p => p.entry && (p.entry.hash && a.hash ? p.entry.hash === String(a.hash) : p.entry.name && p.entry.name === a.name));
  const kind = fileKind(a), name = a.name ?? 'Attachment';
  // A document is saved under its name: the engine reads it from the address and types the bytes.
  const doc = kind === 'document' ? { document: true, hash: String(a.hash), title: a.title || name.replace(/\.(md|markdown)$/i, ''), ...versionOf(a) } : null;
  return { href: `${api}/api/blobs/${encodeURIComponent(a.hash)}${doc ? `?name=${encodeURIComponent(name)}` : ''}`, name, image: kind === 'image', video: kind === 'video', ...(a.width > 0 && a.height > 0 ? { w: Number(a.width), h: Number(a.height) } : {}), ...(entry ? { entry: true } : {}), ...doc };
});
export const documents = (q, api = '') => attachments(q, api).filter(f => f.document);

// A plan's version, as the engine sends it: version, date (YYYY-MM-DD), what changed, and for build notes (`<plan>.build-notes.md`)
// the plan they belong to. replaced: a later question of the ticket revised it.
const versionOf = a => ({
  ...(a.version ? { version: Number(a.version), date: String(a.date ?? ''), change: String(a.change ?? ''), replaced: !!a.replaced } : {}),
  ...(a.notes ? { note: true, plan: String(a.plan ?? '') } : {}),
});
// A question's documents as plans. Each plan holds its build notes, and its earlier versions from `history` (the ticket's other question bodies),
// newest first. A plan is replaced when the engine says so or a body in `history` holds a newer version; else it is the latest.
// Notes whose plan is not on the question stand alone.
export function planGroups(q, api = '', history = []) {
  const docs = documents(q, api), past = history.flatMap(b => documents({ body: b }, api)).filter(p => p.version && !p.note);
  const plans = docs.filter(f => !f.note);
  return [
    ...plans.map(f => {
      if (!f.version) return { ...f, notes: docs.filter(n => n.note && n.plan === f.name), earlier: [] };
      const same = past.filter(p => p.name === f.name), by = Math.max(0, ...same.map(p => p.version));
      const replaced = f.replaced || by > f.version;
      const earlier = [...new Map(same.filter(p => p.version < f.version).map(p => [p.version, { ...p, replaced: true }])).values()].sort((a, b) => b.version - a.version);
      return { ...f, latest: !replaced, replaced, ...(by > f.version ? { by } : {}), notes: docs.filter(n => n.note && n.plan === f.name), earlier };
    }),
    ...docs.filter(n => n.note && !plans.some(p => p.name === n.plan)).map(n => ({ ...n, notes: [], earlier: [] })),
  ];
}

// A picture an option names: a web or data address, a stored file's hash, or the name of one of the question's attachments.
export function pictureOf(q, v, api = '') {
  const s = String(v ?? '').trim();
  if (!s) return null;
  if (/^(https?:|data:image\/)/i.test(s)) return s;
  if (/^[0-9a-f]{64}$/i.test(s)) return `${api}/api/blobs/${s}`;
  const f = attachments(q, api).find(x => x.image && x.name === s);
  return f ? f.href : null;
}

// Every picture a choice shows, in order, each { src, label }: `images` (a list of addresses or { src, label }) and `image`.
export const picturesOf = (q, op, api = '') => (op?.images ?? (op?.image ? [op.image] : [])).map(i => (typeof i === 'object' && i ? i : { src: i }))
  .map(i => ({ src: pictureOf(q, i.src ?? i.href, api), label: String(i.label ?? i.name ?? ''), ...(i.width > 0 && i.height > 0 ? { w: i.width, h: i.height } : {}) })).filter(i => i.src);

// The rounds before the open one, each { round, q: { body }, answer }, oldest first: the tabs of a question's earlier rounds.
export function pastRounds(entries = [], q = null) {
  const by = new Map();
  for (const e of entries ?? []) if (e.kind === 'question' && (e.round ?? 0) < (q?.round ?? 0)) by.set(e.round, e);
  return [...by.values()].sort((a, b) => a.round - b.round).map(e => ({ round: e.round, q: { round: e.round, body: e.body ?? {} }, answer: (entries ?? []).find(x => x.kind === 'answer' && x.round === e.round) ?? null }));
}

// A follow-up: an open question after you asked something and the engine replied (its `reply` entry: your words in `to`, its answer
// in `text`), on this round or the one before it. pictures: always empty (each round's pictures show in its own tab). null when there is no such reply. The engine's own follow-up carries `follows` on its body (src/questions.mjs
// followsOf): your words on the question before (`said`) and its pictures, each { caption, image }; that wins.
const timeOf = x => Date.parse(x ?? '') || Number(x) || 0;
export function followUp(entries = [], q = null, api = '') {
  if (!q) return null;
  const fw = q.body?.follows;
  if (fw?.said) return { asked: String(fw.said), reply: '', pictures: [] };
  const before = (entries ?? []).filter(e => e.kind === 'question' && (e.round ?? 0) < (q.round ?? 0));
  const since = timeOf(before.at(-1)?.at ?? q.at);
  const r = (entries ?? []).filter(e => e.kind === 'reply' && e.body?.to && timeOf(e.at) >= since).at(-1);
  if (!r) return null;
  return { asked: String(r.body.to), reply: String(r.body.text ?? ''), pictures: [] };
}

// The tests behind a question's options: body.tests = [{ name, note, values: { A: '4.1%', … }, best }]
export const tests = q => (Array.isArray(q?.body?.tests) ? q.body.tests : []);

// What waits on a person, oldest first: every ticket with an open question.
// The engine's 'waiting' covers two things: an open question for you, and a run step that waits on a check
// (a merge, CI, a rate limit). Only the first needs you. The page shows the second as the stage 'held'.
// A waiting ticket whose entries are not read yet counts as a question until they are.
// A held ticket carries the engine's reason as `why` (model/cells.js): `explain` of its ticket read (the list and the detail share the shape).
export function splitWaits(tickets, detail = {}, asking = null) {
  const held = t => ({ ...t, stage: 'held', why: detail?.[t.id]?.explain ?? t.explain ?? null });
  return tickets.map(t => {
    // A finished ticket the engine lists an open question for (an audit's findings taken back for your pick, while the tracker still
    // reads it Done) is waiting on you: the list is the one truth, and the question must be reachable.
    if (t.stage === 'done' && asking?.has(t.id)) return { ...t, stage: 'waiting' };
    if (t.stage !== 'waiting') return t;
    // With the engine's open-question list, it alone decides: a waiting ticket without an open question waits on a check.
    if (asking) return asking.has(t.id) ? t : held(t);
    const d = detail[t.id];
    return !d || d.error || openQuestion(d.entries ?? []) ? t : held(t);
  });
}

// A graph box asks one question of a card at a time. closeKey names a question by its ticket and round, so a follow-up round
// is a new question. askShown: the card's first open question that was not skipped, and nothing once the box was closed.
export const closeKey = (id, q) => `${id}#${q?.round ?? 0}`;

export const askShown = (line, { closed = {}, shut = false, first = null } = {}) => (shut ? null : (first && line.find(a => a.t.id === first && !closed[closeKey(a.t.id, a.q)])) || (line.find(a => !closed[closeKey(a.t.id, a.q)]) ?? null)); // first: a ticket Find or a link named, shown before the oldest

// The question a ticket's entries lack but the engine's list of open questions (GET /api/questions?state=open) holds: a read that
// failed, a ticket past the page's read, or an entry read before the question was asked. The row stands in as an entry, marked partial.
export function withOpenQuestions(detail = {}, rows = null) {
  if (!Array.isArray(rows)) return detail;
  let out = detail;
  for (const r of rows) {
    const d = detail[r.ticket];
    if (d?.entries && !d.error && openQuestion(d.entries)?.round === r.round) continue;
    const { ticket, round, at, answered, answer, ...body } = r;
    out = out === detail ? { ...detail } : out;
    out[ticket] = { ...(d?.error ? {} : d ?? {}), id: ticket, partial: true, entries: [...(d?.error ? [] : d?.entries ?? []).filter(e => !(e.kind === 'question' && e.round === round)), { kind: 'question', ticket, round, at, key: `q:${ticket}:${round}`, body }] };
  }
  return out;
}

export function asks(tickets, detail, outs = []) {
  const head = {};
  for (const o of outs) for (const k of o.kids) head[k.id] = o;
  for (const o of outs) head[o.id] ??= o; // an outcome's own question belongs to that outcome
  return tickets.filter(t => t.stage === 'waiting').map(t => {
    const q = openQuestion(detail[t.id]?.entries ?? []);
    return { t, q, outcome: head[t.id] ?? null, at: q?.at ?? t.updated ?? 0 };
  }).sort((a, b) => a.at - b.at);
}

// The history a person reads: everything except question and answer rounds, newest first.
export const history = (entries = []) => entries.filter(e => !['question', 'answer'].includes(e.kind)).slice().reverse();

// A question as a person reads it: one headline, then at most 5 short detail lines. Long text is cut
// at a word, the cut part is kept for a hover title, and a long one-paragraph text splits at its first sentence.
export function readQuestion(text) {
  const cut = (x, n) => (x.length <= n ? x : `${x.slice(0, n).replace(/\s+\S*$/, '')}...`);
  const src = String(text ?? '').replace(/\r/g, '');
  // The outbound screen's stop, said in plain words: what it found and how much. The stopped lines wait behind a "show" link,
  // and a private word is never named (the screen never says which one).
  const sm = src.match(/^(?:The outbound screen stopped this change|Let this change go out\? The (?:outbound )?screen stopped it(?: for)?): ([^\n]*?)\.(?=\s|$)/);
  if (sm) {
    const WHAT = { 'private-words': (n, hosts, words) => `${n} ${n === 1 ? 'line holds' : 'lines hold'} ${words.length ? `the private ${words.length === 1 ? 'word' : 'words'} ${words.map(w => `"${w}"`).join(', ')}` : 'a word from your private list (this question did not record which)'}`,
      'new-host': (n, hosts) => `${n} ${n === 1 ? 'line uses' : 'lines use'} a web address the project never used before${hosts.length ? `: ${hosts.slice(0, 3).join(', ')}` : ''}`,
      deletions: n => `${n} lines of code are removed`, 'protected-paths': n => `${n} ${n === 1 ? 'line changes' : 'lines change'} a protected file` };
    const body = src.slice(sm[0].length).split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).filter(l => !/^(Approve lets|Refuse keeps)/.test(l));
    const hosts = [...new Set(body.flatMap(l => [...l.matchAll(/https?:\/\/([^\/"'\s)<>]+)/g)].map(m => m[1])))];
    const words = [...new Set(body.flatMap(l => [...l.matchAll(/private word: ((?:"[^"]+"(?:, )?)+)/g)].flatMap(m => [...m[1].matchAll(/"([^"]+)"/g)].map(x => x[1]))))];
    const why = sm[1].split(/\),\s*/).map(x => x.match(/([a-z-]+) \((\d+) lines?/)).filter(Boolean).map(m => (WHAT[m[1]] ?? ((n) => `${n} lines stopped by ${m[1]}`))(Number(m[2]), hosts, words));
    return { screen: true, head: 'Let this change go out?', headFull: 'Let this change go out?', why: why.length ? why : [sm[1]],
      lines: body.slice(0, 8).map(l => ({ text: cut(l, 110), full: l })), more: Math.max(0, body.length - 8), shownMore: body.length };
  }
  let lines = unlink(src).split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (lines.length === 1 && lines[0].length > 100) { const m = lines[0].match(/^(.{12,160}?[.?!])\s+(.+)$/); if (m) lines = [m[1], m[2]]; }
  const [head = '', ...rest] = lines;
  const shown = rest.slice(0, 5).map(l => ({ text: l, full: l })); // a question is never clipped: the page wraps it
  return { head, headFull: head, lines: shown, more: Math.max(0, rest.length - shown.length) };
}

// A label that is a slug (lowercase words joined by dashes) reads as words: "make-the-version-check" -> "Make the version check".
export const readable = l => { const s = String(l ?? ''); return /^[a-z0-9]+(-[a-z0-9]+)+$/.test(s) ? s.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase()) : s; };

// What the pick-of-several list shows, for the question box and the full page alike: one card per real choice (the engine's
// "None of these" and "Something else" are the Select none button and the written field, not cards), the suggested one first,
// and the keys on now (untouched, the suggested ones stand).
export function multiState(q, pick) {
  const cards = answerOptions(q).filter(o => !o.own && !o.none && !o.other).map((o, i) => ({ ...o, i })).sort((x, y) => (y.suggested - x.suggested) || (x.i - y.i));
  const keys = Array.isArray(pick) ? pick : pick === undefined ? cards.filter(o => o.suggested).map(o => o.key) : [];
  return { cards, on: cards.filter(o => keys.includes(o.key)).map(o => o.key), hasNone: options(q).some(o => o.none), filing: !!q?.body?.picks };
}

// The submit button says what it does; the written field says what it adds.
export function multiWords(q, pick, hasNote = false) {
  const { on, hasNone, filing } = multiState(q, pick), n = on.length;
  const send = n ? `Send ${n} ${n === 1 ? 'pick' : 'picks'}` : hasNote ? 'Send answer' : hasNone ? 'None of these' : 'Send answer';
  return { send, field: filing ? 'Something else to file' : 'Something else', count: n };
}

// A question that asks him to run something: each command is its own copyable block, and the title keeps only the sentence.
// Sources, in order: the engine's `commands` list or `command` field, text in backticks, the text after "Run this line:" / "Run this one line ...:" / "run:".
// One block per command: a line is split on && and ;.
export function splitCommands(text, q = null) {
  const b = q?.body ?? {}, parts = c => String(c).split(/\s*(?:&&|;)\s*/).map(x => x.trim()).filter(Boolean);
  const given = Array.isArray(b.commands) ? b.commands : typeof b.command === 'string' ? [b.command] : [];
  let plain = String(text ?? '');
  if (given.length) return { plain, commands: given.map(String).filter(c => c.trim()) }; // the engine's own command or list is copied exactly, one block each
  const ticks = [...plain.matchAll(/`([^`\n]+)`/g)].map(m => m[1]);
  if (ticks.length) return { plain: plain.replace(/\s*`[^`\n]+`/g, '').replace(/\s+([.,;:!?])/g, '$1').replace(/[ \t]{2,}/g, ' ').trim(), commands: ticks.flatMap(parts) };
  const m = plain.match(/\b(?:run this(?: one)? line(?: and [^:\n]*)?|run)\s*:[ \t]*([^\n]+)/i);
  if (!m) return { plain, commands: [] };
  const colon = m.index + m[0].indexOf(':'), end = m.index + m[0].length;
  return { plain: `${plain.slice(0, colon)}${plain.slice(end)}`.replace(/\s+$/, '').trim(), commands: parts(m[1]) };
}
// The ticket's other question bodies, for a plan's earlier versions.
export const questionBodies = (entries = [], q = null) => (entries ?? []).filter(e => e.kind === 'question' && e.round !== q?.round).map(e => e.body ?? {});
