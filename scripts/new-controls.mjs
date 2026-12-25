#!/usr/bin/env node
// A fix adds no control. This lists the controls of the base and of the pull request (whole files, not changed lines),
// compares the two lists, and fails a pull request of kind fix that adds one, unless it says why with one line
// "No new control: <why>". A feature that adds a control and says "No note:" passes, and the log names the control and the reason.
//
// A control is one (type, action, file):
//   act     a data-act value, or the first argument of a local button helper such as btn('previewstart', ...)
//   data    another data-* marker on a button, link, summary or field that has no data-act (data-open-page)
//   plain   a button, link, summary or field with neither: told apart by its tag, id, classes and address
//   role    an element that says role="button", "menuitem" or "tab" with neither marker
//   menu    a #selector( of a Swift file in mac/: a menu item or a button's action
// A dynamic part of a value (${...}) reads as *. A control is new when its (type, action, file) is not in the base: a new
// action, or a known action in a file that did not have it. A control that only moved inside its file, or changed its label,
// is not new, because neither is part of the triple.
// Misses, said plainly: a control made with createElement or setAttribute, an unmarked control whose tag, id, classes and
// address equal another in the same file, and a control that moved to another file (that one counts as new).
// Usage (the gate check, from the base's copy): BASE_DIR=base HEAD_DIR=. PR_BODY="<body>" node base/scripts/new-controls.mjs
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { kindOf } from './pr-kind.mjs';

const INTERACTIVE = new Set(['button', 'a', 'summary', 'input', 'select', 'textarea']);
const ROLES = new Set(['button', 'menuitem', 'tab', 'link', 'switch', 'checkbox']);

// End of a ${...} that starts at i (the "$"); strings and nested templates inside are skipped.
function skipTemplate(s, i) {
  let depth = 0;
  for (let k = i + 1; k < s.length; k++) {
    const c = s[k];
    if (c === '{') depth++;
    else if (c === '}') { if (--depth === 0) return k + 1; }
    else if (c === "'" || c === '"') { k = skipString(s, k) - 1; }
    else if (c === '`') { k = skipBacktick(s, k) - 1; }
  }
  return s.length;
}
function skipString(s, i) {
  for (let k = i + 1; k < s.length; k++) { if (s[k] === '\\') k++; else if (s[k] === s[i] || s[k] === '\n') return k + 1; }
  return s.length;
}
function skipBacktick(s, i) {
  for (let k = i + 1; k < s.length; k++) {
    if (s[k] === '\\') k++;
    else if (s[k] === '`') return k + 1;
    else if (s[k] === '$' && s[k + 1] === '{') k = skipTemplate(s, k) - 1;
  }
  return s.length;
}

// The text of one tag after its name, up to its ">", with each ${...} turned into *; or null when no tag ends within reach.
function tagBody(s, i) {
  let out = '', quote = '';
  for (let k = i; k < s.length && k - i < 3000; k++) {
    const c = s[k];
    if (c === '$' && s[k + 1] === '{') { const e = skipTemplate(s, k); out += '*'; k = e - 1; continue; }
    if (quote) { if (c === quote) quote = ''; out += c; continue; }
    if (c === '"' || c === "'") { quote = c; out += c; continue; }
    if (c === '>') return out;
    if (c === '<' || c === '`') return null;
    out += c;
  }
  return null;
}

function attrsOf(body) {
  const attrs = new Map();
  for (const m of body.matchAll(/([a-zA-Z_][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    if (!attrs.has(m[1].toLowerCase())) attrs.set(m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

// A value with spoken words in it (data-act="say:Ask more") keeps its name and drops the words: the words are a label.
const clean = v => String(v).replace(/\*+/g, '*').trim().replace(/:[^:]*\s[^:]*$/, ':*');

// Every control of one source text, as sorted unique "type:action" strings.
export function controlsOfSource(text, file = '') {
  const found = new Set();
  const add = (type, action) => { if (action && action !== '*') found.add(`${type}:${action}`); };
  if (/\.swift$/.test(file)) {
    for (const m of text.matchAll(/#selector\(\s*([A-Za-z_][\w.]*)/g)) add('menu', m[1]);
    return [...found].sort();
  }
  for (const m of text.matchAll(/<([a-zA-Z][\w-]*)/g)) {
    const tag = m[1].toLowerCase();
    const body = tagBody(text, m.index + m[0].length);
    if (body === null) continue;
    const a = attrsOf(body);
    const act = a.has('data-act') ? clean(a.get('data-act')) : '';
    if (act) { add('act', act); continue; }
    const role = clean(a.get('role') ?? '').toLowerCase();
    const interactive = INTERACTIVE.has(tag) || ROLES.has(role);
    if (!interactive) continue;
    if (tag === 'input' && !/^(button|submit|checkbox|radio|range|file)$/i.test(clean(a.get('type') ?? ''))) continue;
    if (tag === 'a' && !a.has('href') && !a.has('data-open-page')) continue;
    let markers = [...a].filter(([k]) => k.startsWith('data-'));
    // A bare marker (data-open-page) names the control; a data-* with a value beside it only says which item it is for.
    if (markers.some(([, v]) => v === '')) markers = markers.filter(([, v]) => v === '');
    if (markers.length) {
      for (const [k, v] of markers) { const c = clean(v); add('data', c && c !== '*' ? `${k}=${c}` : k); }
      continue;
    }
    const id = clean(a.get('id') ?? '');
    const cls = clean(a.get('class') ?? '').split(/\s+/).filter(x => x && x !== '*').sort().join('.');
    const href = a.has('href') ? ` href=${clean(a.get('href')).replace(/^(https?:\/\/[^/]*).*$/, '$1')}` : '';
    add(ROLES.has(role) && !INTERACTIVE.has(tag) ? 'role' : 'plain', `${tag}${id ? `#${id}` : ''}${cls ? `.${cls}` : ''}${role ? `[${role}]` : ''}${href}`);
  }
  // A local button helper: btn('previewstart', 'Start preview'), the action is its first argument.
  for (const m of text.matchAll(/(?<![\w.$])\w*[bB]tn\(\s*(['"`])([^'"`]+)\1/g)) add('act', clean(m[2].replace(/\$\{[^}]*\}/g, '*')));
  return [...found].sort();
}

const SKIP = /(^|\/)(vendor|fixtures|tests|node_modules|\.git)(\/|$)/;
const SOURCE = /^(web\/.*\.(js|html)|mac\/[^/]*\.swift|mac\/onboarding\/.*\.(html|js))$/;

// { "web/views/a.js": ["act:go", ...] } for every source file under a folder.
export function controlsOfDir(dir) {
  const out = {};
  const walk = d => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      const rel = relative(dir, p).split('\\').join('/');
      if (SKIP.test(rel)) continue;
      if (statSync(p).isDirectory()) walk(p);
      else if (SOURCE.test(rel)) { const c = controlsOfSource(readFileSync(p, 'utf8'), rel); if (c.length) out[rel] = c; }
    }
  };
  for (const top of ['web', 'mac']) { try { walk(join(dir, top)); } catch { /* no such folder */ } }
  return out;
}

// The controls of `after` that `before` lacks: [{ file, control, known }], known = the action exists in another file.
export function newControls(before, after) {
  const have = new Set(), actions = new Set();
  for (const [f, list] of Object.entries(before ?? {})) for (const c of list) { have.add(`${f}\t${c}`); actions.add(c); }
  const out = [];
  for (const f of Object.keys(after ?? {}).sort()) for (const c of after[f]) if (!have.has(`${f}\t${c}`)) out.push({ file: f, control: c, known: actions.has(c) });
  return out;
}

const strip = body => String(body ?? '').replace(/<!--[\s\S]*?-->/g, '');
// The reason of "No new control: <why>" outside any HTML comment, or null; an empty or placeholder reason is none.
export function noNewControlReason(body) {
  const m = strip(body).match(/^[ \t]*No new control:[ \t]*(\S.*?)[ \t]*\r?$/im);
  if (!m || /^<[^>]*>$/.test(m[1]) || /^(none|n\/a|-+|\.+)$/i.test(m[1])) return null;
  return m[1];
}
export function noNoteReason(body) {
  const m = strip(body).match(/^[ \t]*No note:[ \t]*(\S.*?)[ \t]*\r?$/im);
  return m ? m[1] : null;
}

// The verdict for one pull request: { refused, newControls, message }.
export function judge({ kind, body = '', before, after }) {
  const added = newControls(before, after);
  const list = added.map(n => `${n.control} in ${n.file}${n.known ? ' (a known action, new in this file)' : ''}`);
  if (!added.length) return { refused: false, newControls: [], message: 'no new control' };
  if (kind === 'feature') {
    const why = noNoteReason(body);
    return { refused: false, newControls: added, message: `new controls in a feature${why ? ` (No note: ${why})` : ''}:\n  ${list.join('\n  ')}` };
  }
  const why = noNewControlReason(body);
  if (why) return { refused: false, newControls: added, message: `new controls kept as a fix (No new control: ${why}):\n  ${list.join('\n  ')}` };
  return {
    refused: true, newControls: added,
    message: `This pull request is marked "Kind: fix" but adds a control:\n  ${list.join('\n  ')}\nEither mark it "Kind: feature" and give its note, or keep it a fix and add one line "No new control: <why>" (an empty reason does not pass).`,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const body = process.env.PR_BODY ?? '';
  const v = judge({ kind: kindOf(body) ?? 'fix', body, before: controlsOfDir(process.env.BASE_DIR || 'base'), after: controlsOfDir(process.env.HEAD_DIR || '.') });
  (v.refused ? console.error : console.log)(v.message);
  process.exit(v.refused ? 1 : 0);
}
