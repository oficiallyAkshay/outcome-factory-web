// Points along an SVG path made of M, L and C commands (absolute), 40 per segment: what a test needs to say where a line runs.
export function pathPoints(d) {
  const tok = String(d).match(/[MLC]|-?[\d.]+(?:e-?\d+)?/g) ?? [], out = [];
  let i = 0, cmd = null, at = [0, 0];
  const num = () => Number(tok[i++]);
  while (i < tok.length) {
    if (/[MLC]/.test(tok[i])) cmd = tok[i++];
    if (cmd === 'M') { at = [num(), num()]; out.push(at); cmd = 'L'; continue; }
    if (cmd === 'L') { const b = [num(), num()]; for (let k = 1; k <= 40; k++) out.push([at[0] + (b[0] - at[0]) * k / 40, at[1] + (b[1] - at[1]) * k / 40]); at = b; continue; }
    if (cmd === 'C') {
      const p1 = [num(), num()], p2 = [num(), num()], b = [num(), num()];
      for (let k = 1; k <= 40; k++) { const t = k / 40, u = 1 - t; out.push([0, 1].map(j => u * u * u * at[j] + 3 * u * u * t * p1[j] + 3 * u * t * t * p2[j] + t * t * t * b[j])); }
      at = b; continue;
    }
    i++;
  }
  return out;
}
