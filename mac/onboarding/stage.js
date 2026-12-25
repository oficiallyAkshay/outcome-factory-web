// The guide's stage: the camera over a world of real app cards (the app's own class names, styled by appui.css),
// the one caption line, the learnings tray, and things that fly between them.
import { SPRING, EASE, reduced, words } from './motion.js';
import { GROUPS } from './stories.js';
import { markInner } from './mark.js';

const NS = 'http://www.w3.org/2000/svg';
export const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
export const sv = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
// The brand mark (mark.js, the one shared copy that build.sh copies in from web/): whole always; only its amber key moves.
export function mark(cls = '') {
  const svg = sv('svg', { class: `ofmark ${cls}`, viewBox: '0 0 120 120', 'aria-hidden': 'true' });
  svg.innerHTML = markInner();
  return svg;
}

// ---- Cards: the app's outcome card (card.js) and graph ticket (graph.js), built here so each part can move on its own ----

export function cell(state = 'o') { return h('a', `oc-tk ${state}`); }

// lines: [{ text, cells }]. skeleton: shimmer bars in place of text.
export function outcomeCard({ id, title, lines = [], w = 420, skeleton = false, hero = false }) {
  const el = h('div', `gn outcome ocn${hero ? ' hero' : ''}`);
  el.style.width = `${w}px`;
  el.append(h('i', 'port in'), h('i', 'port out'));
  const oc = h('div', 'oc open'), badges = h('div', 'oc-badges'), card = h('div', 'oc-card');
  const hd = h('div', 'oc-hd'), idEl = h('div', 'oc-id', id), tt = h('div', 'oc-tt', title);
  hd.append(idEl, tt);
  if (skeleton && !title) tt.append(h('i', 'skb'), h('i', 'skb short'));
  const rowsEl = h('div', 'oc-rows');
  const rows = lines.map(l => {
    const r = h('div', 'oc-row'), lb = h('span', 'lb'), tks = h('span', 'tks');
    if (skeleton) lb.append(h('i', 'skb', null));
    else lb.textContent = l.text;
    const cells = Array.from({ length: l.cells ?? 1 }, () => cell(skeleton ? 'o sk' : 'o'));
    tks.append(...cells);
    r.append(lb, tks); rowsEl.append(r);
    return { el: r, lb, tks, cells, text: l.text };
  });
  card.append(hd);
  if (rows.length) card.append(rowsEl);
  oc.append(badges, card); el.append(oc);
  return { el, oc, card, hd, tt, idEl, rows, rowsEl, badges, w, kind: 'outcome' };
}

export function ticketCard({ id, title, w = 212 }) {
  const el = h('div', 'gn ticket open');
  el.style.width = `${w}px`;
  el.append(h('i', 'port in'), h('i', 'port out'));
  const nh = h('div', 'nh'), c = h('i', 'c n');
  nh.append(h('span', 'ni', id), c);
  const nb = h('div', 'nb'); nb.append(h('div', 'tt', title));
  el.append(nh, nb);
  return {
    el, w, kind: 'ticket',
    set(state) { // open | working | done
      el.className = `gn ticket ${state}${state === 'working' ? ' live' : ''}`;
      c.className = `c ${{ open: 'n', working: 'r', done: 'd' }[state]}`;
      pop(c);
    },
  };
}

export function laneChip(label, w = 132) {
  const el = h('div', 'gn start po');
  el.style.width = `${w}px`;
  const lab = h('span', null, label);
  el.append(h('i', 'port out'), lab);
  return { el, w, kind: 'chip', setLabel: t => { lab.textContent = t; pop(el); } };
}

export function setCell(c, state) {
  if (!c) return;
  const sk = c.classList.contains('sk') ? ' sk' : '';
  c.className = `oc-tk ${state}${sk}`;
  if (state !== 'r') pop(c);
}
export function pop(e) {
  if (!e || reduced.matches) return;
  e.animate([{ transform: 'scale(.6)' }, { transform: 'scale(1)' }], { ...SPRING.bouncy });
}

// A badge on top of a card: you ("1 question"), rev (checking, with the the pulsing key), bad, met.
export function badge(c, kind, text) {
  c.badges.textContent = '';
  if (!kind) { c.oc.classList.remove('has-badge'); return null; }
  const b = h('div', `oc-badge ${kind}`);
  if (kind === 'rev') b.append(mark('run'));
  b.append(h('span', null, text));
  c.badges.append(b); c.oc.classList.add('has-badge');
  if (!reduced.matches) b.animate([{ transform: 'scale(.7)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { ...SPRING.bouncy, fill: 'both' });
  return b;
}

// ---- The world and its camera ----

export class World {
  constructor(vp) {
    this.vp = vp;
    this.el = h('div', 'world');
    this.svg = sv('svg', { class: 'gwires' });
    this.svg.setAttribute('width', '1'); this.svg.setAttribute('height', '1');
    this.el.append(this.svg);
    vp.append(this.el);
    this.cam = { x: 0, y: 0, k: 1 };
    this.inset = { top: 150, bottom: 90, left: 48, right: 48 };
    this.nodes = []; this.wires = [];
  }
  clear() { this.el.querySelectorAll('.gn, .qnode, .wlabel').forEach(n => n.remove()); this.svg.textContent = ''; this.nodes = []; this.wires = []; }
  add(n, x, y) { n.x = x; n.y = y; n.el.style.left = `${x}px`; n.el.style.top = `${y}px`; this.el.append(n.el); this.nodes.push(n); return n; }
  box(n) { return { x: n.x, y: n.y, w: n.el.offsetWidth, h: n.el.offsetHeight }; }
  bounds(list = this.nodes) {
    const bs = list.map(n => this.box(n));
    const x = Math.min(...bs.map(b => b.x)), y = Math.min(...bs.map(b => b.y));
    return { x, y, w: Math.max(...bs.map(b => b.x + b.w)) - x, h: Math.max(...bs.map(b => b.y + b.h)) - y };
  }
  // The app's wire: from the right port of a to the left port of b. vertical: from the bottom of a to the top of b.
  wire(a, b, { cls = '', vertical = false } = {}) {
    const p = sv('path', { class: cls });
    this.svg.append(p);
    const w = { el: p, a, b, vertical };
    w.update = () => {
      const A = this.box(a), B = this.box(b);
      let d;
      if (vertical) {
        const x1 = A.x + A.w / 2, y1 = A.y + A.h, x2 = B.x + B.w / 2, y2 = B.y, c = Math.max(30, (y2 - y1) / 2);
        d = `M${x1} ${y1}C${x1} ${y1 + c} ${x2} ${y2 - c} ${x2} ${y2}`;
      } else {
        const py = n => (n.kind === 'outcome' ? 20 : 13);
        const x1 = A.x + A.w, y1 = A.y + py(a), x2 = B.x, y2 = B.y + py(b), c = Math.max(50, Math.abs(x2 - x1) / 2);
        d = `M${x1} ${y1}C${x1 + c} ${y1} ${x2 - c} ${y2} ${x2} ${y2}`;
        a.el.classList.add('po'); b.el.classList.add('pi');
      }
      p.setAttribute('d', d);
    };
    w.update();
    this.wires.push(w);
    return w;
  }
  drawWire(clock, w, ms = 600, delay = 0) {
    const len = w.el.getTotalLength();
    w.el.style.strokeDasharray = `${len}`;
    return clock.anim(w.el, [{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: ms, delay, easing: EASE.out }).then(() => { w.el.style.strokeDasharray = ''; w.el.style.strokeDashoffset = ''; });
  }
  safe() {
    const W = this.vp.clientWidth, H = this.vp.clientHeight, i = this.inset;
    return { x: i.left, y: i.top, w: W - i.left - i.right, h: H - i.top - i.bottom, cx: i.left + (W - i.left - i.right) / 2, cy: i.top + (H - i.top - i.bottom) / 2 };
  }
  matrix({ x, y, k }) { const r = this.safe(); return `translate(${r.cx - x * k}px, ${r.cy - y * k}px) scale(${k})`; }
  fit(b, maxK = 1.2, pad = 40) {
    const r = this.safe();
    const k = Math.max(0.05, Math.min(maxK, (r.w - pad * 2) / b.w, (r.h - pad * 2) / b.h)); // never zero or negative
    return { x: b.x + b.w / 2, y: b.y + b.h / 2, k };
  }
  set(cam) { this.cam = cam; this.el.style.transform = this.matrix(cam); }
  move(clock, cam, spring = SPRING.gentle) {
    const from = this.matrix(this.cam);
    this.cam = cam;
    return clock.anim(this.el, [{ transform: from }, { transform: this.matrix(cam) }], { spring });
  }
  // Where a world box is on screen, relative to the viewport.
  toScreen(b) {
    const r = this.safe(), { x, y, k } = this.cam;
    const tx = r.cx - x * k, ty = r.cy - y * k;
    return { x: tx + b.x * k, y: ty + b.y * k, w: b.w * k, h: b.h * k };
  }
}

// ---- The caption: one short line, and a quieter second line ----

export class Caption {
  constructor(root) {
    this.root = root;
    this.line = h('h1', 'cap-line'); this.sub = h('p', 'cap-sub');
    root.append(this.line, this.sub);
    this.live = document.getElementById('say'); // the one live region: each caption is read once, whole
  }
  announce(text) { if (this.live) this.live.textContent = text; }
  async say(clock, text, { sub = '', mode = 'top' } = {}) {
    const old = [...this.line.children, ...this.sub.childNodes].filter(n => n.nodeType === 1);
    if (this.line.textContent) {
      await clock.anim(this.root, [{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(-10px)' }], { duration: 220, easing: EASE.in });
    }
    this.root.dataset.mode = mode;
    this.root.style.opacity = ''; this.root.style.transform = '';
    this.root.getAnimations().forEach(a => a.cancel());
    const ws = words(this.line, text);
    this.sub.textContent = '';
    if (sub) { if (typeof sub === 'string') this.sub.textContent = sub; else this.sub.append(sub); }
    this.sub.style.opacity = 0;
    if (typeof sub === 'string') this.announce(sub ? `${text} ${sub}` : text);
    const ps = ws.map((w, i) => clock.anim(w, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'translateY(0)' }], { spring: SPRING.soft, delay: i * 45 }));
    ps.push(clock.anim(this.sub, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 500, delay: ws.length * 45 + 120, easing: EASE.out }));
    void old;
    await Promise.all(ps);
  }
  async hide(clock) {
    if (!this.line.textContent) return;
    await clock.anim(this.root, [{ opacity: 1 }, { opacity: 0 }], { duration: 240 });
    this.line.textContent = ''; this.sub.textContent = '';
    this.root.getAnimations().forEach(a => a.cancel());
  }
}

// ---- What it knows about you: the four groups, at the bottom ----

export class Tray {
  constructor(root) {
    this.root = root;
    const head = h('div', 'tr-h');
    head.append(h('b', null, 'What it knows about you'), (this.total = h('span', 'tr-n', '0 learned')));
    const grid = h('div', 'tr-g');
    this.groups = Object.fromEntries(GROUPS.map(([k, name, mean]) => {
      const g = h('section', 'tr-grp'), hh = h('h2'), n = h('span', 'tr-c', '0'), list = h('div', 'tr-list');
      hh.append(h('i', `dot ${k}`), document.createTextNode(name), n);
      g.append(hh, h('p', 'tr-mean', mean), list);
      grid.append(g);
      return [k, { el: g, n, list, count: 0 }];
    }));
    root.append(head, grid);
    this.count = 0;
  }
  reset() { for (const g of Object.values(this.groups)) { g.list.textContent = ''; g.count = 0; g.n.textContent = '0'; } this.count = 0; this.total.textContent = '0 learned'; }
  slot(g, text) {
    const grp = this.groups[g];
    const chip = h('span', `lchip ${g}`); chip.append(h('i'), document.createTextNode(text));
    chip.style.opacity = 0;
    grp.list.prepend(chip);
    return chip;
  }
  bump(g) {
    const grp = this.groups[g];
    grp.count++; grp.n.textContent = String(grp.count); pop(grp.n);
    this.count++; this.total.textContent = `${this.count} learned`;
  }
  find(text) { return [...this.root.querySelectorAll('.lchip')].find(c => c.textContent === text); }
  async show(clock, on = true) {
    this.root.hidden = false;
    await clock.anim(this.root, on ? [{ transform: 'translateY(110%)' }, { transform: 'translateY(0)' }] : [{ transform: 'translateY(0)' }, { transform: 'translateY(110%)' }], { spring: SPRING.soft });
    if (!on) this.root.hidden = true;
  }
}

// A learning chip flies from a box on screen into its slot in the tray, on an arc, and becomes it.
export async function fly(clock, layer, from, g, text, tray) {
  const target = tray.slot(g, text);
  const to = target.getBoundingClientRect(), base = layer.getBoundingClientRect();
  const chip = h('span', `lchip flying ${g}`); chip.append(h('i'), document.createTextNode(text));
  layer.append(chip);
  const sx = from.x + from.w / 2 - to.width / 2, sy = from.y + from.h / 2 - to.height / 2;
  const tx = to.left - base.left, ty = to.top - base.top;
  const mx = (sx + tx) / 2, my = Math.min(sy, ty) - 80;
  chip.style.left = '0px'; chip.style.top = '0px';
  await clock.anim(chip, [
    { transform: `translate(${sx}px, ${sy}px) scale(.6)`, opacity: 0 },
    { transform: `translate(${sx}px, ${sy - 10}px) scale(1.08)`, opacity: 1, offset: 0.18 },
    { transform: `translate(${mx}px, ${my}px) scale(1.12)`, opacity: 1, offset: 0.55 },
    { transform: `translate(${tx}px, ${ty}px) scale(1)`, opacity: 1 },
  ], { duration: 1000, easing: EASE.inOut });
  target.style.opacity = '';
  tray.bump(g);
  chip.remove();
  if (!reduced.matches) target.animate([{ boxShadow: '0 0 0 6px rgba(224,164,88,.35)' }, { boxShadow: '0 0 0 0 rgba(224,164,88,0)' }], { duration: 900, easing: EASE.out });
}

// The progress dots.
export class Dots {
  constructor(root, n) { this.root = root; this.d = Array.from({ length: n }, () => root.appendChild(h('i'))); }
  set(i) { this.d.forEach((d, j) => { d.className = j < i ? 'past' : j === i ? 'on' : ''; }); this.root.hidden = i < 0; }
}
