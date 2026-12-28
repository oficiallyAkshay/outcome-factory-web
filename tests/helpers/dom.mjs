// A small DOM for the page's tests (no dependencies, so CI runs it without `npm install`).
// makeDom(html) -> { window, document, flushFrames, setHover, install }.
// It is a test double, not a browser: see the "not supported" list in tests/dom-harness.test.mjs and the report that came
// with it. Anything it cannot do throws or returns an obvious zero, so a test never passes on a silent guess.

const HTML = 'http://www.w3.org/1999/xhtml', SVG = 'http://www.w3.org/2000/svg';
const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
const RAW = new Set(['script', 'style']), RCDATA = new Set(['textarea', 'title']);
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', middot: '·', bull: '•', times: '×', larr: '←', rarr: '→', uarr: '↑', darr: '↓', check: '✓', deg: '°', laquo: '«', raquo: '»', euro: '€', pound: '£', trade: '™', minus: '−' };
const decode = s => (s.includes('&') ? s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(n); } catch { return '�'; } }
  return NAMED[e] ?? m;
}) : s);
const escText = s => s.replace(/&/g, '&amp;').replace(/ /g, '&nbsp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = s => s.replace(/&/g, '&amp;').replace(/ /g, '&nbsp;').replace(/"/g, '&quot;');
const kebab = s => (s.startsWith('--') ? s : s.replace(/[A-Z]/g, c => '-' + c.toLowerCase()));
const camel = s => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const err = (name, msg) => new DOMException(msg, name);

// ---- events ----
class EventTarget {
  addEventListener(type, fn, opts) {
    if (!fn) return;
    const capture = typeof opts === 'boolean' ? opts : !!opts?.capture, once = !!opts?.once;
    const L = (this._l ??= []);
    if (L.some(l => l.type === type && l.fn === fn && l.capture === capture)) return;
    L.push({ type, fn, capture, once });
  }
  removeEventListener(type, fn, opts) {
    const capture = typeof opts === 'boolean' ? opts : !!opts?.capture;
    if (this._l) this._l = this._l.filter(l => !(l.type === type && l.fn === fn && l.capture === capture));
  }
  get _evParent() { return null; }
  dispatchEvent(ev) {
    ev.target = this; ev._stop = ev._stopNow = false;
    const path = []; for (let n = this; n; n = n._evParent) path.push(n);
    const call = (node, phase, only) => {
      ev.currentTarget = node; ev.eventPhase = phase;
      for (const l of [...(node._l ?? [])]) {
        if (l.type !== ev.type || (only === 'capture' && !l.capture) || (only === 'bubble' && l.capture)) continue;
        if (l.once) node.removeEventListener(l.type, l.fn, l.capture);
        typeof l.fn === 'function' ? l.fn.call(node, ev) : l.fn.handleEvent(ev);
        if (ev._stopNow) return;
      }
    };
    for (let i = path.length - 1; i > 0 && !ev._stop; i--) call(path[i], 1, 'capture');
    if (!ev._stop) { call(path[0], 2, 'capture'); if (!ev._stopNow) call(path[0], 2, 'bubble'); }
    if (ev.bubbles) for (let i = 1; i < path.length && !ev._stop; i++) call(path[i], 3, 'bubble');
    ev.currentTarget = null; ev.eventPhase = 0;
    return !(ev.cancelable && ev.defaultPrevented);
  }
}
class Event {
  constructor(type, init = {}) {
    this.type = String(type); this.bubbles = false; this.cancelable = false; this.composed = false; this.defaultPrevented = false;
    this.target = null; this.currentTarget = null; this.eventPhase = 0; this.isTrusted = false; this.timeStamp = 0;
    Object.assign(this, init);
  }
  preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
  stopPropagation() { this._stop = true; }
  stopImmediatePropagation() { this._stop = this._stopNow = true; }
  composedPath() { const p = []; for (let n = this.target; n; n = n._evParent) p.push(n); return p; }
}
const evClass = (defaults) => class extends Event { constructor(type, init = {}) { super(type, { ...defaults, ...init }); } };
const CustomEvent = evClass({ detail: null }), MouseEvent = evClass({ button: 0, clientX: 0, clientY: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false });
const KeyboardEvent = evClass({ key: '', code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }), InputEvent = evClass({ data: null, inputType: '' });
const FocusEvent = evClass({ relatedTarget: null }), PointerEvent = class extends MouseEvent {}, SubmitEvent = evClass({ submitter: null });

// ---- nodes ----
const toNodes = (args, doc) => args.map(a => (a instanceof Node ? a : new Text(String(a), doc)));
class Node extends EventTarget {
  constructor() { super(); this.parentNode = null; this._kids = []; this.ownerDocument = null; }
  get childNodes() { return this._kids.slice(); }
  get firstChild() { return this._kids[0] ?? null; }
  get lastChild() { return this._kids[this._kids.length - 1] ?? null; }
  get nextSibling() { const p = this.parentNode; return p ? p._kids[p._kids.indexOf(this) + 1] ?? null : null; }
  get previousSibling() { const p = this.parentNode; if (!p) return null; const i = p._kids.indexOf(this); return i > 0 ? p._kids[i - 1] : null; }
  get parentElement() { const p = this.parentNode; return p && p.nodeType === 1 ? p : null; }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n.nodeType === 9; }
  get _evParent() { return this.parentNode; }
  get children() { return this._kids.filter(k => k.nodeType === 1); }
  get childElementCount() { return this.children.length; }
  get firstElementChild() { return this._kids.find(k => k.nodeType === 1) ?? null; }
  get lastElementChild() { const c = this.children; return c[c.length - 1] ?? null; }
  get nextElementSibling() { let n = this.nextSibling; while (n && n.nodeType !== 1) n = n.nextSibling; return n; }
  get previousElementSibling() { let n = this.previousSibling; while (n && n.nodeType !== 1) n = n.previousSibling; return n; }
  hasChildNodes() { return this._kids.length > 0; }
  contains(n) { for (; n; n = n.parentNode) if (n === this) return true; return false; }
  get textContent() { let s = ''; const w = n => { for (const k of n._kids) { if (k.nodeType === 3) s += k.data; else if (k.nodeType === 1) w(k); } }; w(this); return s; }
  set textContent(v) { this._clear(); v = String(v ?? ''); if (v) this._insert(new Text(v, this.ownerDocument)); }
  _clear() { for (const k of this._kids.slice()) k._detach(); }
  _insert(node, ref = null) {
    if (node.nodeType === 11) { for (const k of node._kids.slice()) this._insert(k, ref); return node; }
    if (node.contains(this)) throw err('HierarchyRequestError', 'the new child contains the parent');
    if (ref === node) ref = node.nextSibling;
    if (ref && ref.parentNode !== this) throw err('NotFoundError', 'the reference node is not a child of this node');
    node._detach();
    const i = ref ? this._kids.indexOf(ref) : this._kids.length;
    this._kids.splice(i, 0, node); node.parentNode = this;
    return node;
  }
  _detach() {
    const p = this.parentNode; if (!p) return;
    const doc = this.ownerDocument, i = p._kids.indexOf(this);
    if (doc?._sel) for (const k of ['anchor', 'focus']) if (doc._sel[k + 'Node'] && this.contains(doc._sel[k + 'Node'])) { doc._sel[k + 'Node'] = p; doc._sel[k + 'Offset'] = i; }
    p._kids.splice(i, 1); this.parentNode = null;
    if (doc?._active && this.contains(doc._active)) doc._active = null;
  }
  appendChild(n) { return this._insert(n); }
  insertBefore(n, ref) { return this._insert(n, ref ?? null); }
  removeChild(c) { if (c.parentNode !== this) throw err('NotFoundError', 'not a child of this node'); c._detach(); return c; }
  replaceChild(n, old) { if (old.parentNode !== this) throw err('NotFoundError', 'not a child of this node'); const next = old.nextSibling; old._detach(); this._insert(n, next === n ? n.nextSibling : next); return old; }
  append(...a) { for (const n of toNodes(a, this.ownerDocument)) this._insert(n); }
  prepend(...a) { const ref = this.firstChild; for (const n of toNodes(a, this.ownerDocument)) this._insert(n, ref); }
  replaceChildren(...a) { const nodes = toNodes(a, this.ownerDocument); this._clear(); for (const n of nodes) this._insert(n); }
  before(...a) { const p = this.parentNode; if (!p) return; for (const n of toNodes(a, this.ownerDocument)) p._insert(n, this); }
  after(...a) {
    const p = this.parentNode; if (!p) return;
    const nodes = toNodes(a, this.ownerDocument); let ref = this.nextSibling; while (ref && nodes.includes(ref)) ref = ref.nextSibling;
    for (const n of nodes) p._insert(n, ref);
  }
  replaceWith(...a) {
    const p = this.parentNode; if (!p) return;
    const nodes = toNodes(a, this.ownerDocument); let ref = this.nextSibling; while (ref && nodes.includes(ref)) ref = ref.nextSibling;
    this._detach(); for (const n of nodes) p._insert(n, ref);
  }
  remove() { this._detach(); }
  cloneNode(deep = false) {
    const c = this._shallow();
    if (deep) { for (const k of this._kids) c._insert(k.cloneNode(true)); if (this.content) for (const k of this.content._kids) c.content._insert(k.cloneNode(true)); }
    return c;
  }
  querySelector(sel) { const m = parseSelector(sel); for (const e of walkEls(this)) if (matchList(e, m)) return e; return null; }
  querySelectorAll(sel) { const m = parseSelector(sel), out = []; for (const e of walkEls(this)) if (matchList(e, m)) out.push(e); return out; }
  getElementsByTagName(name) { const l = String(name).toLowerCase(); return [...walkEls(this)].filter(e => l === '*' || (e.namespaceURI === HTML ? e.localName === l : e.localName === name)); }
  getElementsByClassName(c) { const want = String(c).split(/\s+/).filter(Boolean); return [...walkEls(this)].filter(e => want.every(w => e.classList.contains(w))); }
}
Object.assign(Node, { ELEMENT_NODE: 1, TEXT_NODE: 3, COMMENT_NODE: 8, DOCUMENT_NODE: 9, DOCUMENT_FRAGMENT_NODE: 11 });
function* walkEls(root) { for (const k of root._kids) { if (k.nodeType === 1) { yield k; yield* walkEls(k); } } }

class CharData extends Node {
  constructor(data, doc) { super(); this.data = String(data); this.ownerDocument = doc ?? null; }
  get nodeValue() { return this.data; } set nodeValue(v) { this.data = String(v); }
  get textContent() { return this.data; } set textContent(v) { this.data = String(v ?? ''); }
  get length() { return this.data.length; }
  _shallow() { return new this.constructor(this.data, this.ownerDocument); }
}
class Text extends CharData { get nodeType() { return 3; } get nodeName() { return '#text'; } }
class Comment extends CharData { get nodeType() { return 8; } get nodeName() { return '#comment'; } }
class DocumentFragment extends Node {
  constructor(doc) { super(); this.ownerDocument = doc ?? null; }
  get nodeType() { return 11; } get nodeName() { return '#document-fragment'; }
  getElementById(id) { for (const e of walkEls(this)) if (e.id === id) return e; return null; }
  _shallow() { return new DocumentFragment(this.ownerDocument); }
}

// ---- style, class list, dataset ----
class Style {
  constructor(el) {
    Object.defineProperty(this, '_el', { value: el }); Object.defineProperty(this, '_m', { value: new Map() });
    return new Proxy(this, {
      get: (t, p) => (typeof p === 'symbol' || p in t ? Reflect.get(t, p, t) : t.getPropertyValue(p === 'cssFloat' ? 'float' : kebab(p))),
      set: (t, p, v) => { if (p in t) Reflect.set(t, p, v, t); else t.setProperty(p === 'cssFloat' ? 'float' : kebab(p), v); return true; },
    });
  }
  _parse(text) { this._m.clear(); for (const d of String(text).split(';')) { const i = d.indexOf(':'); if (i > 0) this._m.set(kebab(d.slice(0, i).trim()), d.slice(i + 1).trim()); } }
  _sync() { this._el._attrs.set('style', this.cssText); }
  get cssText() { return [...this._m].map(([k, v]) => `${k}: ${v};`).join(' '); }
  set cssText(v) { this._parse(v); this._sync(); }
  get length() { return this._m.size; }
  item(i) { return [...this._m.keys()][i] ?? ''; }
  getPropertyValue(n) { return this._m.get(kebab(String(n))) ?? ''; }
  setProperty(n, v, prio = '') { n = kebab(String(n)); if (v == null || v === '') return this.removeProperty(n) && undefined; this._m.set(n, String(v) + (prio === 'important' ? ' !important' : '')); this._sync(); }
  removeProperty(n) { n = kebab(String(n)); const old = this._m.get(n) ?? ''; this._m.delete(n); this._sync(); return old; }
}
class TokenList {
  constructor(el) { this.el = el; }
  _l() { return (this.el.getAttribute('class') || '').split(/\s+/).filter(Boolean); }
  _set(l) { this.el.setAttribute('class', l.join(' ')); }
  get length() { return this._l().length; }
  get value() { return this.el.getAttribute('class') ?? ''; } set value(v) { this.el.setAttribute('class', v); }
  item(i) { return this._l()[i] ?? null; }
  contains(t) { return this._l().includes(t); }
  add(...t) { const l = this._l(); for (const x of t) if (!l.includes(x)) l.push(x); this._set(l); }
  remove(...t) { this._set(this._l().filter(x => !t.includes(x))); }
  toggle(t, force) { const has = this.contains(t), want = force ?? !has; if (want && !has) this.add(t); else if (!want && has) this.remove(t); return want; }
  replace(a, b) { const l = this._l(), i = l.indexOf(a); if (i < 0) return false; l[i] = b; this._set([...new Set(l)]); return true; }
  forEach(f) { this._l().forEach(f); }
  [Symbol.iterator]() { return this._l()[Symbol.iterator](); }
  toString() { return this.value; }
}

// ---- elements ----
const FOCUSABLE = new Set(['input', 'textarea', 'select', 'button']);
function focusable(el) {
  if (el.namespaceURI !== HTML) return el.hasAttribute('tabindex');
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) if (n.hasAttribute('hidden') || n.style.display === 'none') return false;
  const n = el.localName;
  if (FOCUSABLE.has(n)) return !el.hasAttribute('disabled') && !(n === 'input' && el.type === 'hidden');
  if (n === 'a' && el.hasAttribute('href')) return true;
  if (el.hasAttribute('tabindex')) return true;
  const ce = el.getAttribute('contenteditable'); return ce !== null && ce !== 'false';
}
class Element extends Node {
  constructor(name, ns, doc) { super(); this.localName = name; this.namespaceURI = ns; this.ownerDocument = doc; this._attrs = new Map(); this.scrollTop = 0; this.scrollLeft = 0; }
  get nodeType() { return 1; }
  get tagName() { return this.namespaceURI === HTML ? this.localName.toUpperCase() : this.localName; }
  get nodeName() { return this.tagName; }
  _an(n) { return this.namespaceURI === HTML ? String(n).toLowerCase() : String(n); }
  getAttribute(n) { return this._attrs.get(this._an(n)) ?? null; }
  setAttribute(n, v) { n = this._an(n); v = String(v); this._attrs.set(n, v); if (n === 'style' && this._style) this._style._parse(v); }
  removeAttribute(n) { n = this._an(n); this._attrs.delete(n); if (n === 'style' && this._style) this._style._m.clear(); }
  hasAttribute(n) { return this._attrs.has(this._an(n)); }
  toggleAttribute(n, force) { const has = this.hasAttribute(n), want = force ?? !has; if (want && !has) this.setAttribute(n, ''); else if (!want && has) this.removeAttribute(n); return want; }
  getAttributeNames() { return [...this._attrs.keys()]; }
  setAttributeNS(_ns, n, v) { this.setAttribute(n, v); }
  getAttributeNS(_ns, n) { return this.getAttribute(n); }
  get attributes() { return [...this._attrs].map(([name, value]) => ({ name, value, localName: name, nodeName: name, nodeValue: value })); }
  get id() { return this.getAttribute('id') ?? ''; } set id(v) { this.setAttribute('id', v); }
  get className() { return this.getAttribute('class') ?? ''; } set className(v) { this.setAttribute('class', v); }
  get classList() { return this._cl ??= new TokenList(this); }
  get hidden() { return this.hasAttribute('hidden'); } set hidden(v) { this.toggleAttribute('hidden', !!v); }
  get style() { if (!this._style) { this._style = new Style(this); this._style._parse(this.getAttribute('style') ?? ''); } return this._style; }
  get dataset() {
    return this._ds ??= new Proxy({}, {
      get: (_, k) => (typeof k === 'string' ? this.getAttribute('data-' + kebab(k)) ?? undefined : undefined),
      set: (_, k, v) => { this.setAttribute('data-' + kebab(k), v); return true; },
      deleteProperty: (_, k) => { this.removeAttribute('data-' + kebab(k)); return true; },
      has: (_, k) => typeof k === 'string' && this.hasAttribute('data-' + kebab(k)),
      ownKeys: () => this.getAttributeNames().filter(n => n.startsWith('data-')).map(n => camel(n.slice(5))),
      getOwnPropertyDescriptor: (_, k) => (typeof k === 'string' && this.hasAttribute('data-' + kebab(k)) ? { value: this.getAttribute('data-' + kebab(k)), enumerable: true, configurable: true, writable: true } : undefined),
    });
  }
  get innerText() { return this.textContent; } set innerText(v) { this.textContent = v; }
  get innerHTML() { return serializeKids(this.content ?? this); }
  set innerHTML(html) { const t = this.content ?? this; t._clear(); t._insert(parseFragment(String(html), this.ownerDocument, this)); }
  get outerHTML() { return serialize(this); }
  insertAdjacentHTML(pos, html) {
    const p = pos.toLowerCase(), ctx = p === 'beforebegin' || p === 'afterend' ? this.parentElement : this;
    if (!ctx) throw err('NoModificationAllowedError', 'no parent element');
    const frag = parseFragment(String(html), this.ownerDocument, ctx);
    this._adjacent(p, frag);
  }
  insertAdjacentElement(pos, el) { this._adjacent(pos.toLowerCase(), el); return el; }
  insertAdjacentText(pos, text) { this._adjacent(pos.toLowerCase(), new Text(text, this.ownerDocument)); }
  _adjacent(p, node) {
    if (p === 'beforebegin') this.parentNode._insert(node, this);
    else if (p === 'afterbegin') this._insert(node, this.firstChild);
    else if (p === 'beforeend') this._insert(node);
    else if (p === 'afterend') this.parentNode._insert(node, this.nextSibling);
    else throw err('SyntaxError', 'bad position ' + p);
  }
  matches(sel) { return matchList(this, parseSelector(sel)); }
  closest(sel) { const m = parseSelector(sel); for (let n = this; n && n.nodeType === 1; n = n.parentNode) if (matchList(n, m)) return n; return null; }
  getBoundingClientRect() { return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } }; }
  getClientRects() { return []; }
  get offsetWidth() { return 0; } get offsetHeight() { return 0; } get offsetTop() { return 0; } get offsetLeft() { return 0; }
  get clientWidth() { return 0; } get clientHeight() { return 0; } get scrollWidth() { return 0; } get scrollHeight() { return 0; }
  scrollIntoView() {} scrollTo(x, y) { if (x && typeof x === 'object') { y = x.top; x = x.left; } if (x != null) this.scrollLeft = x; if (y != null) this.scrollTop = y; }
  get tabIndex() { const a = this.getAttribute('tabindex'); return a !== null ? parseInt(a, 10) : focusable(this) ? 0 : -1; } set tabIndex(v) { this.setAttribute('tabindex', v); }
  focus() {
    const doc = this.ownerDocument;
    if (!this.isConnected || !focusable(this) || doc._active === this) return;
    const old = doc._active; doc._active = null;
    if (old) { old.dispatchEvent(new FocusEvent('blur', { relatedTarget: this })); old.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: this })); }
    doc._active = this;
    this.dispatchEvent(new FocusEvent('focus', { relatedTarget: old })); this.dispatchEvent(new FocusEvent('focusin', { bubbles: true, relatedTarget: old }));
  }
  blur() {
    const doc = this.ownerDocument; if (doc._active !== this) return;
    doc._active = null;
    this.dispatchEvent(new FocusEvent('blur')); this.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  }
  click() {
    if (this.hasAttribute('disabled')) return;
    const kind = this.localName === 'input' ? this.type : null;
    if (kind === 'checkbox') this.checked = !this.checked; else if (kind === 'radio') this.checked = true;
    const ok = this.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    if (!ok) { if (kind === 'checkbox') this.checked = !this.checked; return; }
    if (kind === 'checkbox' || kind === 'radio') { this.dispatchEvent(new Event('input', { bubbles: true })); this.dispatchEvent(new Event('change', { bubbles: true })); }
    const submit = (this.localName === 'button' && (this.getAttribute('type') ?? 'submit') === 'submit') || kind === 'submit';
    if (submit) this.closest('form')?.requestSubmit(this);
  }
  _shallow() {
    const c = createElement(this.ownerDocument, this.localName, this.namespaceURI);
    for (const [k, v] of this._attrs) c.setAttribute(k, v);
    for (const k of ['_v', '_c', '_ss', '_se', '_s']) if (this[k] !== undefined) c[k] = this[k];
    return c;
  }
}
const reflect = (proto, props) => { for (const [prop, attr] of Object.entries(props)) Object.defineProperty(proto, prop, { get() { return this.getAttribute(attr) ?? ''; }, set(v) { this.setAttribute(attr, v); }, configurable: true }); };
const reflectBool = (proto, props) => { for (const [prop, attr] of Object.entries(props)) Object.defineProperty(proto, prop, { get() { return this.hasAttribute(attr); }, set(v) { this.toggleAttribute(attr, !!v); }, configurable: true }); };
class HTMLElement extends Element {}
reflect(HTMLElement.prototype, { title: 'title', lang: 'lang', dir: 'dir' });
class SVGElement extends Element {}
class HTMLAnchorElement extends HTMLElement {}
reflect(HTMLAnchorElement.prototype, { href: 'href', target: 'target', rel: 'rel' });
class HTMLTemplateElement extends HTMLElement { constructor(...a) { super(...a); this.content = new DocumentFragment(a[2]); } }

// Selection state shared by input and textarea.
function selectable(el) { return el.localName === 'textarea' || ['text', 'search', 'url', 'tel', 'password'].includes(el.type); }
const caret = {
  get selectionStart() { if (!selectable(this)) return null; return Math.min(this._ss ?? this.value.length, this.value.length); },
  set selectionStart(v) { this.setSelectionRange(v, Math.max(v, this.selectionEnd)); },
  get selectionEnd() { if (!selectable(this)) return null; return Math.min(this._se ?? this.value.length, this.value.length); },
  set selectionEnd(v) { this.setSelectionRange(Math.min(this.selectionStart, v), v); },
  get selectionDirection() { return selectable(this) ? 'none' : null; },
  setSelectionRange(s, e) {
    if (!selectable(this)) throw err('InvalidStateError', 'the input type does not support selection');
    const n = this.value.length; e = Math.min(Math.max(e, 0), n); s = Math.min(Math.max(s, 0), e); this._ss = s; this._se = e;
  },
  select() { if (selectable(this)) { this._ss = 0; this._se = this.value.length; } },
};
class HTMLInputElement extends HTMLElement {
  get type() { return (this.getAttribute('type') || 'text').toLowerCase(); } set type(v) { this.setAttribute('type', v); }
  get value() { if (this._v !== undefined) return this._v; const a = this.getAttribute('value'); return a ?? (['checkbox', 'radio'].includes(this.type) ? 'on' : ''); }
  set value(v) { this._v = String(v); this._ss = this._se = this._v.length; }
  get defaultValue() { return this.getAttribute('value') ?? ''; }
  get checked() { return this._c ?? this.hasAttribute('checked'); } set checked(v) { this._c = !!v; }
  get form() { return this.closest('form'); }
}
class HTMLTextAreaElement extends HTMLElement {
  get type() { return 'textarea'; }
  get value() { return this._v ?? this.textContent; } set value(v) { this._v = String(v); this._ss = this._se = this._v.length; }
  get defaultValue() { return this.textContent; } set defaultValue(v) { this.textContent = String(v); }
  get form() { return this.closest('form'); }
}
for (const C of [HTMLInputElement, HTMLTextAreaElement]) Object.defineProperties(C.prototype, Object.getOwnPropertyDescriptors(caret));
class HTMLOptionElement extends HTMLElement {
  get value() { return this.getAttribute('value') ?? this.textContent; } set value(v) { this.setAttribute('value', v); }
  get text() { return this.textContent; }
  get selected() { return this._s ?? this.hasAttribute('selected'); } set selected(v) { this._s = !!v; }
}
class HTMLSelectElement extends HTMLElement {
  get options() { return this.querySelectorAll('option'); }
  get selectedIndex() { const o = this.options; const i = o.findIndex(x => x.selected); return i < 0 && o.length ? 0 : i; }
  set selectedIndex(i) { this.options.forEach((o, j) => { o.selected = i === j; }); }
  get value() { return this.options[this.selectedIndex]?.value ?? ''; }
  set value(v) { this.options.forEach(o => { o.selected = o.value === v; }); }
  get form() { return this.closest('form'); }
}
class HTMLButtonElement extends HTMLElement { get type() { return (this.getAttribute('type') || 'submit').toLowerCase(); } get form() { return this.closest('form'); } }
class HTMLFormElement extends HTMLElement {
  get elements() { return this.querySelectorAll('input, select, textarea, button'); }
  requestSubmit(submitter = null) { this.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter })); }
  submit() {}
}
for (const C of [HTMLInputElement, HTMLTextAreaElement, HTMLSelectElement, HTMLButtonElement]) { reflect(C.prototype, { name: 'name', placeholder: 'placeholder' }); reflectBool(C.prototype, { disabled: 'disabled', required: 'required', readOnly: 'readonly' }); }
reflectBool(HTMLOptionElement.prototype, { disabled: 'disabled' });
const CLASSES = { input: HTMLInputElement, textarea: HTMLTextAreaElement, select: HTMLSelectElement, option: HTMLOptionElement, button: HTMLButtonElement, form: HTMLFormElement, a: HTMLAnchorElement, template: HTMLTemplateElement };
function createElement(doc, name, ns = HTML) {
  if (ns === SVG) return new SVGElement(name, ns, doc);
  if (ns !== HTML) return new Element(name, ns, doc);
  return new (CLASSES[name] ?? HTMLElement)(name, ns, doc);
}

// ---- parser ----
const P_CLOSERS = new Set('address article aside blockquote details div dl fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr main menu nav ol p pre section table ul'.split(' '));
const SCOPE = new Set(['button', 'td', 'th', 'table', 'template', 'caption', 'object', 'html']);
const IMPLIED = { // start tag -> [elements it closes, boundaries that stop the search]
  li: [['li'], ['ul', 'ol', 'menu', 'table', 'td', 'th', 'template']], dd: [['dd', 'dt'], ['dl', 'template']], dt: [['dd', 'dt'], ['dl', 'template']],
  option: [['option'], ['select', 'datalist']], optgroup: [['option', 'optgroup'], ['select']],
  tr: [['tr'], ['table', 'template']], td: [['td', 'th'], ['tr', 'table', 'template']], th: [['td', 'th'], ['tr', 'table', 'template']],
  thead: [['thead', 'tbody', 'tfoot'], ['table', 'template']], tbody: [['thead', 'tbody', 'tfoot'], ['table', 'template']], tfoot: [['thead', 'tbody', 'tfoot'], ['table', 'template']],
};
const RE_START = /<([a-zA-Z][^\s/>]*)/y, RE_END = /<\/([a-zA-Z][^\s/>]*)[^>]*>?/y, RE_ATTR = /([^\s=/>][^\s=/>]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/y;
function parseFragment(html, doc, ctx) {
  const root = new DocumentFragment(doc), stack = [root], n = html.length;
  const top = () => stack[stack.length - 1], tgt = e => e.content ?? e;
  const add = node => { const p = tgt(top()); p._kids.push(node); node.parentNode = p; };
  const text = s => { if (!s) return; const p = tgt(top()), last = p._kids[p._kids.length - 1]; if (last && last.nodeType === 3) last.data += s; else add(new Text(s, doc)); };
  const ns = () => { const t = stack.length > 1 ? top() : ctx; return t && t.namespaceURI === SVG && t.localName !== 'foreignObject' ? SVG : HTML; };
  const closeIn = (names, bounds) => { for (let k = stack.length - 1; k > 0; k--) { const e = stack[k]; if (e.namespaceURI !== HTML) continue; if (names.includes(e.localName)) { stack.length = k; return; } if (bounds.includes(e.localName)) return; } };
  let i = 0;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt < 0) { text(decode(html.slice(i))); break; }
    if (lt > i) text(decode(html.slice(i, lt)));
    i = lt;
    if (html.startsWith('<!--', i)) { let e = html.indexOf('-->', i + 4); if (e < 0) e = n; add(new Comment(html.slice(i + 4, e), doc)); i = e + 3; continue; }
    if (html[i + 1] === '!' || html[i + 1] === '?') { const e = html.indexOf('>', i); i = e < 0 ? n : e + 1; continue; }
    if (html[i + 1] === '/') {
      RE_END.lastIndex = i; const m = RE_END.exec(html);
      if (!m) { text('<'); i += 1; continue; }
      i = RE_END.lastIndex; const want = m[1].toLowerCase();
      for (let k = stack.length - 1; k > 0; k--) if (stack[k].localName.toLowerCase() === want) { stack.length = k; break; }
      continue;
    }
    RE_START.lastIndex = i; const m = RE_START.exec(html);
    if (!m) { text('<'); i += 1; continue; }
    let j = RE_START.lastIndex, selfClose = false; const attrs = [];
    for (;;) {
      while (j < n && /\s/.test(html[j])) j++;
      if (j >= n) break;
      if (html[j] === '>') { j++; break; }
      if (html[j] === '/') { if (html[j + 1] === '>') { selfClose = true; j += 2; break; } j++; continue; }
      RE_ATTR.lastIndex = j; const am = RE_ATTR.exec(html);
      if (!am) { j++; continue; }
      j = RE_ATTR.lastIndex; attrs.push([am[1], decode(am[2] ?? am[3] ?? am[4] ?? '')]);
    }
    i = j;
    const lname = m[1].toLowerCase(), space = lname === 'svg' ? SVG : ns();
    if (space === HTML) {
      if (P_CLOSERS.has(lname)) closeIn(['p'], [...SCOPE]);
      if (IMPLIED[lname]) closeIn(...IMPLIED[lname]);
    }
    const el = createElement(doc, space === HTML ? lname : m[1], space);
    for (const [k, v] of attrs) { const key = el._an(k); if (!el._attrs.has(key)) el.setAttribute(key, v); }
    add(el);
    if (space === HTML && VOID.has(lname)) continue;
    if (space === SVG && selfClose) continue;
    if (space === HTML && (RAW.has(lname) || RCDATA.has(lname))) {
      const re = new RegExp(`</${lname}(?=[\\s/>])`, 'ig'); re.lastIndex = i; const c = re.exec(html);
      const end = c ? c.index : n, body = html.slice(i, end);
      if (body) { const t = new Text(RCDATA.has(lname) ? decode(body) : body, doc); el._kids.push(t); t.parentNode = el; }
      if (c) { const gt = html.indexOf('>', end); i = gt < 0 ? n : gt + 1; } else i = n;
      continue;
    }
    stack.push(el);
  }
  return root;
}
function serializeKids(el) { return el._kids.map(serialize).join(''); }
function serialize(node) {
  if (node.nodeType === 3) { const p = node.parentNode; return p && p.namespaceURI === HTML && RAW.has(p.localName) ? node.data : escText(node.data); }
  if (node.nodeType === 8) return `<!--${node.data}-->`;
  if (node.nodeType === 11) return serializeKids(node);
  if (node.nodeType !== 1) return '';
  const attrs = [...node._attrs].map(([k, v]) => ` ${k}="${escAttr(v)}"`).join('');
  if (node.namespaceURI === HTML && VOID.has(node.localName)) return `<${node.localName}${attrs}>`;
  return `<${node.localName}${attrs}>${serializeKids(node.content ?? node)}</${node.localName}>`;
}

// ---- selectors ----
const selCache = new Map();
function parseSelector(src) {
  src = String(src); if (selCache.has(src)) return selCache.get(src);
  let p = 0; const bad = what => new DOMException(`'${src}' is not supported by the test DOM (${what} at ${p})`, 'SyntaxError');
  const ws = () => { const s = p; while (/\s/.test(src[p] ?? '')) p++; return p > s; };
  const ident = () => { const re = /(?:\\.|[\w -￿-])+/y; re.lastIndex = p; const m = re.exec(src); if (!m) throw bad('expected a name'); p = re.lastIndex; return m[0].replace(/\\(.)/g, '$1'); };
  const list = () => { const out = []; for (;;) { out.push(complex()); ws(); if (src[p] === ',') { p++; continue; } return out; } };
  function complex() {
    const parts = []; let comb = ' '; ws();
    for (;;) {
      parts.push({ comb, c: compound() });
      const had = ws(), ch = src[p];
      if (p >= src.length || ch === ',' || ch === ')') return parts;
      if (ch === '>' || ch === '+' || ch === '~') { comb = ch; p++; ws(); } else if (had) comb = ' '; else throw bad('unexpected ' + ch);
    }
  }
  function compound() {
    const tests = []; const start = p;
    if (src[p] === '*') p++; else if (/[\w\\ -￿-]/.test(src[p] ?? '')) { const t = ident(); tests.push(el => (el.namespaceURI === HTML ? el.localName === t.toLowerCase() : el.localName === t)); }
    for (;;) {
      const ch = src[p];
      if (ch === '#') { p++; const v = ident(); tests.push(el => el.id === v); }
      else if (ch === '.') { p++; const v = ident(); tests.push(el => el.classList.contains(v)); }
      else if (ch === '[') tests.push(attrTest());
      else if (ch === ':') tests.push(pseudo());
      else break;
    }
    if (p === start) throw bad('empty selector');
    return tests;
  }
  function attrTest() {
    p++; ws(); const name = ident(); ws(); let op = null, val = '', flag = '';
    const m = /^([~|^$*]?=)/.exec(src.slice(p));
    if (m) {
      op = m[1]; p += op.length; ws();
      if (src[p] === '"' || src[p] === "'") { const q = src[p], e = src.indexOf(q, p + 1); if (e < 0) throw bad('unterminated string'); val = src.slice(p + 1, e); p = e + 1; } else val = ident();
      ws(); if (/[is]/i.test(src[p] ?? '')) { flag = src[p].toLowerCase(); p++; ws(); }
    }
    if (src[p] !== ']') throw bad('expected ]'); p++;
    const ci = flag === 'i', norm = s => (ci ? s.toLowerCase() : s), v = norm(val);
    return el => {
      const a = el.getAttribute(name); if (a === null) return false; if (!op) return true; const x = norm(a);
      switch (op) { case '=': return x === v; case '^=': return v !== '' && x.startsWith(v); case '$=': return v !== '' && x.endsWith(v); case '*=': return v !== '' && x.includes(v);
        case '~=': return x.split(/\s+/).includes(v); case '|=': return x === v || x.startsWith(v + '-'); default: return false; }
    };
  }
  function pseudo() {
    p++; const name = ident().toLowerCase();
    if (src[p] === '(') {
      p++;
      if (name === 'not' || name === 'is' || name === 'where') { const l = list(); ws(); if (src[p] !== ')') throw bad('expected )'); p++; return name === 'not' ? el => !matchList(el, l) : el => matchList(el, l); }
      if (name === 'nth-child') { const e = src.indexOf(')', p); const f = nth(src.slice(p, e).trim()); p = e + 1; return el => el.parentNode && f(el.parentNode.children.indexOf(el) + 1); }
      throw bad(':' + name + '()');
    }
    const sib = el => el.parentNode?.children ?? [el];
    switch (name) {
      case 'hover': return el => !!el.ownerDocument._hover && el.contains(el.ownerDocument._hover);
      case 'focus': return el => el.ownerDocument._active === el;
      case 'focus-within': return el => !!el.ownerDocument._active && el.contains(el.ownerDocument._active);
      case 'checked': return el => (el.localName === 'input' && el.checked) || (el.localName === 'option' && el.selected);
      case 'disabled': return el => el.hasAttribute('disabled');
      case 'enabled': return el => FOCUSABLE.has(el.localName) && !el.hasAttribute('disabled');
      case 'first-child': return el => sib(el)[0] === el;
      case 'last-child': return el => sib(el).at(-1) === el;
      case 'only-child': return el => sib(el).length === 1;
      case 'empty': return el => el._kids.every(k => k.nodeType === 8);
      case 'root': return el => el.parentNode?.nodeType === 9;
      default: throw bad(':' + name);
    }
  }
  function nth(s) {
    if (s === 'odd') return k => k % 2 === 1; if (s === 'even') return k => k % 2 === 0;
    const m = /^([+-]?\d*)n\s*(?:([+-])\s*(\d+))?$/.exec(s);
    if (m) { const a = m[1] === '' || m[1] === '+' ? 1 : m[1] === '-' ? -1 : +m[1], b = m[3] ? (m[2] === '-' ? -m[3] : +m[3]) : 0; return k => (a === 0 ? k === b : (k - b) / a >= 0 && Number.isInteger((k - b) / a)); }
    if (/^\d+$/.test(s)) return k => k === +s;
    throw bad('nth-child(' + s + ')');
  }
  const out = list(); if (p < src.length) throw bad('unexpected ' + src[p]);
  selCache.set(src, out); return out;
}
function matchComplex(el, parts, idx = parts.length - 1) {
  if (!parts[idx].c.every(t => t(el))) return false;
  if (idx === 0) return true;
  switch (parts[idx].comb) {
    case '>': { const p = el.parentElement; return !!p && matchComplex(p, parts, idx - 1); }
    case ' ': for (let p = el.parentElement; p; p = p.parentElement) if (matchComplex(p, parts, idx - 1)) return true; return false;
    case '+': { const s = el.previousElementSibling; return !!s && matchComplex(s, parts, idx - 1); }
    default: for (let s = el.previousElementSibling; s; s = s.previousElementSibling) if (matchComplex(s, parts, idx - 1)) return true; return false;
  }
}
const matchList = (el, list) => list.some(parts => matchComplex(el, parts));

// ---- document, selection, walker, storage ----
const NodeFilter = { SHOW_ALL: 0xFFFFFFFF, SHOW_ELEMENT: 1, SHOW_ATTRIBUTE: 2, SHOW_TEXT: 4, SHOW_COMMENT: 128, SHOW_DOCUMENT: 256, SHOW_DOCUMENT_FRAGMENT: 1024, FILTER_ACCEPT: 1, FILTER_REJECT: 2, FILTER_SKIP: 3 };
class TreeWalker {
  constructor(root, show = NodeFilter.SHOW_ALL, filter = null) { this.root = root; this.whatToShow = show >>> 0; this.filter = filter; this.currentNode = root; }
  _accept(n) {
    if (!(this.whatToShow & (1 << (n.nodeType - 1)))) return 3;
    const f = this.filter; if (!f) return 1; return typeof f === 'function' ? f(n) : f.acceptNode(n);
  }
  nextNode() {
    let node = this.currentNode, result = 1;
    for (;;) {
      while (result !== 2 && node._kids.length) { node = node._kids[0]; result = this._accept(node); if (result === 1) return (this.currentNode = node); }
      let sib = null;
      for (let t = node; t; t = t.parentNode) { if (t === this.root) return null; sib = t.nextSibling; if (sib) { node = sib; break; } }
      if (!sib) return null;
      result = this._accept(node); if (result === 1) return (this.currentNode = node);
    }
  }
  previousNode() {
    const w = new TreeWalker(this.root, this.whatToShow, this.filter); let prev = null;
    for (let x = w.nextNode(); x && x !== this.currentNode; x = w.nextNode()) prev = x;
    return prev ? (this.currentNode = prev) : null;
  }
}
class Selection {
  constructor() { this.anchorNode = this.focusNode = null; this.anchorOffset = this.focusOffset = 0; }
  get isCollapsed() { return !this.anchorNode || (this.anchorNode === this.focusNode && this.anchorOffset === this.focusOffset); }
  get rangeCount() { return this.anchorNode ? 1 : 0; }
  get type() { return !this.anchorNode ? 'None' : this.isCollapsed ? 'Caret' : 'Range'; }
  setBaseAndExtent(an, ao, fn, fo) { Object.assign(this, { anchorNode: an, anchorOffset: ao, focusNode: fn, focusOffset: fo }); }
  collapse(n, o = 0) { n ? this.setBaseAndExtent(n, o, n, o) : this.removeAllRanges(); }
  selectAllChildren(n) { this.setBaseAndExtent(n, 0, n, n._kids.length); }
  removeAllRanges() { this.anchorNode = this.focusNode = null; this.anchorOffset = this.focusOffset = 0; }
  toString() { const a = this.anchorNode; if (a && a === this.focusNode && a.nodeType === 3) return a.data.slice(Math.min(this.anchorOffset, this.focusOffset), Math.max(this.anchorOffset, this.focusOffset)); return ''; }
}
class Storage {
  constructor() { this._m = new Map(); }
  get length() { return this._m.size; }
  key(i) { return [...this._m.keys()][i] ?? null; }
  getItem(k) { return this._m.get(String(k)) ?? null; }
  setItem(k, v) { this._m.set(String(k), String(v)); }
  removeItem(k) { this._m.delete(String(k)); }
  clear() { this._m.clear(); }
}
class Document extends Node {
  constructor(win) { super(); this.ownerDocument = null; this._win = win; this._active = null; this._hover = null; this._sel = null; }
  get nodeType() { return 9; } get nodeName() { return '#document'; }
  get _evParent() { return this._win; }
  get defaultView() { return this._win; }
  get documentElement() { return this.firstElementChild; }
  get head() { return this.documentElement?.children.find(c => c.localName === 'head') ?? null; }
  get body() { return this.documentElement?.children.find(c => c.localName === 'body') ?? null; }
  get title() { return this.querySelector('title')?.textContent ?? ''; }
  set title(v) { let t = this.querySelector('title'); if (!t) { t = this.createElement('title'); this.head?.append(t); } t.textContent = v; }
  get activeElement() { return this._active ?? this.body ?? this.documentElement; }
  get readyState() { return 'complete'; } get visibilityState() { return 'visible'; } get hidden() { return false; } get cookie() { return ''; }
  hasFocus() { return true; }
  createElement(name) { return createElement(this, String(name).toLowerCase(), HTML); }
  createElementNS(ns, name) { return createElement(this, String(name), ns === HTML || ns === SVG ? ns : ns); }
  createTextNode(s) { return new Text(s, this); }
  createComment(s) { return new Comment(s, this); }
  createDocumentFragment() { return new DocumentFragment(this); }
  createTreeWalker(root, show, filter) { return new TreeWalker(root, show, filter); }
  getElementById(id) { for (const e of walkEls(this)) if (e.id === id) return e; return null; }
  getSelection() { return (this._sel ??= new Selection()); }
  _shallow() { throw err('NotSupportedError', 'cloning a document is not supported'); }
}

// ---- makeDom ----
class Window extends EventTarget {}
class Observer { constructor(cb) { this.cb = cb; } observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } }

export function makeDom(html = '') {
  const window = new Window(), doc = new Document(window);
  const frag = parseFragment(String(html), doc, null);
  let root = frag._kids.find(k => k.localName === 'html');
  if (!root) { root = createElement(doc, 'html'); const body = createElement(doc, 'body'); for (const k of frag._kids.slice()) body._insert(k); root._insert(body); }
  doc._insert(root);
  if (!root.children.some(c => c.localName === 'head')) root._insert(createElement(doc, 'head'), root.firstChild);
  if (!root.children.some(c => c.localName === 'body')) root._insert(createElement(doc, 'body'));

  let frameId = 0, frameTime = 0; const frames = new Map();
  const flushFrames = (rounds = 1) => {
    let ran = 0;
    for (let r = 0; r < rounds && frames.size; r++) { frameTime += 16; const q = [...frames]; frames.clear(); for (const [, cb] of q) { cb(frameTime); ran++; } }
    return ran;
  };
  const location = { href: 'about:blank', hash: '', search: '', pathname: 'blank', origin: 'null', assign() {}, replace() {}, reload() {} };
  Object.assign(window, {
    window, self: window, top: window, parent: window, document: doc, location, navigator: { userAgent: 'test-dom', language: 'en', platform: 'test' },
    localStorage: new Storage(), sessionStorage: new Storage(), performance: globalThis.performance,
    innerWidth: 1024, innerHeight: 768, devicePixelRatio: 1, scrollX: 0, scrollY: 0, pageXOffset: 0, pageYOffset: 0,
    requestAnimationFrame: cb => { frames.set(++frameId, cb); return frameId; }, cancelAnimationFrame: id => { frames.delete(id); },
    getComputedStyle: el => el.style, getSelection: () => doc.getSelection(), scrollTo() {}, scroll() {}, focus() {}, blur() {}, print() {},
    matchMedia: q => ({ matches: false, media: String(q), onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
    setTimeout: globalThis.setTimeout.bind(globalThis), clearTimeout: globalThis.clearTimeout.bind(globalThis), setInterval: globalThis.setInterval.bind(globalThis), clearInterval: globalThis.clearInterval.bind(globalThis), queueMicrotask: globalThis.queueMicrotask.bind(globalThis),
    Node, Element, HTMLElement, SVGElement, Text, Comment, DocumentFragment, Document, EventTarget, Event, CustomEvent, MouseEvent, KeyboardEvent, InputEvent, FocusEvent, PointerEvent, SubmitEvent,
    HTMLInputElement, HTMLTextAreaElement, HTMLSelectElement, HTMLOptionElement, HTMLButtonElement, HTMLFormElement, HTMLAnchorElement, HTMLTemplateElement,
    HTMLIFrameElement: class HTMLIFrameElement extends HTMLElement {}, NodeFilter, TreeWalker, Selection, Storage, MutationObserver: Observer, ResizeObserver: Observer, IntersectionObserver: Observer,
  });
  const GLOBALS = ['window', 'document', 'localStorage', 'sessionStorage', 'requestAnimationFrame', 'cancelAnimationFrame', 'getComputedStyle', 'matchMedia', 'location', 'Node', 'Element', 'HTMLElement', 'SVGElement', 'Text', 'Comment', 'DocumentFragment', 'Event', 'CustomEvent', 'MouseEvent', 'KeyboardEvent', 'InputEvent', 'FocusEvent', 'NodeFilter', 'HTMLInputElement', 'HTMLTextAreaElement', 'MutationObserver', 'ResizeObserver', 'IntersectionObserver'];
  // Puts window's members on globalThis (so web/*.js that read bare `document` work); returns a function that puts them back.
  const install = (names = GLOBALS) => {
    const saved = names.map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
    for (const k of names) Object.defineProperty(globalThis, k, { value: window[k], configurable: true, writable: true, enumerable: false });
    return () => { for (const [k, d] of saved) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; } };
  };
  return { window, document: doc, flushFrames, install, setHover: el => { doc._hover = el; } };
}
export { NodeFilter };
