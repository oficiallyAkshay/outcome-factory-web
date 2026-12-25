// The DOM harness itself (tests/helpers/dom.mjs), then web/keep.js run against real parsed HTML.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDom, NodeFilter } from './helpers/dom.mjs';
import { stash, keepIf, askKey } from '../web/keep.js';

const SVG = 'http://www.w3.org/2000/svg';

// ---- parsing and serialising ----
test('innerHTML parses attributes, void elements, entities, comments and raw text', () => {
  const { document: d } = makeDom('<div id=root></div>');
  const root = d.getElementById('root');
  root.innerHTML = '<p class="a b" data-x=\'1\' hidden title=a&amp;b>Tom &amp; Jerry &lt;3 &#65;&#x42; &nbsp;|</p><br><input value="v"><!--c--><script>if (a < b && c) {}</script>';
  const p = root.firstElementChild;
  assert.equal(p.localName, 'p'); assert.equal(p.className, 'a b'); assert.equal(p.dataset.x, '1');
  assert.equal(p.hasAttribute('hidden'), true); assert.equal(p.getAttribute('title'), 'a&b');
  assert.equal(p.textContent, 'Tom & Jerry <3 AB  |');
  assert.deepEqual(root.children.map(c => c.tagName), ['P', 'BR', 'INPUT', 'SCRIPT']);
  assert.equal(root.children[1].firstChild, null);
  assert.equal(root.childNodes[3].nodeType, 8);
  assert.equal(root.querySelector('script').textContent, 'if (a < b && c) {}');
  assert.equal(root.querySelector('input').value, 'v');
});

test('innerHTML reads back what was set, escaped like a browser', () => {
  const { document: d } = makeDom('<div id=r></div>');
  const r = d.getElementById('r');
  r.innerHTML = '<a href="x?a=1&amp;b=2" class=k>1 &lt; 2 &amp; 3</a><img src=i.png><b></b>';
  assert.equal(r.innerHTML, '<a href="x?a=1&amp;b=2" class="k">1 &lt; 2 &amp; 3</a><img src="i.png"><b></b>');
  assert.equal(r.firstChild.outerHTML, '<a href="x?a=1&amp;b=2" class="k">1 &lt; 2 &amp; 3</a>');
});

test('the parser closes p, li, option and table cells the way HTML does', () => {
  const { document: d } = makeDom('<div id=r></div>');
  const r = d.getElementById('r');
  r.innerHTML = '<p>a<div>b</div><ul><li>1<li>2<ul><li>2a</ul><li>3</ul><select><option>x<option>y</select>';
  assert.equal(r.innerHTML, '<p>a</p><div>b</div><ul><li>1</li><li>2<ul><li>2a</li></ul></li><li>3</li></ul><select><option>x</option><option>y</option></select>');
  r.innerHTML = '<table><tr><td>1<td>2<tr><td>3</table>';
  assert.equal(r.querySelectorAll('tr').length, 2); assert.equal(r.querySelectorAll('tr > td').length, 3);
});

test('a stray end tag is ignored and an unclosed tag is closed at the end', () => {
  const { document: d } = makeDom('<div id=r></div>');
  const r = d.getElementById('r');
  r.innerHTML = '</span><div><b>x</i>y';
  assert.equal(r.innerHTML, '<div><b>xy</b></div>');
});

test('textarea and title keep their text raw but decode entities', () => {
  const { document: d } = makeDom('<div id=r></div>');
  const r = d.getElementById('r');
  r.innerHTML = '<textarea>a <b> &amp; c</textarea><span>after</span>';
  assert.equal(r.querySelector('textarea').value, 'a <b> & c');
  assert.equal(r.querySelector('textarea + span').textContent, 'after');
});

test('svg keeps its namespace, case and self-closing tags', () => {
  const { document: d } = makeDom('<div id=r></div>');
  const r = d.getElementById('r');
  r.innerHTML = '<svg viewBox="0 0 10 10"><path d="M0 0" data-a="1"/><g><circle r="2"/></g><foreignObject><div>h</div></foreignObject></svg><span>x</span>';
  const svg = r.firstElementChild;
  assert.equal(svg.namespaceURI, SVG); assert.equal(svg.getAttribute('viewBox'), '0 0 10 10'); assert.equal(svg.tagName, 'svg');
  assert.equal(svg.children[0].localName, 'path'); assert.equal(svg.children[1].localName, 'g');
  assert.equal(svg.querySelector('g > circle').namespaceURI, SVG);
  assert.equal(svg.querySelector('foreignObject > div').namespaceURI, 'http://www.w3.org/1999/xhtml');
  assert.equal(r.lastElementChild.localName, 'span');
  assert.equal(r.querySelectorAll('path[data-a]').length, 1);
  const c = d.createElementNS(SVG, 'clipPath'); assert.equal(c.tagName, 'clipPath');
});

test('template content is a separate fragment that the page can walk and clone', () => {
  const { document: d } = makeDom('<div id=r></div>');
  const r = d.getElementById('r');
  r.innerHTML = '<template id=t><li class=x>one</li><li>two</li></template>';
  const t = d.getElementById('t');
  assert.equal(t.childNodes.length, 0); assert.equal(t.content.children.length, 2);
  assert.equal(r.querySelector('li'), null);
  assert.equal(t.innerHTML, '<li class="x">one</li><li>two</li>');
  const copy = t.content.cloneNode(true); r.append(copy);
  assert.equal(r.querySelectorAll('li').length, 2); assert.equal(t.content.children.length, 2);
  t.innerHTML = '<b>n</b>'; assert.equal(t.content.firstElementChild.localName, 'b');
});

test('makeDom takes a fragment or a whole document', () => {
  const a = makeDom('<p>x</p>').document;
  assert.equal(a.body.firstElementChild.localName, 'p'); assert.ok(a.head); assert.equal(a.documentElement.localName, 'html');
  const b = makeDom('<!doctype html><html><head><title>T</title></head><body class=k><main></main></body></html>').document;
  assert.equal(b.title, 'T'); assert.equal(b.body.className, 'k'); assert.ok(b.querySelector('body > main'));
  const c = makeDom().document; assert.equal(c.body.childNodes.length, 0);
});

// ---- element properties ----
test('textContent, className, classList, dataset, attributes, hidden', () => {
  const { document: d } = makeDom('<div id=r><i>a</i><b>b</b></div>');
  const r = d.getElementById('r');
  assert.equal(r.textContent, 'ab');
  r.textContent = 'x<y'; assert.equal(r.innerHTML, 'x&lt;y'); assert.equal(r.children.length, 0);
  r.textContent = ''; assert.equal(r.childNodes.length, 0);
  r.className = 'a b'; r.classList.add('c', 'a'); assert.equal(r.className, 'a b c');
  r.classList.remove('b'); assert.equal(r.className, 'a c');
  assert.equal(r.classList.toggle('z'), true); assert.equal(r.classList.toggle('z'), false); assert.equal(r.classList.toggle('q', false), false);
  assert.equal(r.classList.contains('c'), true); assert.deepEqual([...r.classList], ['a', 'c']);
  r.dataset.fooBar = '1'; assert.equal(r.getAttribute('data-foo-bar'), '1'); assert.equal(r.dataset.fooBar, '1');
  assert.deepEqual(Object.keys(r.dataset), ['fooBar']); assert.equal(r.dataset.nope, undefined); assert.equal('fooBar' in r.dataset, true);
  delete r.dataset.fooBar; assert.equal(r.hasAttribute('data-foo-bar'), false);
  r.setAttribute('aria-label', 5); assert.equal(r.getAttribute('aria-label'), '5'); assert.equal(r.getAttribute('missing'), null);
  assert.deepEqual(r.attributes.map(a => [a.name, a.value]), [['id', 'r'], ['class', 'a c'], ['aria-label', '5']]);
  assert.equal(r.hidden, false); r.hidden = true; assert.equal(r.hasAttribute('hidden'), true); r.hidden = false; assert.equal(r.hasAttribute('hidden'), false);
  assert.equal(r.toggleAttribute('open'), true); assert.equal(r.toggleAttribute('open'), false);
  assert.equal(r.getAttribute('ID'), 'r');
});

test('style.setProperty / removeProperty stay in step with the style attribute', () => {
  const { document: d } = makeDom('<div id=r style="color: red; --w: 5px"></div>');
  const r = d.getElementById('r');
  assert.equal(r.style.color, 'red'); assert.equal(r.style.getPropertyValue('--w'), '5px');
  r.style.setProperty('--x', '10px'); r.style.setProperty('margin-top', '2px');
  assert.equal(r.style.marginTop, '2px'); assert.equal(r.getAttribute('style'), 'color: red; --w: 5px; --x: 10px; margin-top: 2px;');
  assert.equal(r.style.removeProperty('--x'), '10px'); assert.equal(r.style.getPropertyValue('--x'), '');
  r.style.display = 'none'; assert.equal(r.style.getPropertyValue('display'), 'none');
  r.setAttribute('style', 'width: 1px'); assert.equal(r.style.color, ''); assert.equal(r.style.width, '1px');
  r.style.setProperty('width', ''); assert.equal(r.style.length, 0);
});

test('tree navigation and mutation methods', () => {
  const { document: d } = makeDom('<div id=r><a></a><b></b></div>');
  const r = d.getElementById('r'), [a, b] = r.children;
  assert.equal(r.firstElementChild, a); assert.equal(r.lastElementChild, b); assert.equal(a.nextElementSibling, b); assert.equal(b.previousSibling, a);
  assert.equal(a.parentElement, r); assert.equal(r.contains(b), true); assert.equal(a.contains(b), false); assert.equal(r.contains(r), true);
  const c = d.createElement('i'); a.after(c, 'txt'); assert.equal(r.innerHTML, '<a></a><i></i>txt<b></b>');
  b.before(d.createElement('u')); assert.equal(r.children.map(x => x.localName).join(), 'a,i,u,b');
  c.replaceWith('S', d.createElement('em')); assert.equal(r.innerHTML, '<a></a>S<em></em>txt<u></u><b></b>');
  a.remove(); assert.equal(a.parentNode, null); assert.equal(a.isConnected, false); assert.equal(r.isConnected, true);
  r.replaceChildren(b, 'z'); assert.equal(r.innerHTML, '<b></b>z');
  r.prepend(d.createElement('h1')); r.insertAdjacentHTML('beforeend', '<p>e</p>'); r.insertAdjacentHTML('afterbegin', '<q></q>');
  b.insertAdjacentHTML('afterend', '<s></s>'); b.insertAdjacentHTML('beforebegin', '<x></x>');
  assert.equal(r.innerHTML, '<q></q><h1></h1><x></x><b></b><s></s>z<p>e</p>');
  const frag = d.createDocumentFragment(); frag.append(d.createElement('f1'), d.createElement('f2')); r.append(frag);
  assert.equal(frag.childNodes.length, 0); assert.equal(r.lastElementChild.localName, 'f2');
  const cl = r.cloneNode(true); assert.equal(cl.innerHTML, r.innerHTML); assert.notEqual(cl.firstChild, r.firstChild); assert.equal(cl.parentNode, null);
  assert.throws(() => r.firstChild.append(r), { name: 'HierarchyRequestError' });
  assert.throws(() => r.removeChild(d.createElement('x')), { name: 'NotFoundError' });
});

test('getBoundingClientRect gives zeros and scroll offsets can be set', () => {
  const { document: d } = makeDom('<div id=r></div>');
  const r = d.getElementById('r'), b = r.getBoundingClientRect();
  assert.deepEqual([b.x, b.y, b.top, b.left, b.right, b.bottom, b.width, b.height], [0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(r.scrollTop, 0); r.scrollTop = 40; assert.equal(r.scrollTop, 40); assert.equal(r.offsetWidth, 0);
});

// ---- selectors ----
const SEL = `<div id=app class="shell wide"><section class=pane data-act="open" data-ticket="OSS-1"><h2 class=t>Title</h2>
  <form data-act="answer"><input name=a value=x><textarea>t</textarea><button type=submit data-act="go:1">Go</button></form>
  <ul><li class=on>1</li><li>2</li><li class="on last">3</li></ul><a href="#/x" data-ticket="T">x</a><a href="http://y" class=out>y</a></section>
  <svg><path data-a="1"/></svg><span role="menuitem" data-lane="a-b">m</span><details class=tpick open></details></div>`;
test('selectors the page uses', () => {
  const { document: d } = makeDom(SEL);
  const q = s => d.querySelectorAll(s).length;
  assert.equal(q('div'), 1); assert.equal(q('#app'), 1); assert.equal(q('.on'), 2); assert.equal(q('li.on.last'), 1); assert.equal(q('.shell.wide'), 1); assert.equal(q('.shell.nope'), 0);
  assert.equal(q('[data-act]'), 3); assert.equal(q('[data-act="answer"]'), 1); assert.equal(q('form[data-act=answer] input'), 1); assert.equal(q('[data-act^="go:"]'), 1);
  assert.equal(q('[data-act$=":1"]'), 1); assert.equal(q('[data-lane*="-"]'), 1); assert.equal(q('a[href^="#/"]'), 1); assert.equal(q('a[href^="#/"]:not([data-ticket])'), 0);
  assert.equal(q('a:not(.out)'), 1); assert.equal(q('li:not(.on)'), 1); assert.equal(q('.pane > ul > li'), 3); assert.equal(q('.pane > li'), 0); assert.equal(q('.pane li'), 3);
  assert.equal(q('.pane > h2.t, svg path'), 2); assert.equal(q('[role="menuitem"]'), 1); assert.equal(q('details.tpick[open]'), 1); assert.equal(q('path[data-a]'), 1);
  assert.equal(q('input, textarea, select'), 2); assert.equal(q('h2 + form'), 1); assert.equal(q('h2 ~ ul'), 1); assert.equal(q('li:first-child'), 1); assert.equal(q('li:nth-child(2n+1)'), 2);
  assert.equal(q('*'), d.querySelectorAll('*').length); assert.equal(q('[data-ticket]:not(section)'), 1);
  assert.deepEqual(d.querySelectorAll('li').map(x => x.textContent), ['1', '2', '3']);
  assert.equal(d.querySelector('nothing'), null);
  assert.equal(d.querySelector('.pane').querySelectorAll('.pane').length, 0, 'querySelectorAll excludes the element itself');
});
test('closest and matches', () => {
  const { document: d } = makeDom(SEL);
  const li = d.querySelector('li.last'), go = d.querySelector('button');
  assert.equal(li.closest('.pane').localName, 'section'); assert.equal(li.closest('li'), li); assert.equal(li.closest('.nope'), null);
  assert.equal(go.closest('[data-act]'), go); assert.equal(go.closest('form[data-act="answer"]').localName, 'form'); assert.equal(go.closest('.gn'), null);
  assert.equal(go.closest('a, button'), go); assert.equal(li.closest('.pane, .shell').className, 'pane');
  assert.equal(li.matches('ul > li.on'), true); assert.equal(li.matches('.on:not(.last)'), false); assert.equal(li.matches('tr[data-ticket], li'), true);
  assert.equal(d.querySelector('.pane').matches('section[data-ticket]'), true);
  assert.equal(d.querySelector('[data-lane]').closest('[data-lane]').dataset.lane, 'a-b');
});
test('a selector the harness cannot honour throws rather than matching nothing', () => {
  const { document: d } = makeDom('<p></p>');
  for (const s of [':has(a)', 'a:unknown', 'p::before', '', 'p >']) assert.throws(() => d.querySelector(s), { name: 'SyntaxError' }, s);
});
test(':hover follows setHover and :focus follows focus()', () => {
  const dom = makeDom('<div class=oc-pop><b id=in></b></div><input id=i>');
  const { document: d } = dom;
  assert.equal(d.querySelector('.oc-pop:hover'), null);
  dom.setHover(d.getElementById('in')); assert.ok(d.querySelector('.oc-pop:hover'));
  d.getElementById('i').focus(); assert.equal(d.querySelector(':focus').id, 'i');
});

// ---- tree walker ----
test('createTreeWalker over text nodes', () => {
  const { document: d } = makeDom('<div id=r>a<b>b<i>c</i></b><!--x-->d<script>no</script></div>');
  const r = d.getElementById('r');
  const w = d.createTreeWalker(r, NodeFilter.SHOW_TEXT), got = [];
  for (let n = w.nextNode(); n; n = w.nextNode()) got.push(n.data);
  assert.deepEqual(got, ['a', 'b', 'c', 'd', 'no']);
  const rej = d.createTreeWalker(r, NodeFilter.SHOW_ALL, n => (n.nodeType === 1 && n.localName === 'b' ? NodeFilter.FILTER_REJECT : n.nodeType === 3 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP));
  const got2 = []; for (let n = rej.nextNode(); n; n = rej.nextNode()) got2.push(n.data);
  assert.deepEqual(got2, ['a', 'd', 'no']);
  const w2 = d.createTreeWalker(r, 4); w2.nextNode(); w2.nextNode(); assert.equal(w2.currentNode.data, 'b'); assert.equal(w2.previousNode().data, 'a');
  const el = d.createTreeWalker(r, NodeFilter.SHOW_ELEMENT, { acceptNode: n => (n.localName === 'i' ? 1 : 3) }); assert.equal(el.nextNode().localName, 'i'); assert.equal(el.nextNode(), null);
});

// ---- focus, caret, selection ----
test('focus, blur, activeElement and focus events', () => {
  const { document: d } = makeDom('<div id=r><input id=a><textarea id=b></textarea><div id=n></div><div id=c tabindex=0></div><input id=h hidden><button id=x disabled></button></div>');
  const [a, b, n, c, h, x] = ['a', 'b', 'n', 'c', 'h', 'x'].map(i => d.getElementById(i)), seen = [];
  assert.equal(d.activeElement, d.body);
  for (const t of [a, b]) for (const ty of ['focus', 'blur', 'focusin', 'focusout']) t.addEventListener(ty, e => seen.push(`${t.id}:${e.type}`));
  d.getElementById('r').addEventListener('focusin', e => seen.push('r:focusin'));
  a.focus(); assert.equal(d.activeElement, a);
  b.focus(); assert.equal(d.activeElement, b);
  assert.deepEqual(seen, ['a:focus', 'a:focusin', 'r:focusin', 'a:blur', 'a:focusout', 'b:focus', 'b:focusin', 'r:focusin']);
  n.focus(); assert.equal(d.activeElement, b, 'a plain div cannot take focus');
  c.focus(); assert.equal(d.activeElement, c);
  h.focus(); x.focus(); assert.equal(d.activeElement, c, 'hidden and disabled controls cannot take focus');
  c.blur(); assert.equal(d.activeElement, d.body);
  a.focus(); a.remove(); assert.equal(d.activeElement, d.body, 'removing the focused node drops focus');
  const detached = d.createElement('input'); detached.focus(); assert.equal(d.activeElement, d.body);
});
test('selectionStart/End and setSelectionRange on input and textarea', () => {
  const { document: d } = makeDom('<input id=i value="hello"><textarea id=t>abc</textarea><input id=c type=checkbox><input id=e type=email>');
  const i = d.getElementById('i'), t = d.getElementById('t');
  assert.deepEqual([i.selectionStart, i.selectionEnd], [5, 5]);
  i.setSelectionRange(1, 3); assert.deepEqual([i.selectionStart, i.selectionEnd], [1, 3]);
  i.value = 'hi'; assert.deepEqual([i.selectionStart, i.selectionEnd], [2, 2]);
  i.setSelectionRange(0, 99); assert.deepEqual([i.selectionStart, i.selectionEnd], [0, 2]);
  t.value = 'abcdef'; t.setSelectionRange(2, 4); assert.deepEqual([t.selectionStart, t.selectionEnd], [2, 4]);
  t.select(); assert.deepEqual([t.selectionStart, t.selectionEnd], [0, 6]);
  assert.equal(d.getElementById('c').selectionStart, null); assert.throws(() => d.getElementById('c').setSelectionRange(0, 0), { name: 'InvalidStateError' });
  assert.equal(d.getElementById('e').selectionStart, null);
  assert.equal(t.defaultValue, 'abc'); assert.equal(i.defaultValue, 'hello');
});
test('document.getSelection keeps a range and follows a removed node', () => {
  const { document: d } = makeDom('<p id=p>hello world</p>');
  const p = d.getElementById('p'), s = d.getSelection();
  assert.equal(s.isCollapsed, true); assert.equal(s.rangeCount, 0);
  s.setBaseAndExtent(p.firstChild, 1, p.firstChild, 4); assert.equal(s.isCollapsed, false); assert.equal(s.toString(), 'ell');
  p.remove(); assert.equal(s.anchorNode, d.body); assert.equal(s.isCollapsed, true);
});
test('form controls: checkbox click, select, option, submit', () => {
  const { document: d } = makeDom('<form id=f><input id=c type=checkbox><select id=s><option value=a>A<option value=b selected>B</select><button id=b>go</button></form>');
  const f = d.getElementById('f'), c = d.getElementById('c'), s = d.getElementById('s'), log = [];
  c.addEventListener('change', () => log.push('change')); c.click(); assert.equal(c.checked, true); c.click(); assert.equal(c.checked, false); assert.deepEqual(log, ['change', 'change']);
  assert.equal(s.value, 'b'); s.value = 'a'; assert.equal(s.selectedIndex, 0);
  f.addEventListener('submit', e => { e.preventDefault(); log.push('submit:' + e.submitter.id); });
  d.getElementById('b').click(); assert.equal(log.at(-1), 'submit:b');
  assert.equal(d.getElementById('b').closest('form'), f);
});

// ---- events ----
test('events: capture, target, bubble, order, stopPropagation, preventDefault, once, remove', () => {
  const { window: w, document: d } = makeDom('<div id=a><div id=b><button id=c></button></div></div>');
  const [a, b, c] = ['a', 'b', 'c'].map(i => d.getElementById(i)), log = [];
  const on = (t, name, type, opts, f) => t.addEventListener(type, e => { log.push(name + (e.eventPhase === 1 ? '↓' : e.eventPhase === 2 ? '•' : '↑')); f?.(e); }, opts);
  on(w, 'w', 'click', true); on(d, 'd', 'click'); on(a, 'a', 'click', true); on(a, 'a', 'click'); on(b, 'b', 'click'); on(c, 'c', 'click'); on(c, 'c', 'click', true);
  assert.equal(c.dispatchEvent(new w.Event('click', { bubbles: true })), true);
  assert.deepEqual(log, ['w↓', 'a↓', 'c•', 'c•', 'b↑', 'a↑', 'd↑']);
  log.length = 0; c.dispatchEvent(new w.Event('click')); assert.deepEqual(log, ['w↓', 'a↓', 'c•', 'c•'], 'no bubbling when bubbles is false');
  log.length = 0; b.addEventListener('keydown', e => e.stopPropagation()); a.addEventListener('keydown', () => log.push('a'));
  c.dispatchEvent(new w.KeyboardEvent('keydown', { bubbles: true, key: 'x' })); assert.deepEqual(log, []);
  const e = new w.Event('go', { bubbles: true, cancelable: true }); c.addEventListener('go', ev => { ev.preventDefault(); assert.equal(ev.target, c); assert.equal(ev.currentTarget, c); });
  assert.equal(c.dispatchEvent(e), false); assert.equal(e.defaultPrevented, true); assert.equal(e.currentTarget, null);
  assert.equal(c.dispatchEvent(new w.Event('go', { cancelable: false })), true);
  let n = 0; const h = () => { n++; }; c.addEventListener('p', h, { once: true }); c.dispatchEvent(new w.Event('p')); c.dispatchEvent(new w.Event('p')); assert.equal(n, 1);
  c.addEventListener('q', h); c.addEventListener('q', h); c.dispatchEvent(new w.Event('q')); assert.equal(n, 2, 'a listener added twice runs once');
  c.removeEventListener('q', h); c.dispatchEvent(new w.Event('q')); assert.equal(n, 2);
  let ev2; b.addEventListener('m', ev => { ev2 = ev.detail; }); c.dispatchEvent(new w.CustomEvent('m', { bubbles: true, detail: { k: 1 } })); assert.deepEqual(ev2, { k: 1 });
  let seenKey; a.addEventListener('kk', ev => { seenKey = [ev.key, ev.ctrlKey]; }); c.dispatchEvent(new w.KeyboardEvent('kk', { bubbles: true, key: 'Enter' })); assert.deepEqual(seenKey, ['Enter', false]);
  let order = []; c.addEventListener('s', () => { order.push(1); }); c.addEventListener('s', ev => { order.push(2); ev.stopImmediatePropagation(); }); c.addEventListener('s', () => order.push(3));
  c.dispatchEvent(new w.Event('s')); assert.deepEqual(order, [1, 2]);
  c.addEventListener('obj', { handleEvent: ev => order.push(ev.type) }); c.dispatchEvent(new w.Event('obj')); assert.equal(order.at(-1), 'obj');
});
test('events do not travel out of a detached subtree', () => {
  const { window: w, document: d } = makeDom('<div id=a></div>');
  let hit = 0; d.addEventListener('x', () => { hit++; }); d.getElementById('a').addEventListener('x', () => { hit += 10; });
  d.createElement('p').dispatchEvent(new w.Event('x', { bubbles: true })); assert.equal(hit, 0);
  d.getElementById('a').dispatchEvent(new w.Event('x', { bubbles: true })); assert.equal(hit, 11);
});

// ---- frames, storage, globals ----
test('requestAnimationFrame is manual: nothing runs until flushFrames', () => {
  const { window: w, flushFrames } = makeDom(''); const log = [];
  const id = w.requestAnimationFrame(t => { log.push(['a', t]); w.requestAnimationFrame(() => log.push('nested')); });
  const gone = w.requestAnimationFrame(() => log.push('gone')); w.cancelAnimationFrame(gone);
  assert.deepEqual(log, []); assert.equal(typeof id, 'number');
  assert.equal(flushFrames(), 1); assert.equal(log.length, 1); assert.equal(flushFrames(), 1); assert.equal(log.at(-1), 'nested'); assert.equal(flushFrames(), 0);
  w.requestAnimationFrame(() => w.requestAnimationFrame(() => log.push('two'))); assert.equal(flushFrames(5), 2); assert.equal(log.at(-1), 'two');
});
test('localStorage and sessionStorage are separate, per-window and string-valued', () => {
  const a = makeDom('').window, b = makeDom('').window;
  assert.equal(a.localStorage.getItem('k'), null); a.localStorage.setItem('k', 5); assert.equal(a.localStorage.getItem('k'), '5');
  assert.equal(a.sessionStorage.getItem('k'), null); assert.equal(b.localStorage.getItem('k'), null);
  a.localStorage.setItem('j', 'x'); assert.equal(a.localStorage.length, 2); assert.equal(a.localStorage.key(1), 'j');
  a.localStorage.removeItem('k'); assert.equal(a.localStorage.length, 1); a.localStorage.clear(); assert.equal(a.localStorage.length, 0);
});
test('install() puts the window on globalThis and the returned function takes it away', () => {
  assert.equal(typeof globalThis.document, 'undefined');
  const dom = makeDom('<p id=p>x</p>'), restore = dom.install();
  try { assert.equal(globalThis.document.getElementById('p').textContent, 'x'); assert.equal(globalThis.window, dom.window); assert.ok(new globalThis.Event('x') instanceof dom.window.Event); } finally { restore(); }
  assert.equal(typeof globalThis.document, 'undefined'); assert.equal(typeof globalThis.window, 'undefined');
});

// ---- web/keep.js on real parsed HTML ----
const QHTML = '<div class="qnode" data-ask-node><div class="qbody"><p>Pick one?</p><form data-act="answer"><input name="a" value=""><textarea name="note"></textarea><button type="submit">Send</button></form></div></div>';
const mount = () => { const dom = makeDom('<div id="graph"></div>'); const host = dom.document.getElementById('graph'); host.innerHTML = QHTML; return { ...dom, host }; };

test('askKey ignores typed text and the add-note button but keeps the rest', () => {
  assert.equal(askKey('<textarea rows=2>typed</textarea>'), '<textarea></textarea>');
  assert.equal(askKey('<input type="text" value="hi" name="a">'), '<input type="text" name="a">');
  assert.equal(askKey('<p>a</p><button type="button" class="qsec" data-act="gnote:3">Add note</button>'), '<p>a</p>');
  assert.notEqual(askKey('<p>a</p>'), askKey('<p>b</p>'));
  assert.equal(askKey(null), '');
});

test('keep.js: a redraw of an unchanged open question keeps the node, focus and caret', () => {
  const { document: d, host } = mount();
  const el = host.querySelector('.qnode'); el._askKey = askKey(QHTML);
  const ta = el.querySelector('textarea'); ta.focus(); ta.value = 'half typed answer'; ta.setSelectionRange(5, 10);
  el.querySelector('.qbody').scrollTop = 120;
  assert.equal(d.activeElement, ta);
  const st = stash(el, d);
  assert.equal(st.focus.el, ta); assert.deepEqual([st.focus.s, st.focus.e], [5, 10]); assert.deepEqual(st.scroll.map(([x, t]) => [x.className, t]), [['qbody', 120]]);

  host.innerHTML = QHTML;                                   // the redraw: a fresh node, same question
  assert.equal(d.activeElement, d.body, 'the redraw dropped focus');
  const fresh = host.querySelector('.qnode'); assert.notEqual(fresh, el);
  const kept = keepIf(st, fresh, QHTML, d);

  assert.equal(kept, el); assert.equal(host.querySelector('.qnode'), el); assert.equal(host.children.length, 1); assert.equal(fresh.isConnected, false);
  assert.equal(d.activeElement, ta); assert.equal(ta.value, 'half typed answer'); assert.deepEqual([ta.selectionStart, ta.selectionEnd], [5, 10]);
  assert.equal(el.querySelector('.qbody').scrollTop, 120);
});

test('keep.js: the typed text does not change the question, a changed question is replaced', () => {
  const { document: d, host } = mount();
  const el = host.querySelector('.qnode'); el._askKey = askKey(QHTML);
  el.querySelector('textarea').value = 'typed';
  const st = stash(el, d);
  const typedHtml = QHTML.replace('<textarea name="note"></textarea>', '<textarea name="note">typed</textarea>');
  host.innerHTML = typedHtml; assert.equal(keepIf(st, host.querySelector('.qnode'), typedHtml, d), el);

  const other = QHTML.replace('Pick one?', 'Pick two?');
  host.innerHTML = other; const fresh = host.querySelector('.qnode');
  const out = keepIf(stash(el, d), fresh, other, d);
  assert.equal(out, fresh); assert.equal(host.querySelector('.qnode'), fresh); assert.equal(fresh._askKey, askKey(other)); assert.equal(el.isConnected, false);
});

test('keep.js: an explicit key decides identity, whatever else changed in the box', () => {
  const { document: d, host } = mount();
  const el = host.querySelector('.qnode'); el._askKey = 'OSS-9|1|A';
  const st = stash(el, d);
  const withCount = QHTML.replace('Pick one?', 'Pick one? (3 waiting)');
  host.innerHTML = withCount; assert.equal(keepIf(st, host.querySelector('.qnode'), withCount, d, 'OSS-9|1|A'), el);
  host.innerHTML = withCount; const f = host.querySelector('.qnode'); assert.equal(keepIf(st, f, withCount, d, 'OSS-9|1|B'), f); assert.equal(f._askKey, 'OSS-9|1|B');
  assert.equal(keepIf(null, f, withCount, d), f); assert.equal(keepIf(st, null, withCount, d), null); assert.equal(stash(null, d), null);
});

test('keep.js: focus on a node outside the question is left alone, and the selection is restored', () => {
  const { document: d } = makeDom('<input id=out><div id=graph></div>'), host = d.getElementById('graph'); host.innerHTML = QHTML;
  const el = host.querySelector('.qnode'); el._askKey = askKey(QHTML);
  d.getElementById('out').focus();
  assert.equal(stash(el, d).focus, null);
  const p = el.querySelector('p').firstChild, sel = d.getSelection(); sel.setBaseAndExtent(p, 0, p, 4);
  const st = stash(el, d); assert.deepEqual(st.range, [p, 0, p, 4]);
  host.innerHTML = QHTML; sel.removeAllRanges();
  keepIf(st, host.querySelector('.qnode'), QHTML, d);
  assert.equal(d.activeElement.id, 'out'); assert.equal(sel.toString(), 'Pick'); assert.equal(sel.anchorNode, p);
});

test('keep.js: a node that cannot take focus or a selection never breaks the redraw', () => {
  const { document: d, host } = mount();
  const el = host.querySelector('.qnode'); el._askKey = askKey(QHTML);
  const ta = el.querySelector('textarea'); ta.focus(); const st = stash(el, d);
  host.innerHTML = QHTML; ta.disabled = true;               // focus() is now a no-op on the old node
  assert.equal(keepIf(st, host.querySelector('.qnode'), QHTML, d), el);
  assert.equal(d.activeElement, d.body);
});
