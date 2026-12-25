// The outcome tree: an outcome's tickets hold outcomes of their own, at any depth. byOut (or outById) maps an outcome id to its
// outcome. The one walk is here; every "at any depth" question on the page (the card, the rail, the panes, the graph) asks it. Pure.

// The child outcome a ticket of o stands for, or null.
const sub = (o, byOut, k) => (byOut[k.id] && byOut[k.id] !== o ? byOut[k.id] : null);

// An outcome and every outcome under it, at any depth, each once: itself first (post: itself last). kids: which of an
// outcome's tickets the walk follows (the card leaves out the cancelled ones).
export function outcomesBelow(o, { byOut = {}, kids = x => x.kids ?? [], post = false, seen = new Set() } = {}) {
  if (seen.has(o.id)) return []; seen.add(o.id);
  const below = kids(o).flatMap(k => { const c = sub(o, byOut, k); return c ? outcomesBelow(c, { byOut, kids, post, seen }) : []; });
  return post ? [...below, o] : [o, ...below];
}

// The ids of every ticket an outcome owns: its own tickets, and those of each outcome under it, at any depth.
export const ownedIds = (o, outById = {}) => new Set(outcomesBelow(o, { byOut: outById }).flatMap(x => (x.kids ?? []).map(k => k.id)));

// An outcome that holds outcomes counts the tickets under its child outcomes, at any depth: its marks, and whether it is moving,
// say what the whole of it is doing. The tickets that are not outcomes themselves.
export const deepKids = (o, { byOut = {}, seen = new Set(), kids = x => x.kids } = {}) => {
  if (seen.has(o.id)) return [];
  seen.add(o.id);
  return kids(o).flatMap(k => (sub(o, byOut, k) ? deepKids(byOut[k.id], { byOut, seen, kids }) : [k]));
};
export const holdsOutcomes = (o, byOut = {}) => o.kids.some(k => sub(o, byOut, k));
// The running tickets of the whole map, built once per map (not once per outcome or per row).
const liveSets = new WeakMap();
export const liveIds = byOut => { let s = liveSets.get(byOut); if (!s) liveSets.set(byOut, s = new Set(Object.values(byOut).flatMap(x => x.live.map(l => l.t.id)))); return s; };
export const isMoving = (o, { byOut = {} } = {}) => { if (o.live.length > 0) return true; if (!holdsOutcomes(o, byOut)) return false; const live = liveIds(byOut); return deepKids(o, { byOut }).some(k => live.has(k.id)); };
// The questions that wait on you under an outcome: its own tickets, and the tickets under its child outcomes.
export const asksOf = (o, { byOut = {} } = {}) => {
  if (!holdsOutcomes(o, byOut)) return o.asks;
  const waiting = deepKids(o, { byOut }).filter(t => t.stage === 'waiting');
  return [...new Map([...o.asks, ...waiting].map(t => [t.id, t])).values()];
};
