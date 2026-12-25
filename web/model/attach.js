// The files a person adds to the answer box or the goal box, before they are sent: pure. Each box keeps its own list, by its key
// (a ticket id for an answer). On send, each item goes to the engine
// (`POST /api/tickets/:id/attachments`), which uploads it to the ticket in the tracker and gives it to the agent.

export const MAX_FILES = 10;
export const MAX_BYTES = 20 * 1024 * 1024; // the engine's own cap for one file

// What a file is, for its chip and for the agent: a picture, a PDF, a text file or any other file.
export function kindOf({ name = '', type = '' } = {}) {
  if (/^image\//.test(type)) return 'image';
  if (/^audio\//.test(type) || /\.m4a$/i.test(name)) return 'audio'; // a voice note (model/voice.js)
  if (type === 'application/pdf' || /\.pdf$/i.test(name)) return 'pdf';
  if (/^text\//.test(type) || /\.(txt|md|log|csv|json|ya?ml|xml|html?|js|mjs|ts|py|sh|swift|diff|patch)$/i.test(name)) return 'text';
  return 'file';
}
const KIND_WORD = { image: 'Picture', audio: 'Voice note', pdf: 'PDF', text: 'Text', file: 'File' };
export const sizeWord = n => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
// The chip's second line: "PDF · 14 KB".
export const metaOf = f => `${KIND_WORD[kindOf(f)]} · ${sizeWord(f.size ?? 0)}`;

// A pasted picture or a screen grab has no useful name: it gets one from its type and the time.
export function nameFor(file, { now = Date.now(), grab = false } = {}) {
  if (file.name && !/^image\.\w+$/.test(file.name)) return file.name;
  const ext = (file.type?.split('/')[1] ?? 'png').replace('jpeg', 'jpg');
  const at = new Date(now).toISOString().slice(0, 19).replace(/[T:]/g, '-');
  return `${grab ? 'screen-region' : 'pasted'}-${at}.${ext}`;
}

// Add files to a list. A file already there (same name and size) is not added twice; past the count or size cap a file is
// refused with the reason. opts.voice: the voice note's transcript, length and levels, kept on the item. Returns { list, refused }
// and never changes the list it was given.
export function addFiles(list = [], files = [], opts = {}) {
  const out = [...list], refused = [];
  for (const f of files) {
    const name = nameFor(f, opts);
    if (out.some(x => x.name === name && x.size === f.size)) continue;
    if (out.length >= MAX_FILES) { refused.push(`${name}: at most ${MAX_FILES} files go with one message`); continue; }
    if (f.size === 0) { refused.push(`${name} is empty`); continue; } // the engine refuses an empty file: it says so now, not at send
    if (f.size > MAX_BYTES) { refused.push(`${name} is ${sizeWord(f.size)}; one file can be at most ${sizeWord(MAX_BYTES)}`); continue; }
    out.push({ name, type: f.type || 'application/octet-stream', size: f.size ?? 0, kind: kindOf({ name, type: f.type }), file: f, ...(opts.grab ? { grab: true } : {}), ...(opts.voice ? { voice: opts.voice } : {}) });
  }
  return { list: out, refused };
}
export const removeAt = (list = [], i) => list.filter((_, k) => k !== i);
