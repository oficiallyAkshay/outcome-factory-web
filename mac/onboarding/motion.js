// Motion for the guide: spring easings, a cancellable clock, and small helpers on top of the Web Animations API.
// Everything moves with transform and opacity. Under prefers-reduced-motion every move becomes a short cross-fade.

export const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const hasLinear = CSS.supports('transition-timing-function', 'linear(0, 1)');

// A damped spring sampled into a CSS linear() easing. Returns { easing, duration }.
const cache = new Map();
export function spring(stiffness = 170, damping = 22, mass = 1) {
  const key = `${stiffness}/${damping}/${mass}`;
  if (cache.has(key)) return cache.get(key);
  let x = 0, v = 0, t = 0;
  const dt = 1 / 240, pts = [];
  while (t < 3) {
    const a = (-stiffness * (x - 1) - damping * v) / mass;
    v += a * dt; x += v * dt; t += dt;
    pts.push(x);
    if (Math.abs(x - 1) < 0.0006 && Math.abs(v) < 0.006 && t > 0.1) break;
  }
  const n = 48, step = Math.max(1, Math.floor(pts.length / n));
  const s = [0]; for (let i = step; i < pts.length; i += step) s.push(+pts[i].toFixed(4)); s.push(1);
  const out = hasLinear ? { easing: `linear(${s.join(', ')})`, duration: Math.round(t * 1000) } : { easing: 'cubic-bezier(.2,.9,.25,1)', duration: Math.round(t * 800) };
  cache.set(key, out);
  return out;
}
export const SPRING = { soft: spring(120, 20), snappy: spring(260, 26), bouncy: spring(200, 16), gentle: spring(90, 19) };
export const EASE = { out: 'cubic-bezier(.16,1,.3,1)', inOut: 'cubic-bezier(.65,0,.35,1)', in: 'cubic-bezier(.5,0,.75,0)' };

// The clock every beat runs on. abort() cancels whatever is waiting; rush() plays the rest of the current beat fast.
// Every move also has a real-time deadline: a window behind others gets no frames, so its animations never report
// finished. The deadline ends the move on time anyway (end state kept), so the film keeps to real time and shows
// the right frame when it is drawn again. Nothing here waits on a frame.
export class Clock {
  constructor() { this.gen = 0; this.fast = 1; this.live = new Map(); this.timers = new Set(); }
  abort() { this.gen++; this.fast = 1; for (const end of [...this.live.values()]) end(); this.live.clear(); for (const t of [...this.timers]) t.fire(); this.timers.clear(); }
  rush(on = true) {
    const was = this.fast; this.fast = on ? 6 : 1;
    for (const [a, end] of this.live) { a.playbackRate = this.fast; end.rescale(was, this.fast); }
    if (on) for (const t of [...this.timers]) t.fire();
  }
  check(g) { if (g !== this.gen) throw new Aborted(); }
  wait(ms) {
    const g = this.gen;
    return new Promise((ok, no) => {
      const t = { fire: () => { clearTimeout(t.id); this.timers.delete(t); g === this.gen ? ok() : no(new Aborted()); } };
      t.id = setTimeout(t.fire, ms / this.fast);
      this.timers.add(t);
    });
  }
  // el.animate with the clock's speed; resolves when done (rejects if aborted). Keeps the end state.
  anim(el, frames, opts = {}) {
    if (!el) return Promise.resolve();
    const g = this.gen;
    const o = typeof opts === 'number' ? { duration: opts } : { ...opts };
    if (o.spring) { Object.assign(o, o.spring); delete o.spring; }
    // Reduced motion: no pans, zooms or flights. Only opacity cross-fades; a move with no fade lands at once.
    let play = frames;
    if (reduced.matches && Array.isArray(frames)) {
      play = frames.map(f => Object.fromEntries(Object.entries(f).filter(([k]) => k !== 'transform')));
      if (!play.some(f => Object.keys(f).some(k => !['offset', 'easing', 'composite'].includes(k)))) o.duration = 0;
      o.duration = Math.min(o.duration ?? 300, 240); o.delay = Math.min(o.delay ?? 0, 120); o.easing = 'linear';
    }
    o.fill = o.fill ?? 'both';
    const a = el.animate(play, o);
    a.playbackRate = this.fast;
    const span = (o.delay ?? 0) + (o.duration ?? 0) * (Number.isFinite(o.iterations) ? o.iterations : 1) + (o.endDelay ?? 0);
    return new Promise((ok, no) => {
      let due = performance.now() + span / this.fast, t;
      const end = () => {
        if (this.live.get(a) !== end) return;
        clearTimeout(t); this.live.delete(a);
        try { a.finish(); } catch {}
        try { a.commitStyles(); } catch {}
        a.cancel();
        keepEnd(el, frames); // the end state, written out: commitStyles does not always take in WebKit
        g === this.gen ? ok() : no(new Aborted());
      };
      end.rescale = (from, to) => { const left = Math.max(0, due - performance.now()) * from / to; due = performance.now() + left; clearTimeout(t); t = setTimeout(end, left + 40); };
      this.live.set(a, end);
      t = setTimeout(end, span / this.fast + 40); // frames normally finish it first; this is the backstop
      a.finished.then(end, end);
    });
  }
  all(list) { return Promise.all(list); }
}
export class Aborted extends Error {}

// Writes the last keyframe's values onto the element as inline styles.
function keepEnd(el, frames) {
  const last = Array.isArray(frames) ? frames[frames.length - 1] : null;
  if (!last) return;
  for (const [k, v] of Object.entries(last)) if (!['offset', 'easing', 'composite'].includes(k)) el.style[k] = String(v);
}
// Ends every animation under a root: finite ones jump to their end, endless ones (a pulse, a spinner) are cancelled.
export function settleAll(root) {
  for (const a of root.getAnimations?.({ subtree: true }) ?? []) {
    try { (a.effect?.getComputedTiming?.().endTime ?? 0) === Infinity ? a.cancel() : a.finish(); } catch { try { a.cancel(); } catch {} }
  }
}

// Writes text into an element one character at a time; resolves when done.
export async function type(clock, el, text, perChar = 22) {
  if (reduced.matches) { el.textContent = text; return; }
  el.textContent = '';
  const g = clock.gen;
  for (let i = 1; i <= text.length; i++) {
    if (g !== clock.gen) throw new Aborted();
    el.textContent = text.slice(0, i);
    if (clock.fast > 1) { el.textContent = text; break; }
    await new Promise(r => setTimeout(r, perChar * (text[i - 1] === ' ' ? 0.6 : 1)));
  }
}

// The box of an element relative to another (both measured now).
export function boxIn(el, root) {
  const a = el.getBoundingClientRect(), b = root.getBoundingClientRect();
  return { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height };
}

// Splits text into word spans for staggered reveals.
export function words(el, text) {
  el.textContent = '';
  return text.split(' ').map((w, i, all) => {
    const s = document.createElement('span'); s.className = 'w'; s.textContent = w;
    el.append(s); if (i < all.length - 1) el.append(' ');
    return s;
  });
}
