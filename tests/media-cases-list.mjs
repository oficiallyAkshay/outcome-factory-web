// The one list of question media cases: the shapes of media a question can carry, the cases run on each shape, and the cases that wait
// for another ticket of the line. scripts/media-run.mjs runs every case in Chrome, WebKit and the built Mac app; scripts/media/judge.mjs
// reads the rows against WAITING. Each case has a key, and tests/media-cases-*.test.mjs names that key in square brackets.

export const PLACES = ['chrome', 'webkit', 'mac-app'];

// A shape is one seeded question (ticket id `M-<key>`). Counts are what the page must draw: pictures in the question and in options,
// videos, and links (a document, an HTML page or another file is a link, never a picture).
export const SHAPES = [
  { key: 'none', text: 'No media', pictures: 0 },
  { key: 'one', text: 'One picture', pictures: 1 },
  { key: 'four', text: 'Four pictures', pictures: 4 },
  { key: 'eight', text: 'Eight pictures', pictures: 8 },
  { key: 'tall', text: 'One very tall picture', pictures: 1, tall: true },
  { key: 'pair', text: 'A before and after pair', pictures: 2, pair: true },
  { key: 'options', text: 'Pictures in options', optionPictures: 4 },
  { key: 'video', text: 'A video', videos: 1 },
  { key: 'html', text: 'An HTML page', links: 1 },
  { key: 'doc', text: 'A document', documents: 1 },
  { key: 'file', text: 'Another file', links: 1 },
  { key: 'mixed', text: 'All of them mixed', pictures: 2, optionPictures: 3, videos: 1, links: 2, documents: 1 },
  { key: 'multi', text: 'Pick several', pictures: 2, optionPictures: 3, multi: true },
  { key: 'long', text: 'Long text', pictures: 1, long: true },
];

// The cases, each run on the shapes it names (`on`: a list of shape keys, or 'all'). `places` defaults to every place.
export const CASES = [
  ['loaded-before-click', 'A listed question opened after 5 seconds shows every picture in its first frame and asks for no file after the click', ['four', 'eight', 'mixed', 'options']],
  ['opened-at-once', 'A question opened the moment it lands shows a placeholder for each item in its first frame', ['four', 'eight', 'tall', 'pair', 'options', 'video', 'mixed']],
  ['lands-while-open', 'A new question arrives while another is read: its files load and the open one does not move', ['four']],
  ['slow-engine', 'Each file takes 3 seconds: placeholders stay, options can be picked and sent, nothing moves', ['four', 'options', 'mixed']],
  ['engine-away', 'The engine stops during the loads and returns: every picture shows with no click', ['four', 'eight']],
  ['file-missing', 'A missing file says so in its place, with Try again', ['one', 'options']],
  ['options-in-reach', 'Every option is full height and can be brought into view at 1440 x 900, 1280 x 720 and narrow width', ['options', 'mixed', 'multi', 'long']],
  ['one-scroll', 'Only one part of the question scrolls', ['four', 'tall', 'options', 'mixed', 'long']],
  ['second-open', 'The same question opened again, and after a restart of the app, asks the engine for no file', ['four', 'options']],
  ['many-questions', '70 open questions with 100 pictures: the page\'s own reads are at most 10 percent slower', ['none']],
  ['answered-while-loading', 'An answer sent during the loads goes out and the loads stop', ['four', 'options']],
  ['next-and-back', 'Moving through 10 questions fast shows each one its own pictures and never another\'s', ['four']],
];

export function buildMediaCases() {
  const rows = [];
  for (const [key, text, on] of CASES) for (const shape of on) for (const place of PLACES) rows.push({ key: `${key}.${shape}`, case: key, shape, text, place });
  return rows;
}

// Cases that wait for another ticket of the line: { key: '<case>.<shape>', places?: [...], ticket: '<open ticket id>', why }.
// A case here that passes in a place turns the run red (the entry is stale), and a case not here that fails turns it red. The ticket that
// fixes a case takes it off this list. Each entry names an open ticket of the line.
// The first run of the cases found these in the app. Each names the line that holds the fixes (the repository is public, so a board ticket id cannot stand here); the ticket that fixes a case takes it off.
export const WAITING = [
  { key: 'loaded-before-click.four', ticket: 'questions-read-and', why: 'the pictures are not loaded before the click' },
  { key: 'loaded-before-click.eight', ticket: 'questions-read-and', why: 'the pictures are not loaded before the click' },
  { key: 'loaded-before-click.mixed', ticket: 'questions-read-and', why: 'the pictures are not loaded before the click' },
  { key: 'loaded-before-click.options', ticket: 'questions-read-and', why: 'the pictures are not loaded before the click' },
  { key: 'opened-at-once.four', ticket: 'questions-read-and', why: 'an item has no reserved place in the first frame' },
  { key: 'opened-at-once.eight', ticket: 'questions-read-and', why: 'an item has no reserved place in the first frame' },
  { key: 'opened-at-once.tall', ticket: 'questions-read-and', why: 'an item has no reserved place in the first frame' },
  { key: 'opened-at-once.pair', ticket: 'questions-read-and', why: 'an item has no reserved place in the first frame' },
  { key: 'opened-at-once.options', ticket: 'questions-read-and', why: 'an item has no reserved place in the first frame' },
  { key: 'opened-at-once.video', ticket: 'questions-read-and', why: 'an item has no reserved place in the first frame' },
  { key: 'opened-at-once.mixed', ticket: 'questions-read-and', why: 'an item has no reserved place in the first frame' },
  { key: 'lands-while-open.four', ticket: 'questions-read-and', why: 'the files of a question that lands are not loaded' },
  { key: 'slow-engine.options', ticket: 'questions-read-and', why: 'an item has no reserved place while files are slow' },
  { key: 'slow-engine.mixed', ticket: 'questions-read-and', why: 'an item has no reserved place while files are slow' },
  { key: 'engine-away.four', ticket: 'questions-read-and', why: 'a picture whose load failed is not tried again' },
  { key: 'engine-away.eight', ticket: 'questions-read-and', why: 'a picture whose load failed is not tried again' },
  { key: 'file-missing.one', ticket: 'questions-read-and', why: 'a missing file does not say so, with Try again' },
  { key: 'file-missing.options', ticket: 'questions-read-and', why: 'a missing file does not say so, with Try again' },
  { key: 'second-open.options', ticket: 'questions-read-and', why: 'a picture in an option is lazy and never loads without a scroll' },
  { key: 'many-questions.none', places: ['mac-app'], ticket: 'questions-read-and', why: 'the Mac app reads slower while pictures load' },
];
