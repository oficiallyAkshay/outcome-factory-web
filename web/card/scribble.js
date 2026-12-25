// The review's scribble: one pen line of even weight running round an infinity sign. It is whole from the first frame, then
// keeps it: the head draws on as the tail lets go. The study's settings: pace 2.1, trail .85, weight 1.3, tail fade 1.
// The animation frame loop runs only while a canvas.oc-anim is in the document and stops itself when none is left; wake() starts it
// again (the card's tick and its hover call it, and app.js may after a draw). The accent is read once per start and on `of:accent`.
const K = { speed: 2.1, len: .85, weight: 1.3, fade: 1 };

export function createScribble({ doc = globalThis.document, raf = f => requestAnimationFrame(f), caf = id => cancelAnimationFrame(id),
  reduce = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  readAccent = () => globalThis.getComputedStyle?.(doc.documentElement).getPropertyValue('--acc').trim() || '#E0A458', rand = Math.random } = {}) {
  const S = new WeakMap(); let id = null, last = 0, col = '#E0A458', listening = false;
  const canvases = () => doc.querySelectorAll('canvas.oc-anim');
  const refresh = () => { col = readAccent(); };
  // A flat infinity sign (a lemniscate), one even line: flat, never drawn on a ball. It is a whole sign from the first frame.
  const pt = ph => { const d = 1 + Math.sin(ph) ** 2; return [.92 * Math.cos(ph) / d, .92 * Math.sin(ph) * Math.cos(ph) / d, 1]; };
  const step = .008 * 2 * Math.PI / 2.4 * K.speed, keep = Math.max(4, Math.round(K.len * 2.4 / K.speed / .008));
  function drawOne(c, dt) {
    let p = S.get(c); if (!p) { const ph = rand() * 6.283; p = { ph, pts: Array.from({ length: keep }, (_, i) => pt(ph - (keep - i) * step)) }; S.set(c, p); }
    const n = Math.max(1, Math.round(dt / .008));
    for (let i = 0; i < n; i++) { p.ph += (dt / n) * 2 * Math.PI / 2.4 * K.speed; p.pts.push(pt(p.ph)); }
    if (p.pts.length > keep) p.pts.splice(0, p.pts.length - keep);
    const px = c.clientWidth || 23, W = Math.round(px * 2); if (c.width !== W) c.width = c.height = W;
    const g = c.getContext('2d'), m = W * .46, at = ([x, y]) => [W / 2 + x * m, W / 2 + y * m];
    g.clearRect(0, 0, W, W); g.strokeStyle = col; g.lineWidth = K.weight * W / px; g.lineCap = 'round'; g.lineJoin = 'round';
    for (let i = 1; i < p.pts.length; i++) { const z = (p.pts[i][2] ?? 1), near = .55 + .45 * z; g.globalAlpha = (1 - K.fade * (1 - i / p.pts.length)) * Math.max(.18, near); g.lineWidth = K.weight * W / px * (.7 + .5 * Math.max(0, z)); g.beginPath(); g.moveTo(...at(p.pts[i - 1])); g.lineTo(...at(p.pts[i])); g.stroke(); }
    g.globalAlpha = 1;
  }
  const frame = now => {
    const cs = canvases();
    if (!cs.length) { id = null; last = 0; return; } // none left: the loop ends here
    const dt = Math.min(.05, last ? (now - last) / 1000 : .016); last = now;
    for (const c of cs) drawOne(c, dt);
    id = raf(frame);
  };
  return {
    // Start the loop if a canvas is waiting and it is not running. Cheap to call: one querySelector when idle.
    wake() {
      if (id !== null) return false;
      if (!doc.querySelector('canvas.oc-anim')) return false;
      if (!listening) { listening = true; doc.addEventListener?.('of:accent', refresh); }
      refresh(); last = 0;
      if (reduce()) { for (const c of canvases()) drawOne(c, 0); return true; } // reduced motion: draw each canvas once per wake and queue no frame
      id = raf(frame); return true;
    },
    stop() { if (id !== null) { caf(id); id = null; last = 0; } },
    get running() { return id !== null; },
    refresh, frame,
  };
}
let shared = null;
// The page's one scribble, made on first use so importing the card never touches the document.
export const wakeScribble = () => (typeof document === 'undefined' ? false : (shared ??= createScribble()).wake());
