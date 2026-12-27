// A step met by his pick: the line's `pick` ({ ticket, round, at }) and that ticket's entries, as the words and pictures the panel
// shows. Pure: it reads the question and its answer and answers nothing.
import { rounds, options, picturesOf, attachments, answeredLabels, ELSE } from './questions.js';
import { unlink } from './text.js';

// A question's words as a person reads them: links as words, code marks gone.
const clean = v => unlink(v).replace(/`/g, '').trim();
const SUGGESTED = /\s*\(suggested\)\s*$/i;
const bare = label => clean(label).replace(SUGGESTED, '');

const VIDEO = /\.(mp4|m4v|mov|webm)(\?|#|$)/i, DOC = /\.(md|markdown|pdf)(\?|#|$)/i;

// A video an option names: a web or data address, a stored file's hash, or one of the question's attachments.
function videoOf(q, v, api) {
  const s = String(v?.src ?? v?.url ?? v ?? '').trim();
  if (!s) return null;
  const file = attachments(q, api).find(f => f.video && f.name === s);
  if (file) return file.href;
  if (/^data:video\//i.test(s)) return s;
  if (/^[0-9a-f]{64}$/i.test(s)) return v === s || v?.src === s ? `${api}/api/blobs/${s}` : null;
  return /^https?:\/\//i.test(s) && VIDEO.test(s) ? s : null;
}

// A length as 0:24; words are kept as sent.
const lengthOf = v => (typeof v === 'number' && v > 0 ? `${Math.floor(Math.round(v) / 60)}:${String(Math.round(v) % 60).padStart(2, '0')}` : typeof v === 'string' ? v.trim() : '');

// A short list: the option's own rows, or a description whose every line is "Key: value".
function rowsOf(raw, detail) {
  const given = Array.isArray(raw?.rows) ? raw.rows.map(r => (Array.isArray(r) ? r : [r?.key ?? r?.name, r?.value])).filter(r => r[0] != null && r[1] != null) : [];
  if (given.length) return given.map(([k, v]) => [clean(k), clean(v)]);
  const lines = String(detail ?? '').split('\n').map(l => l.trim()).filter(Boolean);
  const pairs = lines.map(l => /^[-*]?\s*([^:]{1,40}):\s+(.+)$/.exec(l));
  return lines.length > 1 && pairs.every(Boolean) ? pairs.map(m => [clean(m[1]), clean(m[2])]) : [];
}

// One option as the panel draws it. kind: video, image, doc, list or text, in that order of evidence.
function card(q, o, raw, api) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const video = videoOf(q, r.video, api) ?? videoOf(q, o.image, api) ?? videoOf(q, r.url, api);
  const pictures = video ? [] : picturesOf(q, o, api).map(p => p.src);
  const named = String(r.document ?? '').trim() || (DOC.test(String(r.url ?? '')) ? String(r.url) : '');
  const file = attachments(q, api).find(f => f.document && (f.name === named || f.hash === named));
  const rows = rowsOf(r, o.detail);
  const kind = video ? 'video' : pictures.length ? 'image' : named ? 'doc' : rows.length ? 'list' : 'text';
  const label = bare(o.label);
  return {
    key: o.key, label, detail: clean(o.detail), image: pictures[0] ?? null, video, kind,
    ...(pictures.length > 1 ? { pictures } : {}),
    ...(kind === 'video' && lengthOf(r.length) ? { length: lengthOf(r.length) } : {}),
    ...(kind === 'doc' ? { doc: file?.title ?? label } : {}),
    ...(kind === 'list' ? { rows } : {}),
  };
}

// The pick of a met line, read from the ticket's detail ({ entries }). null when the round or its answer is not there.
// options: every option of the question, each with `picked`. The box to type in ("Something else") is no option, so it shows
// only when it was the pick. note: his own words beside the choice.
export function pickOf(pick, detail, { api = '' } = {}) {
  if (!pick) return null;
  const r = rounds(detail?.entries ?? []).filter(x => x.round === pick.round).at(-1);
  if (!r?.answer) return null;
  const q = { round: r.round, body: { choices: r.choices, suggestion: r.suggestion, attachments: r.attachments } };
  const said = r.answer.body ?? {}, words = String(said.text ?? '').trim();
  const all = options(q), picked = answeredLabels(all.map(o => o.label), said);
  const cards = all.map((o, i) => ({ ...card(q, o, r.choices[i], api), picked: picked.includes(o.label), suggested: o.suggested || SUGGESTED.test(o.label) }))
    .filter((c, i) => c.picked || all[i].label !== ELSE);
  const mine = cards.filter(c => c.picked);
  // Words that name no option are the whole answer; beside a choice they are a note (a pick of several puts them after its labels).
  const note = !mine.length ? '' : clean(said.choice ? words : words.split('\n').slice(1).join('\n'));
  return {
    ticket: pick.ticket ?? '', round: r.round, at: pick.at ?? r.answer.at ?? null,
    choice: mine.length ? mine.map(c => c.label).join(', ') : said.choice ? bare(said.choice) : 'Your own answer',
    text: !mine.length ? clean(words) : mine.length === 1 ? mine[0].detail : mine.filter(c => c.detail).map(c => `${c.label}: ${c.detail}`).join('\n'),
    note,
    suggested: mine.some(c => c.suggested),
    question: clean(r.text),
    options: cards.map(({ suggested, ...c }) => c),
  };
}
