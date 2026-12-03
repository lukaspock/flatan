// Read-only map queries on `Record<HexId, Hex>` (works on MapResult.hexes and GameState.hexes).
// Used by mapgen validation and available to rules / fog / UI code.
//
// Definitions (kept in one place so every module agrees):
//   land hex          terrain other than 'sea' (desert counts as land, produces nothing)
//   producing hex     land hex with a number token
//   coastal vertex    touches at least one hex of the island AND at least one sea hex
//                     (hexes missing from the record are off-map, i.e. sea)
//   port-city vertex  coastal vertex with at least one neighbour vertex that touches no land at
//                     all (a free sea berth for ships)
//   start vertex      vertex of the island touching at least 2 producing hexes of that island
import { hexCorners, hexesOfVertex, neighbourVertices } from './coords';
import type { Hex, HexId, VertexId } from './types';

export type HexMap = Readonly<Record<HexId, Hex>>;

/** Number of dice combinations out of 36 giving n (0 for 7 and anything outside 2..12). */
export function dicePips(n: number | undefined): number {
  if (n === undefined || n < 2 || n > 12 || n === 7) return 0;
  return 6 - Math.abs(7 - n);
}

export function isLandHex(hexes: HexMap, id: HexId): boolean {
  const h = hexes[id];
  return h !== undefined && h.terrain !== 'sea';
}

function isProducing(hexes: HexMap, id: HexId): boolean {
  const h = hexes[id];
  return h !== undefined && h.terrain !== 'sea' && h.terrain !== 'desert' && h.number !== undefined;
}

/** All vertices touching at least one hex of the island (sorted, so results are deterministic). */
export function islandVertices(hexes: HexMap, island: number): VertexId[] {
  const out = new Set<VertexId>();
  for (const h of Object.values(hexes)) {
    if (h.island === island) for (const v of hexCorners(h)) out.add(v);
  }
  return [...out].sort();
}

/** Sum of dice pips of all number tokens on the island (the fairness measure of Plan 6.2). */
export function islandProduction(hexes: HexMap, island: number): number {
  let sum = 0;
  for (const h of Object.values(hexes)) if (h.island === island) sum += dicePips(h.number);
  return sum;
}

/** Vertices of the island that also touch the sea. */
export function coastalVertices(hexes: HexMap, island: number): VertexId[] {
  return islandVertices(hexes, island).filter((v) =>
    hexesOfVertex(v).some((id) => !isLandHex(hexes, id)),
  );
}

/** Coastal vertices where a Port City could be built (a free sea berth next to them). */
export function portCityVertices(hexes: HexMap, island: number): VertexId[] {
  return coastalVertices(hexes, island).filter((v) =>
    neighbourVertices(v).some((n) => hexesOfVertex(n).every((id) => !isLandHex(hexes, id))),
  );
}

/** Vertices of the island good for a starting settlement (touch >= 2 producing hexes). */
export function validStartVertices(hexes: HexMap, island: number): VertexId[] {
  return islandVertices(hexes, island).filter(
    (v) =>
      hexesOfVertex(v).filter((id) => isProducing(hexes, id) && hexes[id]?.island === island)
        .length >= 2,
  );
}

/** True when two start vertices exist that obey the distance rule, the first one coastal. */
export function hasStartPair(hexes: HexMap, island: number): boolean {
  const starts = validStartVertices(hexes, island);
  const coastal = new Set(coastalVertices(hexes, island));
  for (const a of starts) {
    if (!coastal.has(a)) continue;
    const near = new Set(neighbourVertices(a));
    if (starts.some((b) => b !== a && !near.has(b))) return true;
  }
  return false;
}
