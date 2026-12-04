// Combat forecast for bots. Same arithmetic as rules/combat.ts resolveCombat (attackPower +
// d6 against defensePower + d6, ties to the defender) but with exact win odds instead of a roll,
// and only from information a PlayerView holds (the caller says what it could not see).
import {
  balance,
  needsSiege,
  structureDefense,
  type Archetype,
  type BalanceConfig,
  type StructureKind,
  type Terrain,
  type UnitCounts,
  type UnitType,
} from '@catan/shared';

export interface ForecastInput {
  attackers: UnitCounts;
  defenders: UnitCounts;
  /** Structure being attacked (settlement/city/castle), if any. */
  structure?: { kind: StructureKind; castle: boolean; archetype?: Archetype };
  /** Terrains of the hexes touching the defended vertex (unknown hexes: leave out). */
  terrains: readonly (Terrain | undefined)[];
  /** Attack comes from a ship onto land. */
  amphibious?: boolean;
  /** Extra defence points to assume for garrisons we cannot see. */
  unknownDefence?: number;
  config?: BalanceConfig;
}

export interface Forecast {
  attackPower: number;
  defensePower: number;
  /** Probability in [0,1] that the attackers win. */
  winChance: number;
  /** A castle would hold: attackers have no siege engine. */
  castleHolds: boolean;
}

function total(u: UnitCounts): number {
  return Object.values(u).reduce<number>((a, n) => a + (n ?? 0), 0);
}

/** Counter multiplier of one attacking unit against a mix of enemy units. */
function counter(unit: UnitType, enemy: UnitCounts, config: BalanceConfig): number {
  const t = total(enemy);
  if (t === 0) return 1;
  const row = (
    config.combat.counters as Partial<Record<UnitType, Partial<Record<UnitType, number>>>>
  )[unit];
  if (!row) return 1;
  let m = 0;
  for (const [type, n] of Object.entries(enemy) as Array<[UnitType, number | undefined]>) {
    m += ((n ?? 0) / t) * (row[type] ?? 1);
  }
  return m;
}

/** P(a + d1 > d + d2) for two fair d6. */
export function winOdds(a: number, d: number): number {
  let wins = 0;
  for (let x = 1; x <= 6; x++) for (let y = 1; y <= 6; y++) if (a + x > d + y) wins++;
  return wins / 36;
}

export function forecast(input: ForecastInput): Forecast {
  const config = input.config ?? balance;
  const t = config.combat.terrainBonus;
  let terrainBonus = 0;
  for (const terr of input.terrains) {
    const b =
      terr === 'brick' ? t.hills : terr === 'ore' ? t.mountains : terr === 'wood' ? t.wood : 0;
    terrainBonus = Math.max(terrainBonus, b);
  }
  const s = input.structure;
  const structureDefence = s ? structureDefense(s, config) : 0;

  let attackPower = 0;
  for (const [type, n] of Object.entries(input.attackers) as Array<
    [UnitType, number | undefined]
  >) {
    if (!n) continue;
    let per = config.units[type].atk * counter(type, input.defenders, config);
    if (type === 'siege' && s) per *= config.units.siege.structureMult ?? 1;
    attackPower += per * n;
  }
  if (input.amphibious) attackPower *= config.combat.amphibiousMult;

  let defensePower = terrainBonus + structureDefence + (input.unknownDefence ?? 0);
  for (const [type, n] of Object.entries(input.defenders) as Array<
    [UnitType, number | undefined]
  >) {
    if (!n) continue;
    defensePower += config.units[type].def * counter(type, input.attackers, config) * n;
  }
  const hasSiege = (input.attackers.siege ?? 0) > 0;
  return {
    attackPower,
    defensePower,
    winChance: winOdds(attackPower, defensePower),
    castleHolds: s !== undefined && needsSiege(s, config) && !hasSiege,
  };
}
