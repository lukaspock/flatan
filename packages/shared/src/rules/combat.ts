// Rules module: combat (Plan 8.8)
// Owns commands: attack, pillage.
//
// Layout of this file:
//   1. resolveCombat()  the pure combat engine (no state, only dice from the rng). Used by land
//                       battles here and by the ships module for naval battles and bombardment.
//   2. applyBattle()    applies an outcome to a cloned GameState: casualties, capture, retreat,
//                       occupation, elimination. Shared by `attack` and by ambushes in move.ts.
//   3. handlers         attack, pillage.
import { balance, type BalanceConfig } from '../config';
import { needsSiege, structureDefense } from '../structures';
import {
  edgeBetween,
  edgesOfVertex,
  hexesOfVertex,
  neighbourVertices,
  verticesOfEdge,
} from '../coords';
import { rollDie, type Rng } from '../rng';
import {
  type GameEvent,
  type GameState,
  type PlayerId,
  type Stack,
  type StructureKind,
  type Terrain,
  type UnitCounts,
  type UnitType,
  type VertexId,
  type Archetype,
} from '../types';
import { isLandEdge, isSeaEdge, isValidEdge, isValidVertex } from './boardQueries';
import { cloneState, playerName, requireMainPhase } from './guards';
import { updateLargestArmy } from './units/army';
import { applyEliminations } from './units/elimination';
import { shipHooks } from './units/hooks';
import {
  cleanUnits,
  describeUnits,
  enemyOccupants,
  hasShips,
  isLandStack,
  placeStack,
  removeWeakest,
  stackSupply,
  stacksAt,
  trimCargo,
  unitEntries,
  unitTotal,
} from './units/stacks';
import { defineHandler, fail, ok, type HandlerMap, type RuleContext } from './types';

// =====================================================================================
// 1. The pure engine
// =====================================================================================

/** Anything with unit counts: a Stack, or just `{ units }` in tests. */
export interface CombatSide {
  units: UnitCounts;
}

/** The structure being attacked (only what combat needs). */
export interface CombatStructure {
  kind: StructureKind;
  castle: boolean;
  port?: boolean;
  archetype?: Archetype;
}

/**
 *  'land'    stacks on land; terrain and structure count; siege x4 vs structures; may capture.
 *  'naval'   ships against ships at sea: no terrain, no structure, no counters (not in the matrix).
 *  'bombard' ships shelling a coastal structure/garrison: attack x bombardMult, damage to the
 *            garrison only (never captures, the bombarding ships take no casualties).
 */
export type CombatMode = 'land' | 'naval' | 'bombard';

/** Terrain context of the fight. */
export interface TerrainContext {
  mode?: CombatMode; // default 'land'
  /** Terrains of the hexes touching the defended vertex (land mode and bombard). */
  hexTerrains?: readonly Terrain[];
  /** True when the attackers come from a ship onto land (x amphibiousMult). */
  amphibious?: boolean;
  config?: BalanceConfig;
}

export interface CombatOutcome {
  mode: CombatMode;
  dice: [number, number]; // [attacker die, defender die]
  attackPower: number;
  defensePower: number;
  attackRoll: number;
  defenseRoll: number;
  terrainBonus: number;
  structureDefense: number;
  attackerWins: boolean;
  attackerLosses: UnitCounts;
  defenderLosses: UnitCounts;
  attackerSurvivors: UnitCounts;
  defenderSurvivors: UnitCounts;
  /** Attacker won against a structure it may take (castle rule satisfied). */
  structureCaptured: boolean;
  /** Attacker won against a castle but has no siege engine: only casualties, nothing else changes. */
  castleProtected: boolean;
  /** Defender survivors (if any) must leave the vertex. */
  defenderMustRetreat: boolean;
  /** Attacker survivors take over the vertex. */
  attackerOccupies: boolean;
}

/** Counter multiplier of one attacking unit against a mix of enemy units (weighted by share). */
export function counterMult(
  unit: UnitType,
  enemy: UnitCounts,
  config: BalanceConfig = balance,
): number {
  const total = unitTotal(enemy);
  if (total === 0) return 1;
  const row = (
    config.combat.counters as Partial<Record<UnitType, Partial<Record<UnitType, number>>>>
  )[unit];
  if (!row) return 1;
  let mult = 0;
  for (const [type, n] of unitEntries(enemy)) mult += (n / total) * (row[type] ?? 1);
  return mult;
}

/** Terrain bonus of a vertex: the best bonus of any hex touching it (hills 1, mountains 2, forest 1). */
export function terrainBonusOf(
  terrains: readonly Terrain[],
  config: BalanceConfig = balance,
): number {
  const t = config.combat.terrainBonus;
  let best = 0;
  for (const terrain of terrains) {
    const bonus =
      terrain === 'brick'
        ? t.hills
        : terrain === 'ore'
          ? t.mountains
          : terrain === 'wood'
            ? t.wood
            : 0;
    best = Math.max(best, bonus);
  }
  return best;
}

/** Defence value of a structure: by level, replaced by the Fortress value for fortress archetypes. */
export function structureDefenseOf(s: CombatStructure, config: BalanceConfig = balance): number {
  return structureDefense(s, config);
}

function lossCount(total: number, share: number, config: BalanceConfig): number {
  return Math.min(
    total,
    Math.max(0, Math.floor(total * share * config.combat.winnerLossFactor + 1e-9)),
  );
}

/**
 * Resolve one battle (Plan 8.8). Pure apart from two dice drawn from `rng` (attacker first).
 *
 *   attackPower  = sum atk x counterMult(vs defender mix) x structureMult (siege vs structure)
 *                  x amphibiousMult (if amphibious) x bombardMult (bombard)
 *   defensePower = sum def x counterMult(vs attacker mix) + terrainBonus + structureDefense
 *   attacker wins iff attackPower + d6 > defensePower + d6 (ties go to the defender)
 *   loser loses ceil(0.7 x units), lowest value first; the winner loses
 *   floor(units x (loser roll / (both rolls)) x 0.5)
 *
 * `defenderStack` and `defenderStructure` may not both be missing. Naval mode ignores the
 * structure and terrain. The function never touches game state; applyBattle does that.
 */
export function resolveCombat(
  attackerStack: CombatSide,
  defenderStack: CombatSide | undefined,
  defenderStructure: CombatStructure | undefined,
  terrain: TerrainContext,
  rng: Rng,
): CombatOutcome {
  const config = terrain.config ?? balance;
  const mode: CombatMode = terrain.mode ?? 'land';
  const structure = mode === 'naval' ? undefined : defenderStructure;
  const attUnits = cleanUnits(attackerStack.units);
  const defUnits = cleanUnits(defenderStack?.units ?? {});
  if (unitTotal(attUnits) === 0) throw new Error('resolveCombat: the attacker has no units');
  if (unitTotal(defUnits) === 0 && !structure) {
    throw new Error('resolveCombat: nothing to fight (no defending units, no structure)');
  }

  const terrainBonus = mode === 'naval' ? 0 : terrainBonusOf(terrain.hexTerrains ?? [], config);
  const structureDefense = structure ? structureDefenseOf(structure, config) : 0;

  let attackPower = 0;
  for (const [type, n] of unitEntries(attUnits)) {
    let per = config.units[type].atk * counterMult(type, defUnits, config);
    if (type === 'siege' && structure && mode === 'land') {
      per *= config.units.siege.structureMult ?? 1;
    }
    attackPower += per * n;
  }
  if (terrain.amphibious && mode === 'land') attackPower *= config.combat.amphibiousMult;
  if (mode === 'bombard') attackPower *= config.combat.bombardMult;

  let defensePower = terrainBonus + structureDefense;
  for (const [type, n] of unitEntries(defUnits)) {
    defensePower += config.units[type].def * counterMult(type, attUnits, config) * n;
  }

  const attackDie = rollDie(rng);
  const defenseDie = rollDie(rng);
  const attackRoll = attackPower + attackDie;
  const defenseRoll = defensePower + defenseDie;
  const attackerWins = attackRoll > defenseRoll;
  const rollSum = attackRoll + defenseRoll;

  const aTotal = unitTotal(attUnits);
  const dTotal = unitTotal(defUnits);
  const loserCount = (total: number): number =>
    Math.min(total, Math.ceil(config.combat.loserLossRatio * total - 1e-9));
  let aLoss: number;
  let dLoss: number;
  if (attackerWins) {
    dLoss = loserCount(dTotal);
    aLoss = lossCount(aTotal, defenseRoll / rollSum, config);
  } else {
    aLoss = loserCount(aTotal);
    dLoss = lossCount(dTotal, attackRoll / rollSum, config);
  }
  if (mode === 'bombard') {
    aLoss = 0; // ships shelling the coast are not hurt
    if (!attackerWins) dLoss = 0;
  }
  const a = removeWeakest(attUnits, aLoss, config);
  const d = removeWeakest(defUnits, dLoss, config);

  const hasSiege = (attUnits.siege ?? 0) > 0;
  const bombard = mode === 'bombard';
  const castleProtected =
    attackerWins &&
    !bombard &&
    mode === 'land' &&
    structure !== undefined &&
    needsSiege(structure, config) &&
    !hasSiege;
  const structureCaptured = attackerWins && !bombard && structure !== undefined && !castleProtected;
  const defenderMustRetreat =
    attackerWins && !bombard && !castleProtected && unitTotal(d.remaining) > 0;
  const attackerOccupies =
    attackerWins && !bombard && !castleProtected && unitTotal(a.remaining) > 0;

  return {
    mode,
    dice: [attackDie, defenseDie],
    attackPower,
    defensePower,
    attackRoll,
    defenseRoll,
    terrainBonus,
    structureDefense,
    attackerWins,
    attackerLosses: a.removed,
    defenderLosses: d.removed,
    attackerSurvivors: a.remaining,
    defenderSurvivors: d.remaining,
    structureCaptured,
    castleProtected,
    defenderMustRetreat,
    attackerOccupies,
  };
}

// =====================================================================================
// 2. Applying a battle to the game state
// =====================================================================================

/** Terrain context for a fight at `vertex` (reads the three hexes touching it). */
export function terrainContextAt(
  state: GameState,
  vertex: VertexId,
  mode: CombatMode = 'land',
  amphibious = false,
  config: BalanceConfig = balance,
): TerrainContext {
  const hexTerrains = hexesOfVertex(vertex).map((h) => state.hexes[h]?.terrain ?? 'sea');
  return { mode, hexTerrains, amphibious, config };
}

/**
 * Nearest friendly vertex to retreat to: breadth-first over the stack's own kind of edges (land
 * edges for land stacks, sea edges for ships), never through enemy pieces. Friendly = holds an
 * own structure (ships: an own port) or an own stack. Ties are broken by vertex id (deterministic).
 */
export function findRetreat(
  state: GameState,
  owner: PlayerId,
  from: VertexId,
  ships: boolean,
  forbidden: ReadonlySet<VertexId> = new Set(),
): VertexId | undefined {
  const blocked = (v: VertexId): boolean => {
    const s = state.structures[v];
    if (s && s.owner !== owner) return true;
    return stacksAt(state, v).some((x) => x.owner !== owner);
  };
  const friendly = (v: VertexId): boolean => {
    const s = state.structures[v];
    if (s && s.owner === owner && (!ships || s.port)) return true;
    return stacksAt(state, v).some((x) => x.owner === owner && isLandStack(x) === !ships);
  };
  const seen = new Set<VertexId>([from]);
  let frontier: VertexId[] = [from];
  while (frontier.length > 0) {
    const next: VertexId[] = [];
    for (const v of frontier) {
      for (const n of neighbourVertices(v).sort()) {
        if (seen.has(n)) continue;
        seen.add(n);
        const e = edgeBetween(v, n);
        if (!e || !(ships ? isSeaEdge(state, e) : isLandEdge(state, e))) continue;
        if (forbidden.has(n) || blocked(n)) continue;
        next.push(n);
      }
    }
    const found = next.filter(friendly).sort()[0];
    if (found) return found;
    frontier = next;
  }
  return undefined;
}

export interface BattleOptions {
  mode?: CombatMode;
  amphibious?: boolean;
}

export interface BattleReport {
  outcome: CombatOutcome;
  events: GameEvent[];
  /** The attacker's surviving stack as placed on the board (undefined if wiped out). */
  attackerStack?: Stack;
}

/**
 * Fight at `targetVertex` and apply everything to `draft` (already cloned by the caller).
 * `attacker` must be DETACHED (not in draft.stacks; it stands on `attacker.vertex`, usually next
 * to the target). Survivors are placed back (merging with own stacks) at their final vertex.
 * Costs the attacker all movement points. Also refreshes eliminations and Largest Army.
 */
export function applyBattle(
  draft: GameState,
  attacker: Stack,
  targetVertex: VertexId,
  ctx: Pick<RuleContext, 'rng' | 'config'>,
  options: BattleOptions = {},
): BattleReport {
  const mode = options.mode ?? 'land';
  const config = ctx.config;
  const enemy = enemyOccupants(draft, targetVertex, attacker.owner);
  const defStack = mode === 'naval' ? enemy.shipStack : enemy.landStack;
  const structure = mode === 'naval' ? undefined : enemy.structure;
  if (!defStack && !structure) throw new Error('applyBattle: nothing to attack at that vertex');
  const defOwner = (defStack?.owner ?? structure?.owner) as PlayerId;
  const attName = playerName(draft, attacker.owner);
  const defName = playerName(draft, defOwner);

  const terrain = terrainContextAt(draft, targetVertex, mode, options.amphibious ?? false, config);
  const outcome = resolveCombat(attacker, defStack, structure, terrain, ctx.rng);

  const events: GameEvent[] = [];
  const at = [attacker.vertex, targetVertex];
  const origin = attacker.vertex;

  // casualties
  const attackerUnitsBefore = attacker.units;
  const defenderUnitsBefore = defStack?.units ?? {};
  attacker.units = outcome.attackerSurvivors;
  trimCargo(attacker, config);
  attacker.mpLeft = 0;
  attacker.lastActedTurn = draft.turn.n;
  if (defStack) {
    defStack.units = outcome.defenderSurvivors;
    trimCargo(defStack, config);
    if (unitTotal(defStack.units) === 0) delete draft.stacks[defStack.id];
  }

  const verb = mode === 'bombard' ? 'bombarded' : 'attacked';
  const what = defStack
    ? `${defName}'s ${describeUnits(defenderUnitsBefore)}`
    : `${defName}'s ${structure ? `${structure.castle ? 'fortress ' : ''}${structure.kind}` : 'building'}`;
  events.push({
    kind: mode === 'naval' ? 'naval-battle' : 'battle',
    text:
      `${attName} ${verb} ${what} with ${describeUnits(attackerUnitsBefore)}: ` +
      `${outcome.attackerWins ? 'the attackers win' : 'the defenders hold'} ` +
      `(${round(outcome.attackRoll)} against ${round(outcome.defenseRoll)}). ` +
      `Attackers lost ${describeUnits(outcome.attackerLosses)}, defenders lost ${describeUnits(outcome.defenderLosses)}.`,
    actor: attacker.owner,
    at,
  });

  // consequences
  if (outcome.attackerWins) {
    if (outcome.castleProtected) {
      events.push({
        kind: 'castle-holds',
        text: `${defName}'s fortress cannot be taken without a siege engine.`,
        actor: attacker.owner,
        at: [targetVertex],
      });
    }
    if (defStack && outcome.defenderMustRetreat && draft.stacks[defStack.id]) {
      delete draft.stacks[defStack.id];
      const ships = hasShips(defStack.units);
      const dest = findRetreat(draft, defStack.owner, targetVertex, ships, new Set([origin]));
      if (dest) {
        defStack.vertex = dest;
        defStack.mpLeft = 0;
        placeStack(draft, defStack);
        events.push({
          kind: 'retreat',
          text: `${defName}'s survivors retreat.`,
          actor: defOwner,
          at: [targetVertex, dest],
        });
      } else {
        events.push({
          kind: 'destroyed',
          text: `${defName}'s survivors have nowhere to retreat and are destroyed.`,
          actor: defOwner,
          at: [targetVertex],
        });
      }
    }
    if (outcome.structureCaptured && structure) {
      const s = draft.structures[targetVertex];
      if (s) {
        s.owner = attacker.owner; // keeps kind and archetype
        // Only one capital per player: a second one falls back to a city.
        const hasCapital = Object.entries(draft.structures).some(
          ([v, o]) => v !== targetVertex && o.owner === attacker.owner && o.kind === 'capital',
        );
        if (s.kind === 'capital' && hasCapital) s.kind = 'city';
        events.push({
          kind: 'capture',
          text: `${attName} captured ${defName}'s ${s.castle ? 'fortress ' : ''}${s.kind}.`,
          actor: attacker.owner,
          at: [targetVertex],
          public: true,
        });
      }
    }
    if (outcome.attackerOccupies) attacker.vertex = targetVertex;
  }

  let placed: Stack | undefined;
  if (unitTotal(attacker.units) > 0) {
    placed = placeStack(draft, attacker);
  } else {
    delete draft.stacks[attacker.id];
  }

  events.push(...applyEliminations(draft, [attacker.owner, defOwner]));
  const army = updateLargestArmy(draft, config);
  if (army.state.largestArmy !== draft.largestArmy) {
    if (army.state.largestArmy === undefined) delete draft.largestArmy;
    else draft.largestArmy = army.state.largestArmy;
    if (army.gained) {
      events.push({
        kind: 'largest-army',
        text: `${playerName(draft, army.gained)} now has the Largest Army.`,
        public: true,
      });
    }
  }
  return placed ? { outcome, events, attackerStack: placed } : { outcome, events };
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

// =====================================================================================
// 3. Commands
// =====================================================================================

export const handlers: HandlerMap = {
  attack: defineHandler<'attack'>((state, playerId, cmd, ctx) => {
    const err = requireMainPhase(state, playerId);
    if (err) return fail(err);
    const stack = state.stacks[cmd.stackId];
    if (!stack || stack.owner !== playerId) return fail('You do not have that stack.');
    if (!isLandStack(stack)) return shipHooks.attack(state, playerId, cmd, ctx);
    if (!isValidVertex(cmd.targetVertex)) return fail('That is not a valid spot.');
    if (!neighbourVertices(stack.vertex).includes(cmd.targetVertex)) {
      return fail('You can only attack the spot right next to your stack.');
    }
    const edge = edgeBetween(stack.vertex, cmd.targetVertex);
    if (!edge || !isLandEdge(state, edge)) return fail('Land units cannot cross open water.');
    if (stack.mpLeft <= 0) return fail('That stack has no movement points left.');
    if (!unitEntries(stack.units).some(([t]) => ctx.config.units[t].atk > 0)) {
      return fail('These units cannot attack.');
    }
    const enemy = enemyOccupants(state, cmd.targetVertex, playerId);
    if (!enemy.landStack && !enemy.structure) {
      return fail(
        enemy.shipStack ? 'Land units cannot attack ships.' : 'There is nothing to attack there.',
      );
    }

    const next = cloneState(state);
    const attacker = next.stacks[stack.id] as Stack;
    delete next.stacks[stack.id];
    const report = applyBattle(next, attacker, cmd.targetVertex, ctx);
    return ok(next, report.events);
  }),

  pillage: defineHandler<'pillage'>((state, playerId, cmd, ctx) => {
    const err = requireMainPhase(state, playerId);
    if (err) return fail(err);
    const stack = state.stacks[cmd.stackId];
    if (!stack || stack.owner !== playerId) return fail('You do not have that stack.');
    if (!isLandStack(stack)) return fail('Ships cannot pillage roads.');
    if (!isValidEdge(cmd.edge)) return fail('That is not a valid road spot.');
    if (!edgesOfVertex(stack.vertex).includes(cmd.edge)) {
      return fail('You can only pillage a road that starts at your stack.');
    }
    const road = state.roads[cmd.edge];
    if (!road) return fail('There is no road there.');
    if (road.owner === playerId) return fail('That road is yours.');
    if (stack.mpLeft <= 0) return fail('That stack has no movement points left.');

    const next = cloneState(state);
    const mine = next.stacks[stack.id] as Stack;
    const supply = stackSupply(mine, ctx.config);
    const die = rollDie(ctx.rng);
    const success = die + supply >= ctx.config.combat.pillageThreshold;
    const victim = playerName(next, road.owner);
    const me = playerName(next, playerId);
    const [a, b] = verticesOfEdge(cmd.edge);
    const events: GameEvent[] = [];
    if (success) {
      (next.roads[cmd.edge] as { owner: PlayerId }).owner = playerId;
      events.push({
        kind: 'pillage',
        text: `${me} took over ${victim}'s road (rolled ${die} + ${supply} supply).`,
        actor: playerId,
        at: [cmd.edge, a, b],
      });
    } else {
      const lost = removeWeakest(mine.units, 1, ctx.config);
      mine.units = lost.remaining;
      events.push({
        kind: 'pillage-failed',
        text: `${me} failed to pillage ${victim}'s road (rolled ${die} + ${supply} supply) and lost ${describeUnits(lost.removed)}.`,
        actor: playerId,
        at: [cmd.edge, a, b],
      });
    }
    mine.mpLeft = 0;
    mine.lastActedTurn = next.turn.n;
    if (unitTotal(mine.units) === 0) delete next.stacks[mine.id];
    events.push(...applyEliminations(next, [playerId]));
    const army = updateLargestArmy(next, ctx.config);
    if (army.state.largestArmy !== next.largestArmy) {
      if (army.state.largestArmy === undefined) delete next.largestArmy;
      else next.largestArmy = army.state.largestArmy;
    }
    return ok(next, events);
  }),
};
