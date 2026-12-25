// The tour: start, next, back, end. It runs on the demo engine only (?demo), so sample and real rows never mix: from a real page the
// t key reloads the page on the demo engine (?demo&tour=<stop>) and Done goes back to the page it came from.
//
// While it runs the page is skeleton (class tour-on on the root, each leaf marked .sk) and exactly one part is real (.tour-real):
// the part the stop is about. The marks are kept in step with every redraw by a MutationObserver, whose callback runs before the
// browser paints, so a redrawn part is never seen real for a frame. On top sits one layer (views/tour.js): a vignette and a spotlight
// that move together from part to part, and the words. The page behind moves as a camera would (a small zoom round the part), so a
// step is a pan, not a cut. Everything moves by transform and opacity (ui/motion.js).
import { S, afterDraw } from '../core/store.js';
import { on } from '../core/dispatch.js';
import { toggleHelp } from './chrome.js';
import { KEYS, session, kept, set, remove } from '../core/persist.js';
import { pushHash, replaceHash, currentHash } from '../core/router.js';
import { TOUR_TOTAL, TOUR_HOME, clampStop, stopAt, keyAct, cameraFor, reframe, placeCaption } from '../model/tour.js';
// The layer's markup comes from views/tour.js, handed in by app.js (a controller imports no view).
let V = null;
export const useTourViews = views => { V = views; };
import { SPRING, EASE, reduced, moveTo, play } from '../ui/motion.js';

const ROOT = () => document.documentElement;
const ID = { k: 1, x: 0, y: 0 };
const R = 12, PAD = 6; // the spotlight's corner radius, and its space round the part
let T = null;

// ---- Start and end ----------------------------------------------------------------------------------------

// The t key, the keys dialog and window.of.tour(stop). On the demo engine it starts here; on a real page it reloads on the demo.
export function tour(stop = 1) {
  const n = clampStop(stop), loc = globalThis.location;
  if (T) return enter(n);
  if (new URLSearchParams(loc.search).has('demo')) return startTour(n);
  set(KEYS.tourFrom, loc.search + loc.hash, session());
  loc.href = `${loc.pathname}?demo&tour=${n}${TOUR_HOME}`;
}

// The page asks for this before its first draw when the address has ?tour: the page stays hidden until the tour shows it.
export function tourBoot() { S.outcomesPage = true; ROOT().classList.add('tour-boot'); }

export async function startTour(n = 1) {
  if (T) return enter(clampStop(n));
  const fromBoot = ROOT().classList.contains('tour-boot');
  const layer = document.createElement('div');
  layer.className = 'tour'; layer.setAttribute('role', 'dialog'); layer.setAttribute('aria-modal', 'true'); layer.setAttribute('aria-label', 'Tour');
  layer.innerHTML = V.tourLayerHtml();
  const q = s => layer.querySelector(s);
  T = { n: 0, gen: 0, layer, cap: q('.tour-cap'), spot: q('.tour-spot'), vig: q('.tour-vig'), dots: [...layer.querySelectorAll('.tour-dots i')],
    fx: q('.tour-fx'), said: q('#tour-said'), anchor: null, cam: { ...ID }, box: null, live: [], ret: document.activeElement };
  layer.style.opacity = '0'; T.spot.hidden = true; // nothing of the layer is seen until the page under it is skeleton and the spotlight is placed
  T.parts = Object.fromEntries([...T.spot.children].map(e => [e.className.replace('tour-', '').replace(' ', '-'), e]));
  document.body.append(layer);
  addEventListener('keydown', onKey, true); layer.addEventListener('click', onClick);
  addEventListener('resize', onResize);
  if (!S.tickets) { // the sample did not load: say so, with the way out
    ROOT().classList.remove('tour-boot'); layer.classList.add('err'); layer.style.opacity = '';
    T.cap.innerHTML = V.tourErrorHtml(S.error ?? 'Outcome Factory did not answer');
    place(null); T.cap.querySelector('[data-main]')?.focus();
    return;
  }
  // From a page in view: it dips out, comes back as skeleton. From a fresh load it is hidden already.
  const app = document.querySelector('.app');
  if (!fromBoot) await play(app, [{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: EASE.in, fill: 'forwards' });
  ROOT().classList.add('tour-on');
  S.outcomesPage = true;
  if (!currentHash().startsWith(TOUR_HOME)) { T.from ??= currentHash(); pushHash(TOUR_HOME); }
  await new Promise(ok => afterDraw(ok));
  if (!T) return;
  watch();
  skeleton(document);
  ROOT().classList.remove('tour-boot');
  app.getAnimations().forEach(a => a.cancel());
  // The page comes up from a little nearer, so the first stop is a camera settling, not a page appearing.
  T.cam = { k: 1.06, x: -innerWidth * 0.03, y: -innerHeight * 0.03 };
  setCam(T.cam);
  play(app, [{ opacity: 0 }, { opacity: 1 }], { duration: 600, easing: EASE.out });
  enter(clampStop(n), { first: true }); // places the spotlight and the vignette at once, before anything awaits
  layer.style.opacity = '';
  play(layer, [{ opacity: 0 }, { opacity: 1 }], { duration: 500, easing: EASE.out });
}

export async function endTour() {
  if (!T) return;
  const t = T; t.gen++;
  const app = document.querySelector('.app'), url = new URL(location.href);
  const reload = url.searchParams.has('tour'); // the page was opened for the tour: leave the demo engine
  stopLive();
  removeEventListener('keydown', onKey, true); removeEventListener('resize', onResize);
  await Promise.all([play(t.layer, [{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: EASE.in, fill: 'forwards' }),
    play(app, [{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: EASE.in, fill: 'forwards' })]);
  if (reload) {
    const from = kept(KEYS.tourFrom, session()); remove(KEYS.tourFrom, session());
    url.searchParams.delete('tour'); url.searchParams.delete('demo');
    // Back to the saved page; with none, home (never the sample outcome's address, which a real engine does not have).
    const [search, hash] = from != null ? [from.split('#')[0], from.includes('#') ? `#${from.split('#')[1]}` : ''] : [url.search, t.from ?? ''];
    location.href = `${url.pathname}${search}${pageHash(hash)}`;
    return;
  }
  T.watch?.disconnect();
  S.outcomesPage = false;
  t.layer.remove();
  for (const e of document.querySelectorAll('.sk, .tour-real')) e.classList.remove('sk', 'tour-real');
  ROOT().classList.remove('tour-on', 'tour-boot');
  app.style.transform = '';
  T = null;
  if (t.from != null) replaceHash(pageHash(t.from));
  app.getAnimations().forEach(a => a.cancel());
  await play(app, [{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: EASE.out });
  (t.ret?.isConnected ? t.ret : document.querySelector('#main .rail-new'))?.focus?.({ preventScroll: true });
}

// An address to return to: a page's own hash, or home when there is none (a bare address would restore the sample outcome).
const pageHash = h => (h && h !== '#' && h !== '#/' && !h.startsWith(TOUR_HOME) ? h : '#/home');

// ---- Skeleton ---------------------------------------------------------------------------------------------
// A leaf is an element with text of its own, a picture, or a box with a fill of its own and no children (a cell). It becomes a bar.
const SCOPE = '#main, #tabs, #bar';
const REPLACED = 'svg, img, canvas, video, kbd, input, textarea, select, progress, .c';
const hasText = el => [...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim());
function leaf(el) {
  if (hasText(el) || el.matches(REPLACED)) return true;
  if (el.firstElementChild) return false;
  const cs = getComputedStyle(el);
  return cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.backgroundImage !== 'none';
}
function mark(el) {
  const inSvg = !!el.parentElement?.closest('svg');
  const real = !!el.closest('.tour-real');
  const want = !inSvg && !real && !el.closest('.sk:not(:scope)') && leaf(el);
  if (want !== el.classList.contains('sk')) el.classList.toggle('sk', want);
}
// Marks every leaf under root (an element or the document), root included.
function skeleton(root) {
  const scopes = root === document ? [...document.querySelectorAll(SCOPE)] : [root];
  for (const s of scopes) { if (s.matches?.(`:is(${SCOPE}) *`)) mark(s); for (const el of s.querySelectorAll('*')) mark(el); }
}
function watch() {
  T.watch = new MutationObserver(recs => {
    if (!T) return;
    // A redraw adds parts, changes text, or writes an element's class afresh (core/morph.js), which drops the marks: all three mark again.
    const deep = new Set(), flat = new Set();
    for (const r of recs) {
      if (r.type === 'childList') { if (r.target.nodeType === 1) deep.add(r.target); for (const n of r.addedNodes) if (n.nodeType === 1) deep.add(n); }
      else if (r.type === 'characterData') { if (r.target.parentElement) flat.add(r.target.parentElement); }
      else if (r.target.nodeType === 1) flat.add(r.target);
    }
    for (const el of deep) if (el.isConnected) skeleton(el);
    for (const el of flat) if (el.isConnected && !deep.has(el)) mark(el);
    // The part a stop is about was drawn again: the new one is the real one, and the spotlight follows it without a move.
    if (T.anchor && !T.anchor.isConnected && T.n) { real(find(stopAt(T.n))); snap(); }
    else if (T.anchor && !T.anchor.classList.contains('tour-real')) real(T.anchor);
  });
  for (const s of document.querySelectorAll(SCOPE)) T.watch.observe(s, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class'] });
}
function real(el) {
  for (const e of document.querySelectorAll('.tour-real')) if (e !== el) { e.classList.remove('tour-real'); skeleton(e); }
  T.anchor = el;
  if (!el) return;
  el.classList.add('tour-real');
  el.classList.remove('sk'); for (const e of el.querySelectorAll('.sk')) e.classList.remove('sk');
}

// ---- Geometry ---------------------------------------------------------------------------------------------
const box = el => { const r = el?.getBoundingClientRect(); return r && r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, width: r.width, height: r.height } : null; };
const inView = b => b && b.top >= 0 && b.left >= 0 && b.top + b.height <= innerHeight && b.left + b.width <= innerWidth;
// The part a stop is about: the first of its anchors that is on screen, else the first that exists.
function find(st) {
  const els = st.anchors.map(s => document.querySelector(s)).filter(Boolean);
  const now = camNow();
  return els.find(e => { const b = box(e); return b && inView(reframe(b, now, ID)); }) ?? els[0] ?? null; // judged as if the camera were still
}
// The camera as it is this instant, mid-move included (a box measured now is under this one, not under the one it is moving to).
function camNow() {
  const app = document.querySelector('.app'), t = app && getComputedStyle(app).transform;
  const m = t && t !== 'none' ? t.match(/matrix\(([^)]+)\)/)?.[1].split(',').map(Number) : null;
  return m ? { k: m[0], x: m[4], y: m[5] } : { ...ID };
}
const camCss = c => `translate(${c.x}px, ${c.y}px) scale(${c.k})`;
const setCam = c => { const app = document.querySelector('.app'); app.getAnimations().forEach(a => a.cancel()); app.style.transform = camCss(c); };

// The spotlight's parts for a box: corners move, edges move and stretch along their length, so the outline never distorts.
function spotFrames(b) {
  const { left: x, top: y, width: w, height: h } = b, ew = Math.max(0, w - 2 * R) / 100, eh = Math.max(0, h - 2 * R) / 100;
  const t = (X, Y, s = '') => ({ transform: `translate(${X}px, ${Y}px)${s}` });
  return {
    halo: t(x - 28, y - 28, ` scale(${(w + 56) / 100}, ${(h + 56) / 100})`),
    'c-tl': t(x, y), 'c-tr': t(x + w - R, y), 'c-bl': t(x, y + h - R), 'c-br': t(x + w - R, y + h - R),
    'e-t': t(x + R, y, ` scaleX(${ew})`), 'e-b': t(x + R, y + h - 2, ` scaleX(${ew})`),
    'e-l': t(x, y + R, ` scaleY(${eh})`), 'e-r': t(x + w - 2, y + R, ` scaleY(${eh})`),
  };
}
// The vignette: a small square with a soft hole, scaled up round the spotlight (a gradient loses nothing to scaling).
function vigFrame(b, end) {
  const cx = b.left + b.width / 2, cy = b.top + b.height / 2, d = Math.hypot(b.width, b.height) / 2;
  const s = Math.max(9, (d + 70) / 18) * (end ? 0.9 : 1); // the hole is 9% of 200px = 18px before scaling
  return { transform: `translate(${cx - 200}px, ${cy - 200}px) scale(${s})` };
}
// The spotlight's box: the part with room round it, kept inside the window (a part at the window's edge keeps its whole outline).
const pad = b => {
  if (!b) return b;
  // Whole pixels, so the corners and the edges meet without a seam.
  const l = Math.round(Math.max(4, b.left - PAD)), t = Math.round(Math.max(4, b.top - PAD));
  const r = Math.round(Math.min(innerWidth - 4, b.left + b.width + PAD)), btm = Math.round(Math.min(innerHeight - 4, b.top + b.height + PAD));
  return { left: l, top: t, width: r - l, height: btm - t };
};

function moveSpot(b, { spring = SPRING.morph, instant = false, end = false } = {}) {
  const f = spotFrames(b), v = vigFrame(b, end);
  if (instant || reduced.matches) {
    for (const [k, e] of Object.entries(T.parts)) { e.getAnimations().forEach(a => a.cancel()); Object.assign(e.style, f[k]); }
    T.vig.getAnimations().forEach(a => a.cancel()); Object.assign(T.vig.style, v);
    return Promise.resolve();
  }
  return Promise.all([...Object.entries(T.parts).map(([k, e]) => moveTo(e, f[k], { spring })), moveTo(T.vig, v, { spring: SPRING.gentle })]);
}

// The spotlight and the camera, put straight onto the part (a redraw or a resize): no move.
function snap() {
  if (!T?.anchor) return;
  const app = document.querySelector('.app');
  app.getAnimations().forEach(a => a.cancel());
  app.style.transform = ''; const flat = box(T.anchor);
  if (!flat) return;
  T.cam = T.n > TOUR_TOTAL ? { ...ID } : cameraFor(flat);
  app.style.transform = camCss(T.cam);
  T.box = pad(reframe(flat, ID, T.cam));
  moveSpot(T.box, { instant: true, end: T.n > TOUR_TOTAL });
  place(T.box, false);
}

// The words, beside the spotlight. The end's line sits in the middle of the window's height, beside the button it is about.
function place(b, animate = false) {
  const cap = T.cap;
  cap.style.width = '';
  let p;
  if (T.n > TOUR_TOTAL && b) { // the end: the line in the middle of the window's height, past the list, to the right of the button it is about
    const rail = document.querySelector('#main .rail')?.getBoundingClientRect();
    const left = Math.round(Math.max(b.left + b.width + 72, rail && rail.right < innerWidth / 2 ? rail.right + 64 : 0));
    cap.style.width = `${Math.max(280, Math.min(cap.offsetWidth, innerWidth - left - 32))}px`;
    const h = cap.offsetHeight;
    p = { left: Math.min(left, innerWidth - cap.offsetWidth - 24), top: Math.max(24, Math.round((innerHeight - h) / 2) - 20), side: 'right' };
  } else p = placeCaption(b, { width: cap.offsetWidth, height: cap.offsetHeight }, { width: innerWidth, height: innerHeight });
  cap.dataset.side = p.side;
  const to = { transform: `translate(${p.left}px, ${p.top}px)` };
  if (animate) return moveTo(cap, to, { spring: SPRING.soft });
  cap.getAnimations().forEach(a => a.cancel()); Object.assign(cap.style, to);
}

// ---- Steps ------------------------------------------------------------------------------------------------

async function enter(n, { first = false } = {}) {
  if (!T || T.layer.classList.contains('err')) return;
  const g = ++T.gen, was = T.n, st = stopAt(n);
  const alive = () => T && T.gen === g;
  T.n = n;
  stopLive();
  T.layer.classList.remove('wait');
  T.layer.classList.toggle('end', !!st.end);
  T.dots.forEach((d, i) => { d.className = i < n - 1 ? 'past' : i === n - 1 ? 'on' : ''; });
  // The words of the step before lift away while the spotlight moves.
  const out = was && T.cap.firstChild ? play(T.cap, [{ opacity: 1, transform: T.cap.style.transform }, { opacity: 0, transform: `${T.cap.style.transform} translateY(-10px)` }], { duration: 200, easing: EASE.in, fill: 'forwards' }) : Promise.resolve();

  if (reduced.matches) { await out; if (!alive()) return; } // without motion the words go first, so old words never sit on the new part
  // The part, made real, and where it will be once the camera has moved.
  const el = find(st);
  if (el && !inView(box(el))) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const prev = T.anchor;
  real(el);
  const seen = box(el);
  const flat = seen && reframe(seen, camNow(), ID);
  const cam = st.end || !flat ? { ...ID } : cameraFor(flat);
  const b = flat && pad(reframe(flat, ID, cam));
  T.box = b;
  T.said.textContent = `${st.title} ${st.words}`.trim();

  // The camera and the spotlight move together. The first stop's spotlight closes in on the part from a wider box.
  const app = document.querySelector('.app');
  if (reduced.matches) setCam(cam); else moveTo(app, { transform: camCss(cam) }, { spring: SPRING.gentle });
  T.cam = cam;
  T.spot.hidden = !b;
  if (b && first) {
    moveSpot({ left: b.left - 60, top: b.top - 40, width: b.width + 120, height: b.height + 80 }, { instant: true });
    play(T.spot, [{ opacity: 0 }, { opacity: 1 }], { duration: 500, easing: EASE.out, delay: 200 });
  }
  if (b && first) delay(260).then(() => alive() && moveSpot(b, { spring: SPRING.soft }));
  else if (b) moveSpot(b, { end: st.end });
  if (el && el !== prev) play(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 420, delay: first ? 520 : 300, easing: EASE.out });
  if (prev?.isConnected && prev !== el) play(prev, [{ opacity: 0 }, { opacity: 1 }], { duration: 380, easing: EASE.out }); // the part before dissolves into skeleton
  if (reduced.matches && b) play(T.spot, [{ opacity: 0 }, { opacity: 1 }], { duration: 180 });

  await out;
  if (!alive()) return;
  // The new words, placed while unseen, then landing word by word as the spotlight settles.
  T.cap.innerHTML = V.tourCapHtml(st);
  T.cap.getAnimations().forEach(a => a.cancel());
  T.cap.style.opacity = '';
  place(b);
  // The part comes alive as the spotlight lands on it.
  if (el && st.alive) live(st.alive, el, g, first ? 900 : 380);
  const ws = [...T.cap.querySelectorAll('.tour-t .w')], sub = T.cap.querySelector('.tour-say'), btns = T.cap.querySelector('.tour-btns');
  const lead = first ? 700 : st.end ? 260 : 160;
  const per = st.end ? 70 : 45;
  const lands = ws.map((w, i) => play(w, [{ opacity: 0, transform: `translateY(${st.end ? 22 : 14}px)` }, { opacity: 1, transform: 'none' }], { spring: SPRING.soft, delay: lead + i * per }));
  const after = lead + ws.length * per;
  if (sub) lands.push(play(sub, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 500, delay: after + 120, easing: EASE.out }));
  lands.push(play(btns, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 450, delay: after + 360, easing: EASE.out }));
  T.cap.querySelector('[data-main]')?.focus({ preventScroll: true });
  await Promise.all(lands);
  if (!alive()) return;
  await delay(500);
  if (alive()) T.layer.classList.add('wait'); // now it waits for the person: the main button breathes
}

const delay = ms => new Promise(ok => setTimeout(ok, reduced.matches ? Math.min(ms, 120) : ms));

// ---- The part comes alive ---------------------------------------------------------------------------------
// Each is a small true motion of that part: what it does in use, played once (or breathing while the stop waits).
function stopLive() {
  for (const f of T?.live ?? []) f();
  if (T) T.live = [];
  T?.fx.replaceChildren();
}
// lead: when the spotlight arrives, in ms from now. Each motion is set now (held in its first frame) and plays from then, so the
// part never shows its resting state first and then jumps back to play.
function live(kind, el, g, lead) {
  const keep = f => T.live.push(f);
  const later = (f, ms) => { const t = setTimeout(f, reduced.matches ? 0 : ms); keep(() => clearTimeout(t)); };
  if (kind === 'press') { // its key is pressed: New outcome is one key away
    const k = el.querySelector('kbd');
    const press = () => k && play(k, [{ transform: 'none' }, { transform: 'translateY(2px) scale(.9)', offset: 0.3 }, { transform: 'none' }], { duration: 460, easing: EASE.out });
    later(press, lead + 150); later(press, lead + 1250);
  }
  if (kind === 'fill') { // its cells fill to where it is, one turn at a time, and the count follows
    const cells = [...el.querySelectorAll('.cells .c')], n = el.querySelector('.n'), text = n?.textContent ?? '';
    const [done, all] = text.split('/').map(Number);
    let d = 0;
    cells.forEach((c, i) => {
      const at = lead + 120 + i * 120;
      play(c, [{ opacity: 0, transform: 'scale(.2)' }, { opacity: 1, transform: 'none' }], { spring: SPRING.bouncy, delay: at });
      if (n && c.classList.contains('d') && Number.isFinite(all)) later(() => { if (T?.gen === g) n.textContent = `${++d}/${all}`; }, at + 90);
    });
    if (n && Number.isFinite(done)) { n.textContent = `0/${all}`; keep(() => { n.textContent = text; }); }
  }
  if (kind === 'pulse') { // the count of what needs you calls, until you go on
    // An animation, not a class: a redraw writes the page's classes afresh, and would stop it.
    const b = el.querySelector('.ns-top b') ?? el.querySelector('span');
    const a = !reduced.matches && b?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.3)', offset: 0.16 }, { transform: 'scale(.96)', offset: 0.36 }, { transform: 'scale(1)', offset: 0.52 }, { transform: 'scale(1)' }],
      { duration: 1800, iterations: Infinity, easing: 'ease-out', delay: lead + 100 });
    if (a) keep(() => a.cancel());
  }
  if (kind === 'land') { // something it learned lands in Learning
    const text = (S.lessons ?? []).filter(l => l.state === 'proposed').sort((a, b) => b.since - a.since)[0]?.text ?? 'Pick the option that can be undone when two are close';
    const chip = document.createElement('span'); chip.className = 'tour-chip'; chip.append(document.createElement('i'), document.createElement('span')); chip.lastChild.textContent = text;
    T.fx.append(chip);
    const c = T.cap.getBoundingClientRect(), to = el.getBoundingClientRect();
    const sx = c.left, sy = c.bottom + 28, cw = chip.offsetWidth, ch = chip.offsetHeight;
    const tx = to.left + to.width / 2 - cw / 2, ty = to.top + to.height / 2 - ch / 2;
    const mx = (sx + tx) / 2 + 40, my = Math.min(sy, ty) - 10;
    chip.style.transform = `translate(${sx}px, ${sy}px)`;
    (async () => {
      await play(chip, [{ opacity: 0, transform: `translate(${sx}px, ${sy + 12}px) scale(.9)` }, { opacity: 1, transform: `translate(${sx}px, ${sy}px)` }], { spring: SPRING.soft, delay: lead + 900 });
      if (T?.gen !== g) return;
      await delay(650);
      if (T?.gen !== g) return;
      chip.style.opacity = '0';
      await play(chip, [
        { transform: `translate(${sx}px, ${sy}px) scale(1)`, opacity: 1 },
        { transform: `translate(${mx}px, ${my}px) scale(.7)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${tx}px, ${ty}px) scale(.12)`, opacity: 0 },
      ], { duration: 900, easing: EASE.inOut });
      if (T?.gen !== g) return;
      play(T.parts.halo, [{ opacity: 1, transform: T.parts.halo.style.transform }, { opacity: 0.2, transform: `${T.parts.halo.style.transform} scale(1.25)` }, { opacity: 1, transform: T.parts.halo.style.transform }],
        { duration: 800, easing: EASE.out });
    })();
  }
}

// ---- Input ------------------------------------------------------------------------------------------------

function act(a) {
  if (!T) return;
  if (a === 'end') return endTour();
  if (a === 'again') return enter(1);
  if (a === 'next' && T.n <= TOUR_TOTAL) return enter(T.n + 1);
  if (a === 'back' && T.n > 1) return enter(T.n - 1);
}
function onClick(e) {
  const b = e.target.closest('[data-tour]');
  if (b) { e.preventDefault(); return act(b.dataset.tour); }
}
// The tour's keys are the only page keys while it runs: Return and the arrows go on and back, Esc ends it, R starts again at the end.
// Tab moves between its buttons; a focused button takes Return and Space itself.
function onKey(e) {
  if (!T || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'Tab') { // focus stays in the tour
    const bs = [...T.layer.querySelectorAll('button')].filter(b => b.offsetParent);
    const i = bs.indexOf(document.activeElement);
    e.preventDefault(); bs[(i + (e.shiftKey ? -1 : 1) + bs.length) % bs.length]?.focus();
    return;
  }
  e.stopPropagation();
  const onButton = document.activeElement?.closest?.('.tour button') && (e.key === 'Enter' || e.key === ' ');
  if (onButton) return; // the button's own click acts
  const a = T.layer.classList.contains('err') ? (e.key === 'Escape' ? 'end' : null) : keyAct(e.key, T.n);
  e.preventDefault();
  if (a && !e.repeat) act(a);
}
// Take the tour, in the keys dialog: the dialog closes and the tour starts.
on('click', e => { if (e.target.closest?.('[data-tour-start]')) { toggleHelp(false); tour(1); } });

let rz = 0;
function onResize() { cancelAnimationFrame(rz); rz = requestAnimationFrame(() => { if (!T) return; real(find(stopAt(T.n || 1))); snap(); }); }
