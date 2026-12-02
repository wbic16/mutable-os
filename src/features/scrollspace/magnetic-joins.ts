import type { CanvasBounds } from '../../reactive-editor/workspace-presentation';
import type { Group } from './composition';

type Pair = Group['joins'][number];
export const defaultMagneticRadius = 48;
export function thresholds(radius: number) {
  return { snap: radius / 4, release: (radius * 3) / 8 };
}

// The stable edge identities survive further cuts, including a cut of the original upper Section.
export function indexEdges(g: Group) {
  return {
    sections: new Map(g.sections.map((s) => [s.id, s])),
    mates: new Map(g.cuts.map((c) => [c.upperEdge, c.lowerEdge])),
    above: new Map(g.joins.map((j) => [j.b, j.a])),
    below: new Map(g.joins.map((j) => [j.a, j.b])),
  };
}

export interface Attraction extends Pair {
  bounds: CanvasBounds;
  snapped: boolean;
  original: boolean;
}

export function attract(
  id: string,
  raw: CanvasBounds,
  scale: number,
  radius: number,
  index: ReturnType<typeof indexEdges>,
  visible: readonly string[],
  bounds: (id: string) => CanvasBounds | undefined,
  latch?: Pair,
): Attraction | undefined {
  const moving = index.sections.get(id);
  if (!moving) return;
  const { snap, release } = thresholds(radius);
  let best: Attraction | undefined,
    bestScore = Infinity;
  function consider(a: string, b: string, dx: number, dy: number, original: boolean) {
    const distance = Math.hypot(dx, dy) * scale;
    if (distance >= radius) return;
    // Once the user pulls a confirmed seam apart, give them the full displacement.
    // A return to the inner capture band can pick the same edge up again.
    if (index.below.get(a) === b && distance > snap && !(latch?.a === a && latch.b === b)) return;
    const held = latch?.a === a && latch.b === b && distance <= release;
    const snapped = held || distance <= snap;
    // A latched seam wins until release. Within each band, prefer a historical mate at comparable distance.
    const score = (held ? -4 : snapped ? -2 : 0) + (distance / radius) * (original ? 0.75 : 1);
    if (score > bestScore || (score === bestScore && best && (a > best.a || (a === best.a && b >= best.b))))
      return;
    const t = Math.min(1, (radius - distance) / (radius - snap));
    const pull = snapped ? 1 : t ** (original ? 1.5 : 2.5);
    bestScore = score;
    best = { a, b, original, snapped, bounds: { ...raw, x: raw.x + dx * pull, y: raw.y + dy * pull } };
  }
  for (const other of visible) {
    const s = index.sections.get(other);
    if (!s || other === id) continue;
    const bottomFree = !index.below.has(other) || index.below.get(other) === id;
    const topFree = !index.above.has(other) || index.above.get(other) === id;
    if (!(s.bottom && moving.top && bottomFree) && !(s.top && moving.bottom && topFree)) continue;
    const box = bounds(other);
    if (!box) continue;
    if (s.bottom && moving.top && bottomFree)
      consider(
        other,
        id,
        box.x - raw.x,
        box.y + box.height - raw.y,
        index.mates.get(s.bottom) === moving.top,
      );
    if (s.top && moving.bottom && topFree)
      consider(
        id,
        other,
        box.x - raw.x,
        box.y - raw.height - raw.y,
        index.mates.get(moving.bottom) === s.top,
      );
  }
  return best;
}

// Insert the intact lower chain into the spatial reading sequence. Both facing ends are free.
export function connectEnds(g: Group, pair: Pair): Group {
  const below = new Map(g.joins.map((j) => [j.a, j.b]));
  const chain = new Set<string>();
  for (let id: string | undefined = pair.b; id; id = below.get(id)) chain.add(id);
  const proposed = g.proposed.filter((id) => !chain.has(id));
  proposed.splice(proposed.indexOf(pair.a) + 1, 0, ...chain);
  return { ...g, proposed, joins: [...g.joins, { a: pair.a, b: pair.b }] };
}
