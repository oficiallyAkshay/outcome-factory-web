// Motion for the tour, copied from the first-run guide (mac/onboarding/motion.js): spring easings sampled into CSS linear(),
// and a move helper on the Web Animations API. Everything moves with transform and opacity. Under prefers-reduced-motion every
// move is a short fade with no travel.

export const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') ?? { matches: false };
const hasLinear = !!globalThis.CSS?.supports?.('transition-timing-function', 'linear(0, 1)');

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
export const SPRING = { soft: spring(120, 20), snappy: spring(260, 26), bouncy: spring(200, 16), gentle: spring(90, 19), morph: spring(150, 21) };
export const EASE = { out: 'cubic-bezier(.16,1,.3,1)', inOut: 'cubic-bezier(.65,0,.35,1)', in: 'cubic-bezier(.5,0,.75,0)' };

// Moves an element from where it is now (mid-flight included) to `to`, and leaves it there: the end state is written to its style,
// so a later redraw or a cancelled move never snaps back. opts: { spring, duration, easing, delay }.
export function moveTo(el, to, opts = {}) {
  if (!el) return Promise.resolve();
  const from = {};
  const cs = getComputedStyle(el);
  for (const k of Object.keys(to)) from[k] = cs[k];
  el.getAnimations().forEach(a => a.cancel());
  Object.assign(el.style, to);
  return play(el, [from, to], opts);
}

// Plays keyframes once, and resolves when they end (or are cancelled). Nothing is kept: set the end state in the style yourself.
export function play(el, frames, opts = {}) {
  if (!el?.animate) return Promise.resolve();
  const o = { ...opts };
  if (o.spring) { Object.assign(o, o.spring); delete o.spring; }
  if (reduced.matches) {
    // No travel: only opacity changes, quickly.
    const fade = frames.map(f => ('opacity' in f ? { opacity: f.opacity } : {}));
    if (!fade.some(f => 'opacity' in f)) return Promise.resolve();
    Object.assign(o, { duration: Math.min(o.duration ?? 200, 180), easing: 'linear', delay: Math.min(o.delay ?? 0, 120) });
    frames = fade;
  }
  const a = el.animate(frames, { fill: 'backwards', ...o });
  // A real-time end, as in the guide: a covered or hidden window draws no frames, so finished would never come and the tour would
  // stall. The deadline ends the move on time; frames, when they come, end it first.
  const span = (o.delay ?? 0) + (o.duration ?? 0) * (Number.isFinite(o.iterations) ? o.iterations : 1) + (o.endDelay ?? 0);
  return new Promise(ok => {
    const t = setTimeout(() => { try { a.finish(); } catch { a.cancel(); } ok(); }, span + 40);
    a.finished.then(() => { clearTimeout(t); ok(); }, () => { clearTimeout(t); ok(); });
  });
}
