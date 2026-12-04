// Combat forecast: "how likely am I to win this attack?" using ONLY what the player can see.
// It mirrors the formulas of Plan 8.8 (see packages/shared/src/rules for the real resolver):
//
//   attackPower  = sum of atk x counterMult(vs defender mix) x amphibious penalty
//   defensePower = sum of def x counterMult(vs attacker mix) + terrain bonus + structure defense
//   attacker wins iff attackPower + d6 > defensePower + d6   (ties go to the defender)
//
// When the target is out of sight (fog, a ghost) or hides its units, the answer is "unknown":
// the forecast never guesses at information the player does not have.
import {
  SHIP_UNITS,
  balance,
  hexesOfVertex,
  needsSiege,
  structureDefense as sharedStructureDefense,
  type BalanceConfig,
  type PlayerView,
  type UnitCounts,
  type UnitType,
  type VertexId,
  type ViewStack,
  type Structure,
} from '@catan/shared';

export type Verdict = 'likely-win' | 'close' | 'likely-loss';

export type Forecast =
  | {
      known: false;
      /** `hidden`: out of sight or ghost only. `empty`: nothing to attack there. */
      reason: 'hidden' | 'empty';
    }
  | {
      known: true;
      attackPower: number;
      defensePower: number;
      /** Exact chance (0..1) that attackRoll > defenseRoll over the two d6. */
      winChance: number;
      verdict: Verdict;
      /** The attacker would only damage the garrison (warships bombarding the coast). */
      bombard: boolean;
      /** The target has a structure that a win would capture. */
      capturesStructure: boolean;
      /** A castle that cannot be taken without a siege engine: a win only causes casualties. */
      castleHolds: boolean;
      /** Terrain, structure and sea/land facts shown next to the numbers. */
      notes: ForecastNote[];
    };

export type ForecastNote =
  | { kind: 'terrain'; bonus: number }
  | { kind: 'structure'; defense: number; castle: boolean }
  | { kind: 'amphibious' }
  | { kind: 'siege' };

const unitEntries = (units: UnitCounts): Array<[UnitType, number]> =>
  (Object.entries(units) as Array<[UnitType, number]>).filter(([, n]) => n > 0);

const isShipType = (u: UnitType) => (SHIP_UNITS as readonly UnitType[]).includes(u);

/** Share of each unit type in a mix (by head count). */
function mixShares(units: UnitCounts): Array<[UnitType, number]> {
  const entries = unitEntries(units);
  const total = entries.reduce((a, [, n]) => a + n, 0);
  return total === 0 ? [] : entries.map(([u, n]) => [u, n / total]);
}

/** Multiplier of `unit` against an enemy mix: weighted by the share of each enemy type. */
export function counterMult(unit: UnitType, enemy: UnitCounts, config: BalanceConfig): number {
  const table = (config.combat.counters as Record<string, Record<string, number> | undefined>)[
    unit
  ];
  const shares = mixShares(enemy);
  if (!table || shares.length === 0) return 1;
  return shares.reduce((sum, [type, share]) => sum + share * (table[type] ?? 1), 0);
}

/** Highest terrain bonus among the land hexes the player knows around a vertex (0 at sea). */
export function terrainBonusAt(view: PlayerView, vertex: VertexId, config: BalanceConfig): number {
  const bonus = config.combat.terrainBonus;
  let best = 0;
  for (const h of hexesOfVertex(vertex)) {
    const terrain = view.explored[h]?.terrain;
    const b =
      terrain === 'brick'
        ? bonus.hills
        : terrain === 'ore'
          ? bonus.mountains
          : terrain === 'wood'
            ? bonus.wood
            : 0;
    best = Math.max(best, b);
  }
  return best;
}

export function structureDefense(s: Structure, config: BalanceConfig): number {
  return sharedStructureDefense(s, config);
}

/** Exact P(a + d6 > b + d6) for two fair dice. */
export function winChanceAgainst(attackPower: number, defensePower: number): number {
  let wins = 0;
  for (let x = 1; x <= 6; x++) {
    for (let y = 1; y <= 6; y++) if (attackPower + x > defensePower + y) wins++;
  }
  return wins / 36;
}

export function verdictFor(winChance: number): Verdict {
  if (winChance >= 0.65) return 'likely-win';
  if (winChance <= 0.35) return 'likely-loss';
  return 'close';
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Forecast of `attacker` attacking `target`. Only reads the view: visible enemy stacks and
 * structures, explored terrain, and the attacker's own units.
 */
export function forecastCombat(
  view: PlayerView,
  attacker: ViewStack,
  target: VertexId,
  config: BalanceConfig = balance,
): Forecast {
  const seen = hexesOfVertex(target).some((h) => view.explored[h]?.visible);
  const defenders = Object.values(view.stacks).filter(
    (s) => s.vertex === target && s.owner !== view.me,
  );
  const structure = view.structures[target];
  const enemyStructure = structure && structure.owner !== view.me ? structure : undefined;

  if (!seen) return { known: false, reason: 'hidden' };
  if (defenders.length === 0 && !enemyStructure) return { known: false, reason: 'empty' };

  // Everything the enemy has at the vertex, as one mix.
  const defenderUnits: UnitCounts = {};
  for (const d of defenders) {
    for (const [u, n] of unitEntries(d.units)) defenderUnits[u] = (defenderUnits[u] ?? 0) + n;
  }
  const defenderIsShips = unitEntries(defenderUnits).every(([u]) => isShipType(u));

  const attackerShip = unitEntries(attacker.units).every(([u]) => isShipType(u));
  const targetOnLand = !defenderIsShips || (defenders.length === 0 && !!enemyStructure);
  const bombard = attackerShip && !!enemyStructure && defenders.length === 0;
  const amphibious = attackerShip && targetOnLand && !bombard ? config.combat.amphibiousMult : 1;
  const notes: ForecastNote[] = [];

  let attackPower = 0;
  for (const [unit, n] of unitEntries(attacker.units)) {
    let power = config.units[unit].atk * n * counterMult(unit, defenderUnits, config);
    if (enemyStructure && config.units[unit].structureMult) {
      power *= config.units[unit].structureMult;
      if (!notes.some((x) => x.kind === 'siege')) notes.push({ kind: 'siege' });
    }
    attackPower += power;
  }
  attackPower *= amphibious * (bombard ? config.combat.bombardMult : 1);
  if (amphibious !== 1) notes.push({ kind: 'amphibious' });

  let defensePower = 0;
  for (const [unit, n] of unitEntries(defenderUnits)) {
    // A defending transport only counts its hull (Plan 8.8): cargo is never in the view anyway.
    defensePower += config.units[unit].def * n * counterMult(unit, attacker.units, config);
  }
  const terrain = defenderIsShips && !enemyStructure ? 0 : terrainBonusAt(view, target, config);
  if (terrain > 0) notes.push({ kind: 'terrain', bonus: terrain });
  defensePower += terrain;
  if (enemyStructure) {
    const defense = structureDefense(enemyStructure, config);
    defensePower += defense;
    notes.push({ kind: 'structure', defense, castle: enemyStructure.castle });
  }

  const castleHolds =
    !!enemyStructure &&
    needsSiege(enemyStructure, config) &&
    !bombard &&
    !((attacker.units.siege ?? 0) > 0);

  attackPower = round1(attackPower);
  defensePower = round1(defensePower);
  const winChance = winChanceAgainst(attackPower, defensePower);
  return {
    known: true,
    attackPower,
    defensePower,
    winChance,
    verdict: verdictFor(winChance),
    bombard,
    capturesStructure: !!enemyStructure && !bombard && !castleHolds,
    castleHolds,
    notes,
  };
}
