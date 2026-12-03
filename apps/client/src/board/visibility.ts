// Fog classification. Hexes absent from view.explored are unexplored and must draw no terrain.
import type { EdgeId, HexId, VertexId } from '@catan/shared';
import { hexIdsOf } from './geometry';

export type Knowledge = 'unexplored' | 'explored' | 'visible';

export interface ExploredHex {
  visible: boolean;
}
export type ExploredMap = Readonly<Record<HexId, ExploredHex | undefined>>;

const RANK: Record<Knowledge, number> = { unexplored: 0, explored: 1, visible: 2 };

export function hexKnowledge(explored: ExploredMap, id: HexId): Knowledge {
  const h = explored[id];
  if (!h) return 'unexplored';
  return h.visible ? 'visible' : 'explored';
}

/** A vertex or edge is as well known as the best-known hex touching it. */
export function placeKnowledge(explored: ExploredMap, id: VertexId | EdgeId): Knowledge {
  let best: Knowledge = 'unexplored';
  for (const h of hexIdsOf(id)) {
    const k = hexKnowledge(explored, h);
    if (RANK[k] > RANK[best]) best = k;
  }
  return best;
}

/** True when at least one touching hex is explored, so the player may look at / click it. */
export function isKnownPlace(explored: ExploredMap, id: VertexId | EdgeId): boolean {
  return placeKnowledge(explored, id) !== 'unexplored';
}
