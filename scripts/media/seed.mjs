// Seeds one open question for each shape of media (tests/media-cases-list.mjs SHAPES) on an empty board of the engine, and the board of
// the many-questions case. Pictures are made here: a PNG of a plain colour, each different, so no two share a stored file.
import { deflateSync } from 'node:zlib';
import { SHAPES } from '../../tests/media-cases-list.mjs';

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = buf => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length), t = Buffer.from(type);
  out.writeUInt32BE(data.length, 0); t.copy(out, 4); data.copy(out, 8); out.writeUInt32BE(crc(Buffer.concat([t, data])), 8 + data.length);
  return out;
};
// A w x h picture of one colour taken from n, with a lighter stripe every 40 rows so a tall picture is not one flat block.
export function png(w, h, n = 0) {
  const row = Buffer.alloc(1 + w * 3), rows = [];
  for (let y = 0; y < h; y++) {
    const shade = y % 80 < 40 ? 0 : 36;
    row[0] = 0;
    for (let x = 0; x < w; x++) { row[1 + x * 3] = (60 + n * 37 + shade) & 255; row[2 + x * 3] = (120 + n * 53 + shade) & 255; row[3 + x * 3] = (200 - n * 29 + shade) & 255; }
    rows.push(Buffer.from(row));
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

const LONG = Array.from({ length: 40 }, (_, i) => `Sentence ${i + 1} says what this question is about and why the answer matters to the board.`).join(' ');
const need = { kind: 'ticket' };

// seed({ db, ask }, { prefix, only, salt }) -> the manifest (`only` seeds one shape; `salt` makes new picture bytes for a fresh copy): [{ id, shape, drawn, videos, links, documents, hashes }]. `drawn` is how many pictures the page draws.
export function seedShapes({ db, ask }, { prefix = 'M-', only = null, salt = 0 } = {}) {
  let n = salt * 1000;
  const pic = (w = 320, h = 200) => { const data = png(w, h, n++); return { data, hash: db.putBlob(data, 'image/png') }; };
  const manifest = [];
  for (const s of SHAPES.filter(x => !only || x.key === only)) {
    const id = `${prefix}${s.key}`;
    db.upsertTicket({ id, source: 'test' });
    const attachments = [], hashes = [];
    const add = (name, type, data) => { const hash = db.putBlob(data, type); attachments.push({ hash, name, type }); hashes.push(hash); return hash; };
    if (s.pair) { add('before.png', 'image/png', pic().data); add('after.png', 'image/png', pic().data); }
    else for (let i = 0; i < (s.pictures ?? 0); i++) { const p = pic(s.tall ? 400 : 320, s.tall ? 6000 : 200); hashes.push(p.hash); attachments.push({ hash: p.hash, name: `shot-${i + 1}.png`, type: 'image/png' }); }
    for (let i = 0; i < (s.videos ?? 0); i++) add(`clip-${i + 1}.mp4`, 'video/mp4', Buffer.from('not a real video, only bytes to serve'));
    for (let i = 0; i < (s.documents ?? 0); i++) add('report.md', 'text/markdown', Buffer.from('# Report\n\nWhat was measured.\n'));
    for (let i = 0; i < (s.links ?? 0); i++) { if (s.key === 'html') add('page.html', 'text/html', Buffer.from('<!doctype html><title>Page</title><p>A page.</p>')); else add(`data-${i + 1}.bin`, 'application/octet-stream', Buffer.from([1, 2, 3, 4])); }
    const choices = ['Blue', 'Green', 'Red', 'Grey'].map((label, i) => {
      const c = { label, description: `The ${label.toLowerCase()} way.` };
      if (i < (s.optionPictures ?? 0)) { const p = pic(); hashes.push(p.hash); c.images = [{ label: `${label} look`, image: p.hash }]; }
      return c;
    });
    ask(db, id, { text: s.long ? `${id} ${LONG}` : `Which colour for ${s.text.toLowerCase()} (${id})?`, choices, need, suggestion: 'Blue', evidence: ['a media case'], attachments, ...(s.multi ? { multi: true } : {}) });
    const drawn = s.pair ? 2 : s.optionPictures ? s.optionPictures : (s.pictures ?? 0);
    manifest.push({ id, shape: s.key, drawn, videos: s.videos ?? 0, links: (s.links ?? 0) + (s.documents ?? 0), hashes });
  }
  return manifest;
}

// The board of the many-questions case: `count` open questions (MQ-1 ...) that hold `pictures` pictures between them.
export function seedMany({ db, ask }, { count = 70, pictures = 100 } = {}) {
  const ids = [];
  for (let i = 1; i <= count; i++) {
    const id = `MQ-${i}`;
    db.upsertTicket({ id, source: 'test' });
    const from = Math.floor(((i - 1) * pictures) / count), to = Math.floor((i * pictures) / count);
    const attachments = [];
    for (let k = from; k < to; k++) attachments.push({ hash: db.putBlob(png(160, 100, 1000 + k), 'image/png'), name: `many-${k + 1}.png`, type: 'image/png' });
    ask(db, id, { text: `Which colour for question ${i}?`, choices: ['Blue', 'Green'], need, suggestion: 'Blue', evidence: ['a media case'], attachments });
    ids.push(id);
  }
  return ids;
}
