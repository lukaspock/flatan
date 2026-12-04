// Stack and unit helpers shared by recruit, move, combat, army and the ships module.
// Everything here is pure except the functions that say "draft" (they edit a state the caller
// already cloned with cloneState).
import { balance, type BalanceConfig } from '../../config';
import { supplyOfStructure } from '../../structures';
import {
  LAND_UNITS,
  RESOURCES,
  SHIP_UNITS,
  type GameState,
  type PlayerId,
  type Stack,
  type Structure,
  type UnitCounts,
  type UnitType,
  type VertexId,
} from '../../types';

export const UNIT_ORDER: readonly UnitType[] = [...LAND_UNITS, ...SHIP_UNITS];

const UNIT_NAMES: Record<UnitType, string> = {
  scout: 'scout',
  infantry: 'infantry',
  archer: 'archer',
  cavalry: 'cavalry',
  siege: 'siege engine',
  scoutShip: 'scout ship',
  tradeShip: 'trade ship',
  transport: 'transport',
  frigate: 'frigate',
  galleon: 'galleon',
};

export function unitName(type: UnitType): string {
  return UNIT_NAMES[type];
}

export function isShipType(type: UnitType): boolean {
  return (SHIP_UNITS as readonly UnitType[]).includes(type);
}

/** [type, count] pairs with count > 0, in the fixed UNIT_ORDER (deterministic). */
export function unitEntries(units: UnitCounts): Array<[UnitType, number]> {
  return UNIT_ORDER.filter((t) => (units[t] ?? 0) > 0).map((t) => [t, units[t] as number]);
}

export function unitTotal(units: UnitCounts): number {
  return unitEntries(units).reduce((sum, [, n]) => sum + n, 0);
}

export function hasShips(units: UnitCounts): boolean {
  return unitEntries(units).some(([t]) => isShipType(t));
}

/** True for stacks made of land units only (ship stacks are handled by the ships module). */
export function isLandStack(stack: Pick<Stack, 'units'>): boolean {
  return !hasShips(stack.units);
}

export function cleanUnits(units: UnitCounts): UnitCounts {
  const out: UnitCounts = {};
  for (const [t, n] of unitEntries(units)) out[t] = n;
  return out;
}

export function addUnits(a: UnitCounts, b: UnitCounts): UnitCounts {
  const out: UnitCounts = {};
  for (const t of UNIT_ORDER) {
    const n = (a[t] ?? 0) + (b[t] ?? 0);
    if (n > 0) out[t] = n;
  }
  return out;
}

/** a - b, never below zero. */
export function subUnits(a: UnitCounts, b: UnitCounts): UnitCounts {
  const out: UnitCounts = {};
  for (const t of UNIT_ORDER) {
    const n = (a[t] ?? 0) - (b[t] ?? 0);
    if (n > 0) out[t] = n;
  }
  return out;
}

/** True when `whole` holds at least everything in `part`. */
export function containsUnits(whole: UnitCounts, part: UnitCounts): boolean {
  return UNIT_ORDER.every((t) => (whole[t] ?? 0) >= (part[t] ?? 0));
}

/** "2 infantry and 1 archer". */
export function describeUnits(units: UnitCounts): string {
  const parts = unitEntries(units).map(([t, n]) => `${n} ${unitName(t)}`);
  if (parts.length === 0) return 'nothing';
  if (parts.length === 1) return parts[0] as string;
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** Slowest unit decides (same rule as turn.ts stackMovementPoints; copied to avoid an import cycle). */
export function movementPointsOf(units: UnitCounts, config: BalanceConfig = balance): number {
  const speeds = unitEntries(units).map(([t]) => config.units[t].mp);
  return speeds.length > 0 ? Math.min(...speeds) : 0;
}

// ---------- value, supply ----------

/** How "valuable" a unit is: number of resource cards it costs. Weakest die first in battle. */
export function unitValue(type: UnitType, config: BalanceConfig = balance): number {
  const cost = config.costs[type];
  return RESOURCES.reduce((sum, r) => sum + (cost[r] ?? 0), 0);
}

/** Remove `n` units, lowest value first (ties: cheaper atk+def, then fixed order). */
export function removeWeakest(
  units: UnitCounts,
  n: number,
  config: BalanceConfig = balance,
): { remaining: UnitCounts; removed: UnitCounts } {
  const order = unitEntries(units)
    .map(([t]) => t)
    .sort(
      (a, b) =>
        unitValue(a, config) - unitValue(b, config) ||
        config.units[a].atk + config.units[a].def - (config.units[b].atk + config.units[b].def) ||
        UNIT_ORDER.indexOf(a) - UNIT_ORDER.indexOf(b),
    );
  const remaining: UnitCounts = { ...cleanUnits(units) };
  const removed: UnitCounts = {};
  let left = n;
  for (const t of order) {
    if (left <= 0) break;
    const take = Math.min(left, remaining[t] ?? 0);
    if (take <= 0) continue;
    remaining[t] = (remaining[t] ?? 0) - take;
    removed[t] = (removed[t] ?? 0) + take;
    left -= take;
  }
  return { remaining: cleanUnits(remaining), removed };
}

/** Supply of the given land units (ships have none). */
export function unitSupply(units: UnitCounts, config: BalanceConfig = balance): number {
  return unitEntries(units).reduce((sum, [t, n]) => sum + n * (config.units[t].supply ?? 0), 0);
}

/** Supply a stack uses: its own land units plus land units riding on board (cargo). */
export function stackSupply(
  stack: Pick<Stack, 'units' | 'cargo'>,
  config: BalanceConfig = balance,
): number {
  return unitSupply(stack.units, config) + unitSupply(stack.cargo ?? {}, config);
}

/** What one structure adds to its owner's supply cap: settlement 3, village 4, city 5, capital 7, plus the Fortress bonus. */
export function structureSupply(s: Structure, config: BalanceConfig = balance): number {
  return supplyOfStructure(s, config);
}

export function supplyCap(
  state: GameState,
  owner: PlayerId,
  config: BalanceConfig = balance,
): number {
  let cap = 0;
  for (const s of Object.values(state.structures)) {
    if (s.owner === owner) cap += structureSupply(s, config);
  }
  return cap;
}

export function supplyUsed(
  state: GameState,
  owner: PlayerId,
  config: BalanceConfig = balance,
): number {
  let used = 0;
  for (const st of Object.values(state.stacks)) {
    if (st.owner === owner) used += stackSupply(st, config);
  }
  return used;
}

/** Drop cargo that no longer fits on the transports left in the stack (Plan 8.8 cargo loss). */
export function trimCargo(stack: Stack, config: BalanceConfig = balance): void {
  if (!stack.cargo) return;
  const capacity = (stack.units.transport ?? 0) * (config.units.transport.cargoSupply ?? 0);
  let cargo = cleanUnits(stack.cargo);
  while (unitSupply(cargo, config) > capacity && unitTotal(cargo) > 0) {
    cargo = removeWeakest(cargo, 1, config).remaining;
  }
  if (unitTotal(cargo) === 0) delete stack.cargo;
  else stack.cargo = cargo;
}

// ---------- looking around ----------

export function stacksAt(state: GameState, vertex: VertexId): Stack[] {
  return Object.values(state.stacks)
    .filter((s) => s.vertex === vertex)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** The owner's land-unit stack on a vertex (there is at most one). */
export function landStackAt(
  state: GameState,
  vertex: VertexId,
  owner: PlayerId,
): Stack | undefined {
  return stacksAt(state, vertex).find((s) => s.owner === owner && isLandStack(s));
}

export interface Occupants {
  landStack?: Stack;
  shipStack?: Stack;
  structure?: Structure;
}

/** What a vertex holds that does NOT belong to `me` (enemy land stack, ship stack, structure). */
export function enemyOccupants(state: GameState, vertex: VertexId, me: PlayerId): Occupants {
  const out: Occupants = {};
  for (const s of stacksAt(state, vertex)) {
    if (s.owner === me) continue;
    if (isLandStack(s)) out.landStack ??= s;
    else out.shipStack ??= s;
  }
  const st = state.structures[vertex];
  if (st && st.owner !== me) out.structure = st;
  return out;
}

// ---------- editing a draft ----------

/** Fresh stack id. Never reused within a game (counter in state.stackSeq). Edits the draft. */
export function newStackId(draft: GameState): string {
  let seq = draft.stackSeq;
  if (seq === undefined) {
    seq = 0;
    for (const id of Object.keys(draft.stacks)) {
      const m = /^s(\d+)$/.exec(id);
      if (m) seq = Math.max(seq, Number(m[1]));
    }
  }
  do {
    seq += 1;
  } while (draft.stacks[`s${seq}`]);
  draft.stackSeq = seq;
  return `s${seq}`;
}

/**
 * Put a stack on the board. A land stack merges into the owner's land stack already standing on
 * that vertex (the existing id survives, movement points = the lower of the two). Ship stacks are
 * never merged here. Returns the stack that now holds the units. Edits the draft.
 */
export function placeStack(draft: GameState, stack: Stack): Stack {
  delete draft.stacks[stack.id];
  if (isLandStack(stack)) {
    const other = landStackAt(draft, stack.vertex, stack.owner);
    if (other) {
      other.units = addUnits(other.units, stack.units);
      other.mpLeft = Math.min(other.mpLeft, stack.mpLeft);
      other.lastActedTurn = Math.max(other.lastActedTurn, stack.lastActedTurn);
      return other;
    }
  }
  draft.stacks[stack.id] = stack;
  return stack;
}
