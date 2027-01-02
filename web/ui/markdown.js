// The page's one Markdown renderer, for a report a question carries. Pure, text in and markup out. Every piece of the source is
// escaped; the only markup is what is made here, and a link is made only for a http or https address.
import { esc } from './html.js';

const WEB = /^https?:\/\//i;
const link = (url, inner) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${inner}</a>`;

// Code, [words](target) and ![alt](target), <address>, a bare address, **bold**, *italic*, and a backslashed mark.
const SPAN = /(`+)([\s\S]*?)\1|!?\[((?:\\.|[^\[\]\\]|\[[^\[\]]*\])*)\]\(\s*(<[^<>\n]*>|(?:[^()\s]|\([^()\s]*\))*)(?:\s+"[^"\n]*")?\s*\)|<(https?:\/\/[^<>\s]+)>|(https?:\/\/[^\s<>()\[\]`*]*[^\s<>()\[\]`*.,;:!?'"_])|\*\*(?=\S)([\s\S]*?\S)\*\*|\*(?=[^\s*])([^*\n]*?[^\s*])\*|\\([\\`*_{}\[\]()#+\-.!|<>])/gi;

function inline(text, linked = false) {
  let out = '', from = 0;
  for (const m of text.matchAll(SPAN)) {
    const [all, , code, words, target, auto, bare, bold, italic, mark] = m;
    out += esc(text.slice(from, m.index));
    from = m.index + all.length;
    if (code !== undefined) out += `<code>${esc(code.trim())}</code>`;
    else if (words !== undefined) {
      const url = target.replace(/^<|>$/g, ''), inner = inline(words, true) || esc(url);
      out += !linked && WEB.test(url) ? link(url, inner) : inner; // a picture is not loaded: its words stand, linked
    } else if (auto ?? bare) out += linked ? esc(auto ?? bare) : link(auto ?? bare, esc(auto ?? bare));
    else if (bold !== undefined) out += `<strong>${inline(bold, linked)}</strong>`;
    else if (italic !== undefined) out += `<em>${inline(italic, linked)}</em>`;
    else out += esc(mark);
  }
  return out + esc(text.slice(from));
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEAD = /^ {0,3}(#{1,6})\s+(.*?)[\s#]*$/;
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const SEPARATOR = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const cells = line => line.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
const isTable = (lines, i) => lines[i].includes('|') && lines[i + 1]?.includes('-') && SEPARATOR.test(lines[i + 1]);
const starts = (lines, i) => FENCE.test(lines[i]) || HEAD.test(lines[i]) || RULE.test(lines[i]) || ITEM.test(lines[i]) || /^ {0,3}>/.test(lines[i]) || isTable(lines, i);

// A list and the lists inside it, by indent.
function list(lines, i) {
  const [, indent, first] = ITEM.exec(lines[i]);
  const tag = /\d/.test(first) ? 'ol' : 'ul', items = [];
  while (i < lines.length) {
    const m = ITEM.exec(lines[i]);
    if (m && m[1].length > indent.length && items.length) {
      const [html, next] = list(lines, i);
      items[items.length - 1].inner += html; i = next;
    } else if (m && m[1].length === indent.length && /\d/.test(m[2]) === (tag === 'ol')) { items.push({ text: m[3], inner: '' }); i++; }
    else if (!m && items.length && /^\s+\S/.test(lines[i])) { items[items.length - 1].text += ` ${lines[i].trim()}`; i++; }
    else if (!lines[i].trim() && ITEM.exec(lines[i + 1] ?? '')?.[1].length >= indent.length) i++;
    else break;
  }
  return [`<${tag}>${items.map(x => `<li>${inline(x.text)}${x.inner}</li>`).join('')}</${tag}>`, i];
}

function blocks(lines, depth = 0, breaks = false) {
  let out = '';
  for (let i = 0; i < lines.length;) {
    const line = lines[i], fence = FENCE.exec(line), head = HEAD.exec(line);
    if (!line.trim()) i++;
    else if (fence) {
      const body = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) body.push(lines[i]);
      i++;
      out += `<pre><code>${esc(body.join('\n'))}</code></pre>`;
    } else if (head) { const n = Math.min(head[1].length + 1, 6); out += `<h${n}>${inline(head[2])}</h${n}>`; i++; }
    else if (RULE.test(line)) { out += '<hr>'; i++; }
    else if (isTable(lines, i)) {
      const row = (l, tag) => `<tr>${cells(l).map(c => `<${tag}>${inline(c)}</${tag}>`).join('')}</tr>`;
      const rows = [];
      let j = i + 2;
      for (; j < lines.length && lines[j].includes('|') && lines[j].trim(); j++) rows.push(row(lines[j], 'td'));
      out += `<div class="md-t"><table><thead>${row(line, 'th')}</thead><tbody>${rows.join('')}</tbody></table></div>`;
      i = j;
    } else if (/^ {0,3}>/.test(line) && depth < 4) {
      const body = [];
      for (; i < lines.length && /^ {0,3}>/.test(lines[i]); i++) body.push(lines[i].replace(/^ {0,3}> ?/, ''));
      out += `<blockquote>${blocks(body, depth + 1, breaks)}</blockquote>`;
    } else if (ITEM.test(line)) { const [html, next] = list(lines, i); out += html; i = next; }
    else {
      const body = [line.trim()];
      for (i++; i < lines.length && lines[i].trim() && !starts(lines, i); i++) body.push(lines[i].trim());
      out += `<p>${breaks ? body.map(l => inline(l)).join('<br>') : inline(body.join(' '))}</p>`;
    }
  }
  return out;
}

// { breaks: true } keeps a single new line inside a paragraph as a line break; the default joins the lines (reports and files draw as before).
export const markdown = (text, { breaks = false } = {}) => blocks(String(text ?? '').replace(/\r\n?/g, '\n').split('\n'), 0, breaks);
