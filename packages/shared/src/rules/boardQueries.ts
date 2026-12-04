// Read-only questions about the board, shared by the rules modules (build, setup, upgrade ...).
// Everything here is pure. Ids coming from clients are untrusted, so the `is...` checks come first.
import {
  edgeId,
  edgesOfVertex,
  hexDistance,
  hexesOfEdge,
  hexesOfVertex,
  neighbourVertices,
  parseHexId,
  vertexId,
  verticesOfEdge,
} from '../coords';
import type { EdgeId, GameState, HexId, PlayerId, VertexId } from '../types';
import { hasShips } from './units/stacks';

// ---------- id validation ----------

/** True for a well-formed, canonical edge id (two adjacent hexes, sorted). */
export function isValidEdge(e: string): boolean {
  try {
    const [a, b] = hexesOfEdge(e).map(parseHexId);
    if (!a || !b || hexDistance(a, b) !== 1) return false;
    return edgeId(a, b) === e;
  } catch {
    return false;
  }
}

/** True for a well-formed, canonical vertex id (three mutually adjacent hexes, sorted). */
export function isValidVertex(v: string): boolean {
  try {
    const [a, b, c] = hexesOfVertex(v).map(parseHexId);
    if (!a || !b || !c) return false;
    if (hexDistance(a, b) !== 1 || hexDistance(b, c) !== 1 || hexDistance(a, c) !== 1) return false;
    return vertexId(a, b, c) === v;
  } catch {
    return false;
  }
}

// ---------- terrain ----------

/** Land = a hex that exists and is not sea. Hexes outside the map count as sea. */
export function isLandHex(state: GameState, hex: HexId): boolean {
  const h = state.hexes[hex];
  return h !== undefined && h.terrain !== 'sea';
}

export function landHexesOfVertex(state: GameState, v: VertexId): HexId[] {
  return hexesOfVertex(v).filter((h) => isLandHex(state, h));
}

/** A vertex where a settlement may stand: at least one land hex touches it. */
export function isLandVertex(state: GameState, v: VertexId): boolean {
  return landHexesOfVertex(state, v).length > 0;
}

/** Coastal = a land vertex that also touches water (a sea hex or the edge of the map). */
export function isCoastalVertex(state: GameState, v: VertexId): boolean {
  const land = landHexesOfVertex(state, v).length;
  return land > 0 && land < 3;
}

/** Roads and land movement use edges that touch at least one land hex (Plan 8.5). */
export function isLandEdge(state: GameState, e: EdgeId): boolean {
  return hexesOfEdge(e).some((h) => isLandHex(state, h));
}

/**
 * Ships use edges that touch at least one sea hex of the board (Plan 8.7). Hexes outside the map
 * are not water to sail on: an edge made only of off-map hexes is never a sea edge, otherwise a
 * ship could sail away from the board into nothing.
 */
export function isSeaEdge(state: GameState, e: EdgeId): boolean {
  return hexesOfEdge(e).some((h) => state.hexes[h] !== undefined && !isLandHex(state, h));
}

// ---------- structures and roads ----------

/** Distance rule: a vertex is blocked when it or any neighbouring vertex holds a structure. */
export function violatesDistanceRule(state: GameState, v: VertexId): boolean {
  if (state.structures[v]) return true;
  return neighbourVertices(v).some((n) => state.structures[n] !== undefined);
}

export function hasOwnRoadAtVertex(state: GameState, v: VertexId, owner: PlayerId): boolean {
  return edgesOfVertex(v).some((e) => state.roads[e]?.owner === owner);
}

/** One of the player's ships lies at this vertex: they can settle where it landed. */
export function hasOwnShipAtVertex(state: GameState, v: VertexId, owner: PlayerId): boolean {
  return Object.values(state.stacks).some(
    (s) => s.owner === owner && s.vertex === v && hasShips(s.units),
  );
}

/**
 * Can this player's network reach the edge? One endpoint must hold their structure, or hold none
 * of an enemy and touch another road of theirs (an enemy structure cuts the chain, as in Catan).
 */
export function edgeConnectsToNetwork(state: GameState, e: EdgeId, owner: PlayerId): boolean {
  return verticesOfEdge(e).some((v) => {
    const s = state.structures[v];
    if (s) return s.owner === owner;
    return edgesOfVertex(v).some((other) => other !== e && state.roads[other]?.owner === owner);
  });
}

export function structuresOf(state: GameState, owner: PlayerId): VertexId[] {
  return Object.keys(state.structures).filter((v) => state.structures[v]?.owner === owner);
}

// ---------- berths (water next to a land vertex) ----------

/**
 * Free berths of a vertex: neighbouring vertices reached over a sea-touching edge that hold no
 * structure and no foreign stack. Sorted, so results are deterministic. Ships may dock there.
 */
export function freeBerths(state: GameState, v: VertexId, owner: PlayerId): VertexId[] {
  const out: VertexId[] = [];
  for (const e of edgesOfVertex(v)) {
    if (!isSeaEdge(state, e)) continue;
    const [x, y] = verticesOfEdge(e);
    const n = x === v ? y : x;
    if (state.structures[n]) continue;
    const foreign = Object.values(state.stacks).some((s) => s.vertex === n && s.owner !== owner);
    if (!foreign) out.push(n);
  }
  return out.sort();
}

/** How many of the vertex's three hexes are water; used to prefer open sea for a starting ship. */
export function seaHexCount(state: GameState, v: VertexId): number {
  return 3 - landHexesOfVertex(state, v).length;
}
