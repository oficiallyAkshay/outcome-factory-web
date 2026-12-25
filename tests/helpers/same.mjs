// An exact compare for large page values (a whole card's HTML, a page's rows) whose failure message is bounded.
// node:assert builds a line diff whose time and memory grow with the square of the printed lines, synchronously, so a
// failing assert on a large value can run for many minutes and the test timeout cannot stop it. same() compares exactly
// and, on a mismatch, prints only the first difference with a little context on each side: linear in the value's size.
import { AssertionError } from 'node:assert';
import { isDeepStrictEqual, inspect } from 'node:util';

const CTX = 120; // characters shown on each side of the first difference
// A value as text: a string as is, a list of strings one per line, anything else inspected with fixed limits.
const text = v => typeof v === 'string' ? v
  : Array.isArray(v) && v.every(x => typeof x === 'string') ? v.join('\n')
  : inspect(v, { depth: 4, maxArrayLength: 200, maxStringLength: 2000, breakLength: Infinity });
const cut = (s, at) => `${at > CTX ? '…' : ''}${s.slice(Math.max(0, at - CTX), at + CTX)}${at + CTX < s.length ? '…' : ''}`;

export function same(actual, expected, message) {
  if (isDeepStrictEqual(actual, expected)) return;
  const a = text(actual), e = text(expected);
  let at = 0;
  while (at < a.length && at < e.length && a[at] === e[at]) at++;
  const line = a.slice(0, at).split('\n').length;
  const head = message ? `${message}\n` : '';
  const why = a === e ? 'they print the same but differ in type or a hidden part' : `first difference at character ${at}, line ${line}`;
  throw new AssertionError({
    message: `${head}Expected values to be the same: ${why} (actual ${a.length} characters, expected ${e.length})\n+ actual   ${JSON.stringify(cut(a, at))}\n- expected ${JSON.stringify(cut(e, at))}`,
    operator: 'same',
    stackStartFn: same,
  });
}
