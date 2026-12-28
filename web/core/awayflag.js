// Leaf: whether the engine is away. core/away.js sets it; core/times.js reads it (a read waiting then is no timeout).
let on = false;
export const setAway = (v) => { on = !!v; };
export const isAway = () => on;
