// Structure ladder helpers: one place for the numbers each level / archetype changes.
// Used by rules, fog, bots and the client forecast, so they never disagree.
import { balance, type BalanceConfig, type PerLevel } from './config';
import type { Archetype, Structure, StructureKind } from './types';

/** The shape the helpers need: works for live structures and for fog ghosts. */
export type StructureLike = Pick<Structure, 'kind'> & {
  archetype?: Archetype;
  castle?: boolean;
  port?: boolean;
};

/** Archetype of a structure; old-style objects that only carry the port/castle flags still work. */
export function archetypeOf(s: StructureLike): Archetype | undefined {
  return s.archetype ?? (s.castle ? 'fortress' : s.port ? 'port' : undefined);
}

/** Levels that count as a "city" for recruiting, galleons and siege rules. */
export function isCityOrAbove(kind: StructureKind): boolean {
  return kind === 'city' || kind === 'capital';
}

/** Numeric level 1..4 (settlement, village, city, capital), also stored in fog ghosts. */
export function structureLevel(kind: StructureKind): number {
  return kind === 'settlement' ? 1 : kind === 'village' ? 2 : kind === 'city' ? 3 : 4;
}

const RANK: Record<StructureKind, number> = { settlement: 0, village: 1, city: 2, capital: 3 };
export function atLeast(kind: StructureKind, min: StructureKind): boolean {
  return RANK[kind] >= RANK[min];
}

function perLevel(table: PerLevel, kind: StructureKind): number {
  // Settlements never carry an archetype in play; tests that do get the village value.
  return kind === 'settlement' ? table.village : table[kind];
}

/** Defence of a structure; a Fortress replaces the plain value with its own (never lower). */
export function structureDefense(s: StructureLike, config: BalanceConfig = balance): number {
  const base = config.structures[s.kind].defense;
  if (archetypeOf(s) !== 'fortress') return base;
  return Math.max(base, perLevel(config.archetypes.fortress.defense, s.kind));
}

/** True when a fortress is big enough that it cannot be taken without a siege engine. */
export function needsSiege(s: StructureLike, config: BalanceConfig = balance): boolean {
  return archetypeOf(s) === 'fortress' && atLeast(s.kind, config.archetypes.fortress.siegeFrom);
}

/** Supply a structure adds to its owner's cap. */
export function supplyOfStructure(s: StructureLike, config: BalanceConfig = balance): number {
  const bonus =
    archetypeOf(s) === 'fortress' ? perLevel(config.archetypes.fortress.supplyBonus, s.kind) : 0;
  return config.structures[s.kind].supply + bonus;
}

/** Cards of one resource a structure pays when its hex is rolled. */
export function structureProduction(s: StructureLike, config: BalanceConfig = balance): number {
  const bonus =
    archetypeOf(s) === 'gathering' ? perLevel(config.archetypes.gathering.production, s.kind) : 0;
  return config.structures[s.kind].production + bonus;
}

/** Vision radius of a structure (before the fog agent adds anything else). */
export function structureVision(s: StructureLike, config: BalanceConfig = balance): number {
  let v = config.structures[s.kind].vision;
  if (archetypeOf(s) === 'fortress') v += config.archetypes.fortress.visionBonus;
  if (archetypeOf(s) === 'port') v += config.archetypes.port.visionBonus;
  return v;
}

/** Ships a port structure adds to the fleet cap (0 for anything that is not a port). */
export function structureFleetCap(s: StructureLike, config: BalanceConfig = balance): number {
  return archetypeOf(s) === 'port' ? perLevel(config.archetypes.port.fleetCap, s.kind) : 0;
}

/** Cards of a player's hand the robber cannot touch: the sum over their Trade structures. */
export function protectedCards(
  structures: Iterable<Structure>,
  owner: string,
  config: BalanceConfig = balance,
): number {
  let n = 0;
  for (const s of structures) {
    if (s.owner === owner && s.archetype === 'trade') {
      n += perLevel(config.archetypes.trade.protectedCards, s.kind);
    }
  }
  return n;
}

/** Cards drawn (best one kept) when this owner buys a development card. */
export function devCardDraws(
  structures: Iterable<Structure>,
  owner: string,
  config: BalanceConfig = balance,
): number {
  let n = 1;
  for (const s of structures) {
    if (s.owner === owner && s.archetype === 'trade') {
      n = Math.max(n, perLevel(config.archetypes.trade.devCardDraw, s.kind));
    }
  }
  return n;
}

/** Bank ratio a port structure gives (a capital port trades better). */
export function portBankRatio(s: StructureLike, config: BalanceConfig = balance): number {
  if (archetypeOf(s) !== 'port') return config.bankRatio;
  return s.kind === 'capital' ? config.archetypes.port.capitalBankRatio : config.portRatio;
}

/** Plain-object structure for new buildings and tests. */
export function newStructure(owner: string, kind: StructureKind, archetype?: Archetype): Structure {
  return {
    owner,
    kind,
    ...(archetype ? { archetype } : {}),
    port: archetype === 'port',
    castle: archetype === 'fortress',
  };
}
