// Tracker text as a person reads it: the one place a Markdown link becomes words. Pure, text in and text out, never markup
// (the views escape it: ui/html.js prose).

// The one test for a web address: only http and https open; javascript:, file: and the like never do.
export const isWebUrl = url => /^https?:\/\//i.test(String(url ?? ''));

// A bare web address as short words: an issue's id, a pull request's number, else the host and the last part of the path.
export const shortUrl = url => {
  const [host = '', ...path] = String(url).replace(/^https?:\/\//i, '').split(/[?#]/)[0].split('/').filter(Boolean);
  const issue = path[path.indexOf('issue') + 1];
  if (path.includes('issue') && /^[A-Z][A-Z0-9]*-\d+$/i.test(issue ?? '')) return issue.toUpperCase();
  if (['pull', 'issues'].includes(path.at(-2)) && /^\d+$/.test(path.at(-1))) return `#${path.at(-1)}`;
  return path.length ? `${host}${path.length > 1 ? '/…' : ''}/${path.at(-1)}` : host;
};

// [words](target) and [words](<target>) read as their words; <https://…>, and words that are only the address, read as the short
// address. The target may hold one level of round brackets. An image (![…](…)) is left for the caller.
const LINK = /(?<!!)\[((?:\\.|[^\[\]\\])+)\]\(\s*(?:<[^<>\n]*>|(?:[^()\s]|\([^()\s]*\))*)(?:\s+"[^"\n]*")?\s*\)/g;
const AUTO = /<(https?:\/\/[^<>\s]+)>/gi;
const BARE = /^https?:\/\/\S+$/i;
// A Done-when line's key ("[you-approve-one]" at the line's end, which Linear stores as "\[you-approve-one\]") ties tickets to
// the line for the engine; a person never reads it. Markdown's backslash escapes read as the mark itself.
const KEYS = /(?:[ \t]*\\?\[[a-z0-9][a-z0-9-]*[a-z0-9]\\?\])+[ \t]*$/gm;
const ESCAPED = /\\([\\`*_{}\[\]()#+\-.!<>|~])/g;
export const unlink = text => String(text ?? '')
  .replace(KEYS, '')
  .replace(LINK, (_, words) => (BARE.test(words) ? shortUrl(words) : words))
  .replace(AUTO, (_, url) => shortUrl(url))
  .replace(ESCAPED, '$1');

// Ids in natural order (OF-9 before OF-10). One shared collator: `localeCompare` with options builds a new collator on every call,
// which made one sort of a few thousand tickets the slowest step of drawing a page.
const NATURAL = new Intl.Collator(undefined, { numeric: true });
export const natural = (a, b) => NATURAL.compare(String(a), String(b));
