// Vision radii and the set of hexes a player can see right now (Plan 7.2).
//
// Radius is measured in hex rings from a source VERTEX: radius 1 = the (up to 3) hexes touching
// the vertex, radius n = every hex within hex distance n-1 of one of those.
import { balance, type BalanceConfig } from '../config';
import { hexesOfVertex, hexesWithin, parseHexId } from '../coords';
import type { GameState, HexId, PlayerId, Stack, Structure, UnitType, VertexId } from '../types';

export interface VisionSource {
  vertex: VertexId;
  radius: number;
}

/** Radius of a structure: settlement 2, city 3, castle 4 (from config), plus the port bonus. */
export function structureRadius(s: Structure, config: BalanceConfig = balance): number {
  const base = s.castle
    ? Math.max(config.structures[s.kind].vision, config.structures.castle.vision)
    : config.structures[s.kind].vision;
  return base + (s.port ? config.structures.port.visionBonus : 0);
}

/** A stack sees as far as its best unit (scout 3, scout ship 4, others 2). Empty stack: 0. */
export function stackRadius(stack: Stack, config: BalanceConfig = balance): number {
  let best = 0;
  for (const [type, count] of Object.entries(stack.units) as Array<[UnitType, number]>) {
    if (count > 0) best = Math.max(best, config.units[type].vision);
  }
  return best;
}

/** Every vision source of a player. Roads give no vision. */
export function visionSources(
  state: GameState,
  playerId: PlayerId,
  config: BalanceConfig = balance,
): VisionSource[] {
  const out: VisionSource[] = [];
  for (const [vertex, s] of Object.entries(state.structures)) {
    if (s.owner === playerId) out.push({ vertex, radius: structureRadius(s, config) });
  }
  for (const stack of Object.values(state.stacks)) {
    if (stack.owner === playerId)
      out.push({ vertex: stack.vertex, radius: stackRadius(stack, config) });
  }
  return out;
}

/** Hexes (that exist on the map) seen from one vertex at the given radius. */
export function hexesSeenFrom(
  hexes: GameState['hexes'],
  vertex: VertexId,
  radius: number,
): HexId[] {
  const seen = new Set<HexId>();
  if (radius < 1) return [];
  for (const id of hexesOfVertex(vertex)) {
    for (const h of hexesWithin(parseHexId(id), radius - 1)) {
      const key = `${h.q},${h.r}`;
      if (hexes[key]) seen.add(key);
    }
  }
  return [...seen];
}

/** Hexes this player can see right now. With `fog:false` that is the whole map. */
export function computeVisible(
  state: GameState,
  playerId: PlayerId,
  config: BalanceConfig = balance,
): Set<HexId> {
  if (!state.settings.fog) return new Set(Object.keys(state.hexes));
  const visible = new Set<HexId>();
  for (const src of visionSources(state, playerId, config)) {
    for (const h of hexesSeenFrom(state.hexes, src.vertex, src.radius)) visible.add(h);
  }
  return visible;
}

/** A vertex counts as visible when any of its three hexes is visible. */
export function isVertexVisible(vertex: VertexId, visible: ReadonlySet<HexId>): boolean {
  return hexesOfVertex(vertex).some((h) => visible.has(h));
}

/** An id of any kind (hex "q,r", edge, vertex) is visible when any hex it is made of is visible. */
export function isLocationVisible(id: string, visible: ReadonlySet<HexId>): boolean {
  return id.split('|').some((h) => visible.has(h));
}
