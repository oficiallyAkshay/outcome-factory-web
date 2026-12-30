// Leaf: whether the engine is away. core/away.js sets it; core/times.js reads it (a read waiting then is no timeout); the bar names it.
let on = false, hook = null;
export const setAway = (v) => { const was = on; on = !!v; if (was !== on) hook?.(); };
export const isAway = () => on;
// One listener: the page asks the bar to draw again when the engine goes away and when it is back.
export const watchAway = (f) => { hook = f; };
