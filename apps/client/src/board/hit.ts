// Pure hit-testing: world point -> selection. Order of preference:
// stacks, highlighted (hint) targets, pieces, any known vertex / edge, explored hex.
import { hexId } from '@catan/shared';
import type { Point } from '@catan/shared';
import { HEX_SIZE, distance, hexAt, hexIdsOf, nearestEdge, nearestVertex } from './geometry';
import type { BoardSelection } from './types';
import { isKnownPlace, hexKnowledge } from './visibility';
import type { ExploredMap } from './visibility';

export interface StackPoint {
  id: string;
  x: number;
  y: number;
}

export interface HitContext {
  zoom: number;
  explored: ExploredMap;
  stacks: readonly StackPoint[];
  structureVertices: ReadonlySet<string>;
  roadEdges: ReadonlySet<string>;
  hintVertices: ReadonlySet<string>;
  hintEdges: ReadonlySet<string>;
  hintHexes: ReadonlySet<string>;
  hintStacks: ReadonlySet<string>;
  /** Explored non-sea hexes. When given, plain vertices / edges are only hoverable next to land. */
  landHexes?: ReadonlySet<string>;
}

/** Click radius in world units; grows when zoomed out so targets stay at least ~14 screen px wide. */
export function hitRadius(zoom: number, worldMin: number, screenMin: number): number {
  return Math.min(HEX_SIZE * 0.5, Math.max(worldMin, screenMin / zoom));
}

export function hitTest(p: Point, ctx: HitContext): BoardSelection | null {
  // 1. stacks (nearest within radius; hinted stacks get a bigger radius)
  const stackR = hitRadius(ctx.zoom, HEX_SIZE * 0.38, 18);
  let bestStack: StackPoint | undefined;
  let bestStackD = Infinity;
  for (const s of ctx.stacks) {
    const d = distance(p, s);
    const r = ctx.hintStacks.has(s.id) ? stackR * 1.25 : stackR;
    if (d <= r && d < bestStackD) {
      bestStack = s;
      bestStackD = d;
    }
  }
  if (bestStack) return { kind: 'stack', id: bestStack.id };

  const nv = nearestVertex(p);
  const ne = nearestEdge(p);
  const vR = hitRadius(ctx.zoom, HEX_SIZE * 0.3, 14);
  const eR = hitRadius(ctx.zoom, HEX_SIZE * 0.2, 11);

  // 2. highlighted targets win over everything else
  if (ctx.hintVertices.has(nv.id) && nv.dist <= vR * 1.4) return { kind: 'vertex', id: nv.id };
  if (ctx.hintEdges.has(ne.id) && ne.dist <= eR * 1.5) return { kind: 'edge', id: ne.id };

  // 3. pieces and known places
  if (ctx.structureVertices.has(nv.id) && nv.dist <= vR) return { kind: 'vertex', id: nv.id };
  if (ctx.roadEdges.has(ne.id) && ne.dist <= eR) return { kind: 'edge', id: ne.id };
  const touchesLand = (id: string) =>
    !ctx.landHexes || hexIdsOf(id).some((hx) => ctx.landHexes?.has(hx));
  if (nv.dist <= vR && isKnownPlace(ctx.explored, nv.id) && touchesLand(nv.id))
    return { kind: 'vertex', id: nv.id };
  if (ne.dist <= eR && isKnownPlace(ctx.explored, ne.id) && touchesLand(ne.id))
    return { kind: 'edge', id: ne.id };

  // 4. hexes (hinted hexes may also be unexplored, e.g. scouting targets)
  const id = hexId(hexAt(p));
  if (hexKnowledge(ctx.explored, id) !== 'unexplored' || ctx.hintHexes.has(id)) {
    return { kind: 'hex', id };
  }
  return null;
}
