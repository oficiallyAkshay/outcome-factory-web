// The stop sign, pure. A sign is an outcome parked in its tracker's Backlog: the engine sends `signed` on every ticket and, on an
// outcome head, `holdsWork` when it is signed and nothing that links into it is open. A sign holds the outcome and every card
// after it along the links. Only an outcome carries a sign, never a line or a ticket.

// The post stands above a signed card's top-left corner, outside the card's own box (card.css .oc-sign), so the card keeps its
// place in its row. The graph counts this room above the card when it keeps cards apart and when it draws the held zone.
export const SIGN_ROOM = 56;
// A signed card's box with its post: what keeps another card off the post, and what the held zone goes around.
export const withPost = (p, z) => ({ p: { x: p.x, y: p.y - SIGN_ROOM }, z: { w: z.w, h: z.h + SIGN_ROOM } });

// The graph's held zones: one per signed outcome card, around it, its post and every card it holds. A card held by two signs
// belongs to the nearer one, so a later sign on the same chain keeps its own zone. A zone never covers a card it does not hold.
// When two zones' boxes would cross, each zone
// is drawn as one box per card instead, and those never cross, since cards (and posts) never do.
// nodes: [{ id, signed, holdsWork }], links: [{ source, target }] (target waits on source), pos/size: Maps of id -> {x,y} / {w,h}.
export const ZONE = { pad: 24, top: 32, bottom: 24, tight: 10, gap: 16 }; // gap: the least room between a zone's edge and a card beside it
export function signZones(nodes, links, pos, size) {
  const signed = nodes.filter(n => n.signed && pos.has(n.id)), taken = new Set(signed.map(n => n.id));
  const next = new Map();
  for (const l of links) (next.get(l.source) ?? next.set(l.source, []).get(l.source)).push(l.target);
  const zones = signed.map(n => ({ id: n.id, holds: !!n.holdsWork, cards: [n.id] }));
  // Nearest sign first: every zone grows one step at a time, so a card goes to the sign with the shortest path to it.
  let fronts = zones.map(z => [z.id]);
  while (fronts.some(f => f.length)) {
    fronts = fronts.map((f, i) => {
      const nx = [];
      for (const x of f) for (const t of next.get(x) ?? []) if (!taken.has(t) && pos.has(t)) { taken.add(t); zones[i].cards.push(t); nx.push(t); }
      return nx;
    });
  }
  const boxOf = id => (taken.has(id) && signed.some(n => n.id === id) ? withPost(pos.get(id), size.get(id)) : { p: pos.get(id), z: size.get(id) });
  const box = (ids, pad, top, bottom) => {
    const bs = ids.map(boxOf);
    const x0 = Math.min(...bs.map(b => b.p.x)) - pad, y0 = Math.min(...bs.map(b => b.p.y)) - top;
    const x1 = Math.max(...bs.map(b => b.p.x + b.z.w)) + pad, y1 = Math.max(...bs.map(b => b.p.y + b.z.h)) + bottom;
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  };
  const cross = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  // A zone covers only its own cards: when one box would also cover a card it does not hold, it is drawn as one box per run of
  // its cards in a column, each run cut before a card of another. The signed card's box comes first: it carries the name.
  const zoneBox = ids => box(ids, ZONE.pad, ZONE.top, ZONE.bottom);
  for (const z of zones) {
    const out = [...pos.keys()].filter(id => size.has(id) && !z.cards.includes(id)).map(boxOf).map(b => ({ x: b.p.x, y: b.p.y, w: b.z.w, h: b.z.h }));
    const clear = r => !out.some(o => cross(r, o));
    if (clear(zoneBox(z.cards))) { z.rects = [zoneBox(z.cards)]; continue; }
    const cols = new Map(), runs = [];
    for (const id of z.cards) (cols.get(pos.get(id).x) ?? cols.set(pos.get(id).x, []).get(pos.get(id).x)).push(id);
    for (const ids of cols.values()) {
      let run = [];
      for (const id of ids.sort((a, b) => pos.get(a).y - pos.get(b).y)) {
        if (run.length && !clear(zoneBox([...run, id]))) { runs.push(run); run = []; }
        run.push(id);
      }
      runs.push(run);
    }
    z.rects = runs.sort((a, b) => b.includes(z.id) - a.includes(z.id)).map(zoneBox);
  }
  // corner: the top-left of the signed card's own room, where the zone's name sits. The layout keeps that room clear of every
  // card outside the zone; the zone's first box can reach higher (a held card further on sits higher) and an outside card can sit in its corner.
  for (const z of zones) { const s = zoneBox([z.id]); z.corner = { x: s.x, y: s.y }; }
  if (zones.some((a, i) => zones.some((b, j) => j > i && a.rects.some(r => b.rects.some(s => cross(r, s))))))
    for (const z of zones) { z.tight = true; z.rects = z.cards.map(id => box([id], ZONE.tight, ZONE.tight, ZONE.tight)); }
  return zones;
}
