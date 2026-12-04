// Shared ship helpers (Plan 8.5 to 8.8): berths, blockade, fleet cap, cargo, merging ship stacks,
// sea paths and Master of the Seas. Everything is pure except the functions that say "draft"
// (they edit a state the caller already cloned).
import { balance, type BalanceConfig } from '../../config';
import { edgeBetween, neighbourVertices } from '../../coords';
import { structureFleetCap } from '../../structures';
import type {
  Structure,
  GameState,
  LandUnit,
  PlayerId,
  ShipUnit,
  Stack,
  UnitCounts,
  VertexId,
} from '../../types';
import { isSeaEdge } from '../boardQueries';
import {
  addUnits,
  cleanUnits,
  hasShips,
  isLandStack,
  stacksAt,
  unitEntries,
  unitSupply,
} from '../units/stacks';

export const WARSHIPS: readonly ShipUnit[] = ['frigate', 'galleon'];

export function isWarshipStack(stack: Pick<Stack, 'units'>): boolean {
  return WARSHIPS.some((t) => (stack.units[t] ?? 0) > 0);
}

/** Neighbouring vertices reached over an edge that touches water (where ships dock next to a vertex). */
export function berthsOf(state: GameState, vertex: VertexId): VertexId[] {
  return neighbourVertices(vertex)
    .filter((n) => {
      const e = edgeBetween(vertex, n);
      return e !== undefined && isSeaEdge(state, e);
    })
    .sort();
}

/** True when ships can move between the two neighbouring vertices. */
export function isSeaStep(state: GameState, a: VertexId, b: VertexId): boolean {
  const e = edgeBetween(a, b);
  return e !== undefined && isSeaEdge(state, e);
}

export function shipStacksOf(state: GameState, owner: PlayerId): Stack[] {
  return Object.values(state.stacks)
    .filter((s) => s.owner === owner && hasShips(s.units))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

// ---------- ports, fleet cap, blockade ----------

export function portsOf(state: GameState, owner: PlayerId): VertexId[] {
  return Object.keys(state.structures)
    .filter((v) => state.structures[v]?.owner === owner && state.structures[v]?.port)
    .sort();
}

/** Number of ships (not stacks) a player owns. */
export function fleetSize(state: GameState, owner: PlayerId): number {
  let n = 0;
  for (const s of shipStacksOf(state, owner)) {
    for (const [t, c] of unitEntries(s.units)) if (isShipUnit(t)) n += c;
  }
  return n;
}

function isShipUnit(t: string): t is ShipUnit {
  return ['scoutShip', 'tradeShip', 'transport', 'frigate', 'galleon'].includes(t);
}

/** Fleet cap: sum over the ports, more for a port city or capital. */
export function fleetCap(
  state: GameState,
  owner: PlayerId,
  config: BalanceConfig = balance,
): number {
  return portsOf(state, owner).reduce(
    (sum, v) => sum + structureFleetCap(state.structures[v] as Structure, config),
    0,
  );
}

/** The enemy warship stack sitting on one of the port's berth vertices, if any (Plan 8.8). */
export function blockader(state: GameState, portVertex: VertexId): Stack | undefined {
  const port = state.structures[portVertex];
  if (!port) return undefined;
  for (const b of berthsOf(state, portVertex)) {
    const found = stacksAt(state, b).find((s) => s.owner !== port.owner && isWarshipStack(s));
    if (found) return found;
  }
  return undefined;
}

/** A blockaded port has no shipyard, no harbour ratio and its trade routes are suspended. */
export function isBlockaded(state: GameState, portVertex: VertexId): boolean {
  return blockader(state, portVertex) !== undefined;
}

// ---------- cargo ----------

export function cargoCapacity(
  stack: Pick<Stack, 'units'>,
  config: BalanceConfig = balance,
): number {
  return (stack.units.transport ?? 0) * (config.units.transport.cargoSupply ?? 0);
}

export function cargoUsed(stack: Pick<Stack, 'cargo'>, config: BalanceConfig = balance): number {
  return unitSupply((stack.cargo ?? {}) as UnitCounts, config);
}

export function cargoUnits(stack: Pick<Stack, 'cargo'>): UnitCounts {
  return cleanUnits((stack.cargo ?? {}) as UnitCounts);
}

export function setCargo(stack: Stack, cargo: UnitCounts): void {
  const clean = cleanUnits(cargo);
  if (unitEntries(clean).length === 0) delete stack.cargo;
  else stack.cargo = clean as Partial<Record<LandUnit, number>>;
}

// ---------- merging ship stacks (draft editing) ----------

/**
 * Merge all ship stacks of `owner` standing on `vertex` into one (the lowest id survives; units
 * and cargo add up, movement points = the lowest). Trade routes are re-pointed. Returns the
 * survivor, or undefined when there is none.
 */
export function mergeShipStacksAt(
  draft: GameState,
  vertex: VertexId,
  owner: PlayerId,
): Stack | undefined {
  const here = stacksAt(draft, vertex).filter((s) => s.owner === owner && !isLandStack(s));
  const keep = here[0];
  if (!keep) return undefined;
  for (const other of here.slice(1)) {
    keep.units = addUnits(keep.units, other.units);
    setCargo(keep, addUnits(cargoUnits(keep), cargoUnits(other)));
    keep.mpLeft = Math.min(keep.mpLeft, other.mpLeft);
    keep.lastActedTurn = Math.max(keep.lastActedTurn, other.lastActedTurn);
    delete draft.stacks[other.id];
    for (const r of draft.tradeRoutes) if (r.shipStack === other.id) r.shipStack = keep.id;
  }
  return keep;
}

/** Put a ship stack on the board and merge it with the owner's other ships there. */
export function placeShipStack(draft: GameState, stack: Stack): Stack {
  draft.stacks[stack.id] = stack;
  return mergeShipStacksAt(draft, stack.vertex, stack.owner) ?? stack;
}

// ---------- sea paths ----------

/**
 * Shortest sea path (list of vertices, excluding `from`) from any of `starts` to any of `goals`
 * for `owner`'s ships: only sea edges, never through a vertex held by another player. Returns []
 * when a start is already a goal, undefined when there is no path.
 */
export function seaPath(
  state: GameState,
  owner: PlayerId,
  starts: readonly VertexId[],
  goals: ReadonlySet<VertexId>,
): VertexId[] | undefined {
  const blocked = (v: VertexId): boolean => {
    const s = state.structures[v];
    if (s && s.owner !== owner) return true;
    return stacksAt(state, v).some((x) => x.owner !== owner);
  };
  const prev = new Map<VertexId, VertexId | null>();
  let frontier: VertexId[] = [];
  for (const s of [...starts].sort()) {
    if (blocked(s) || prev.has(s)) continue;
    prev.set(s, null);
    frontier.push(s);
  }
  while (frontier.length > 0) {
    const next: VertexId[] = [];
    for (const v of frontier) {
      if (goals.has(v)) {
        const path: VertexId[] = [];
        for (let c: VertexId | null | undefined = v; c; c = prev.get(c)) path.unshift(c);
        return path.slice(1);
      }
      for (const n of neighbourVertices(v).sort()) {
        if (prev.has(n) || !isSeaStep(state, v, n) || blocked(n)) continue;
        prev.set(n, v);
        next.push(n);
      }
    }
    frontier = next;
  }
  return undefined;
}

// ---------- Master of the Seas (Plan 8.11) ----------

/** Warship value of a player: frigate 1, galleon 2 (config). */
export function warshipValue(
  state: GameState,
  owner: PlayerId,
  config: BalanceConfig = balance,
): number {
  const values = config.combat.masterOfTheSeas.warshipValue;
  let sum = 0;
  for (const s of Object.values(state.stacks)) {
    if (s.owner !== owner) continue;
    for (const [t, n] of unitEntries(s.units)) sum += n * (values[t as ShipUnit] ?? 0);
  }
  return sum;
}

/** Who has Master of the Seas: strictly the most warship value, and at least `minValue`. */
export function masterOfTheSeasHolder(
  state: GameState,
  config: BalanceConfig = balance,
): PlayerId | undefined {
  const rows = state.players
    .map((p) => ({ id: p.id, value: warshipValue(state, p.id, config) }))
    .sort((a, b) => b.value - a.value);
  const [best, second] = rows;
  if (!best || best.value < config.combat.masterOfTheSeas.minValue) return undefined;
  if (second && second.value === best.value) return undefined;
  return best.id;
}
