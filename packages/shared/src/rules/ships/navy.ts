// Ship hooks for recruit, move and attack (Plan 8.5 to 8.8). Registered by rules/ships.ts.
//
//  recruit  a port city's shipyard: port needed, galleon only at a port that is also a city, not
//           blockaded, fleet cap (3 per port), a free berth next to it; the ships appear there.
//  move     ships follow edges that touch water, 1 MP per step; they cannot enter a spot held by
//           another player's building or land units; stepping onto enemy ships is an ambush.
//  attack   naval battle against ships; bombardment of a coastal garrison (never captures).
import { bagHas, bagSub } from '../../bag';
import {
  RESOURCES,
  type Bag,
  type GameEvent,
  type GameState,
  type ShipUnit,
  type Stack,
  type UnitCounts,
  type VertexId,
} from '../../types';
import { neighbourVertices } from '../../coords';
import { isCityOrAbove } from '../../structures';
import { revealFrom } from '../../fog/knowledge';
import { stackRadius } from '../../fog/vision';
import { freeBerths, isValidVertex } from '../boardQueries';
import { applyBattle } from '../combat';
import { cloneState, getPlayer, missingText, playerName } from '../guards';
import type { ShipHooks } from '../units/hooks';
import {
  cleanUnits,
  containsUnits,
  describeUnits,
  enemyOccupants,
  movementPointsOf,
  newStackId,
  stacksAt,
  subUnits,
  unitEntries,
  unitTotal,
} from '../units/stacks';
import { fail, ok } from '../types';
import {
  fleetCap,
  fleetSize,
  isBlockaded,
  isSeaStep,
  mergeShipStacksAt,
  placeShipStack,
} from './shipUtils';

function scaled(cost: Bag, n: number): Bag {
  const out: Bag = {};
  for (const r of RESOURCES) if ((cost[r] ?? 0) > 0) out[r] = (cost[r] as number) * n;
  return out;
}

// =====================================================================================
// recruit
// =====================================================================================

export const recruitShip: ShipHooks['recruit'] = (state, playerId, cmd, ctx) => {
  const unit = cmd.unit as ShipUnit;
  const count = cmd.count ?? 1;
  if (!Number.isInteger(count) || count < 1) return fail('Pick at least one ship.');
  if (!isValidVertex(cmd.vertex)) return fail('That is not a valid spot.');
  const structure = state.structures[cmd.vertex];
  if (!structure || structure.owner !== playerId) {
    return fail('You can only build ships at your own port.');
  }
  if (!structure.port)
    return fail(
      'Ships can only be built at a port. Only a village with the Port archetype has a shipyard.',
    );
  if (unit === 'galleon' && !isCityOrAbove(structure.kind)) {
    return fail('A galleon can only be built at a port that is also a city.');
  }
  if (isBlockaded(state, cmd.vertex)) {
    return fail('Enemy warships blockade this port: its shipyard is closed until they leave.');
  }
  const fleet = fleetSize(state, playerId);
  const cap = fleetCap(state, playerId, ctx.config);
  if (fleet + count > cap) {
    return fail(
      `Your fleet is full: ${fleet} of ${cap} ships (a port village holds ${ctx.config.archetypes.port.fleetCap.village}, a port city ${ctx.config.archetypes.port.fleetCap.city}, a port capital ${ctx.config.archetypes.port.fleetCap.capital}).`,
    );
  }
  const berths = freeBerths(state, cmd.vertex, playerId);
  if (berths.length === 0) return fail('This port has no free sea spot next to it for a new ship.');
  const me = getPlayer(state, playerId);
  const cost = scaled(ctx.config.costs[unit], count);
  if (!bagHas(me.hand, cost)) return fail(missingText(me.hand, cost));

  const next = cloneState(state);
  const mine = getPlayer(next, playerId);
  mine.hand = bagSub(mine.hand, cost);
  // prefer a berth with none of our ships on it; otherwise join the fleet already there
  const berth = berths.find((b) => stacksAt(next, b).length === 0) ?? (berths[0] as VertexId);
  const stack: Stack = {
    id: newStackId(next),
    owner: playerId,
    vertex: berth,
    units: { [unit]: count },
    mpLeft: 0, // new ships can sail from your next turn on
    lastActedTurn: next.turn.n,
  };
  placeShipStack(next, stack);
  return ok(next, [
    {
      kind: 'recruit',
      text: `${playerName(next, playerId)} built ${describeUnits({ [unit]: count })}.`,
      actor: playerId,
      at: [cmd.vertex, berth],
    },
  ]);
};

// =====================================================================================
// move
// =====================================================================================

const BLOCKED = 'That way is blocked.';

export const moveShips: ShipHooks['move'] = (state, playerId, cmd, ctx) => {
  const stack = state.stacks[cmd.stackId] as Stack;
  if (cmd.path.length === 0) return fail('Pick where the ships should go.');
  if (stack.mpLeft <= 0) return fail('Those ships have no movement points left.');

  let part: UnitCounts = stack.units;
  let splitting = false;
  if (cmd.split && unitTotal(cmd.split) > 0) {
    if (unitEntries(cmd.split).some(([t]) => !isShipUnit(t))) {
      return fail('Land units cannot be split off a ship. Unload them first.');
    }
    if (!containsUnits(stack.units, cmd.split))
      return fail('The fleet does not have that many ships.');
    if (unitTotal(subUnits(stack.units, cmd.split)) > 0) {
      part = cleanUnits(cmd.split);
      splitting = true;
      if (stack.cargo && (part.transport ?? 0) > 0) {
        return fail('Unload the cargo first, or move the whole fleet.');
      }
    }
  }
  const fresh = stack.lastActedTurn < state.turn.n;
  const paceOf = (units: UnitCounts): number =>
    fresh
      ? movementPointsOf(units, ctx.config)
      : Math.min(stack.mpLeft, movementPointsOf(units, ctx.config));
  let mp = splitting ? paceOf(part) : stack.mpLeft;
  if (mp <= 0) return fail('Those ships have no movement points left.');

  const stepCost = ctx.config.ships.stepCost;
  const visited: VertexId[] = [stack.vertex];
  let here = stack.vertex;
  let ambushAt: VertexId | undefined;
  for (const v of cmd.path) {
    if (!isValidVertex(v)) return fail('That is not a valid spot.');
    if (!neighbourVertices(here).includes(v)) {
      return fail('The path must go from spot to neighbouring spot.');
    }
    if (!isSeaStep(state, here, v)) return fail('Ships cannot sail over land.');
    if (mp < stepCost) {
      return fail(
        `Not enough movement: this path needs more than the ${stack.mpLeft} movement points left.`,
      );
    }
    mp -= stepCost;
    visited.push(v);
    const enemy = enemyOccupants(state, v, playerId);
    if (enemy.shipStack) {
      ambushAt = v;
      break;
    }
    if (enemy.structure || enemy.landStack) return fail(BLOCKED);
    here = v;
  }

  const next0 = cloneState(state);
  const draftStack = next0.stacks[stack.id] as Stack;
  const mover: Stack = splitting
    ? {
        id: newStackId(next0),
        owner: playerId,
        vertex: stack.vertex,
        units: part,
        mpLeft: 0,
        lastActedTurn: next0.turn.n,
      }
    : draftStack;
  if (splitting) {
    draftStack.units = subUnits(draftStack.units, part);
    draftStack.mpLeft = paceOf(draftStack.units);
  } else {
    delete next0.stacks[stack.id];
  }
  mover.mpLeft = mp;
  mover.lastActedTurn = next0.turn.n;
  mover.vertex = ambushAt ? here : (visited[visited.length - 1] as VertexId);

  const next = revealFrom(next0, playerId, visited, stackRadius(mover, ctx.config));
  const who = playerName(next, playerId);
  const from = stack.vertex;
  const events: GameEvent[] = [];
  if (ambushAt) {
    if (mover.vertex !== from) {
      events.push({
        kind: 'move',
        text: `${who} sailed ${describeUnits(mover.units)} and ran into enemy ships.`,
        actor: playerId,
        at: [from, mover.vertex],
      });
    }
    // all enemy ships there defend together
    const defender = enemyOccupants(next, ambushAt, playerId).shipStack;
    if (defender) mergeShipStacksAt(next, ambushAt, defender.owner);
    const origin = mover.vertex;
    const report = applyBattle(next, mover, ambushAt, ctx, { mode: 'naval' });
    events.push(...report.events);
    settleAfterNaval(next, report.attackerStack, origin, ambushAt, playerId);
  } else {
    placeShipStack(next, mover);
    events.push({
      kind: 'move',
      text: `${who} sailed ${describeUnits(mover.units)}.`,
      actor: playerId,
      at: [from, mover.vertex],
    });
  }
  return ok(next, events);
};

/**
 * After a naval battle: a winner that would end up on a vertex still held by the enemy's
 * buildings or land units stays where it was, and ship stacks of one owner on a vertex merge.
 */
function settleAfterNaval(
  draft: GameState,
  placed: Stack | undefined,
  origin: VertexId,
  target: VertexId,
  owner: string,
): void {
  if (!placed) return;
  if (placed.vertex === target) {
    const enemy = enemyOccupants(draft, target, owner);
    if (enemy.landStack || enemy.structure) placed.vertex = origin;
  }
  mergeShipStacksAt(draft, placed.vertex, owner);
}

function isShipUnit(t: string): boolean {
  return ['scoutShip', 'tradeShip', 'transport', 'frigate', 'galleon'].includes(t);
}

// =====================================================================================
// attack
// =====================================================================================

export const attackFromSea: ShipHooks['attack'] = (state, playerId, cmd, ctx) => {
  const stack = state.stacks[cmd.stackId] as Stack;
  if (!isValidVertex(cmd.targetVertex)) return fail('That is not a valid spot.');
  if (!neighbourVertices(stack.vertex).includes(cmd.targetVertex)) {
    return fail('You can only attack the spot right next to your ships.');
  }
  if (!isSeaStep(state, stack.vertex, cmd.targetVertex)) {
    return fail('Ships can only attack across the water.');
  }
  if (stack.mpLeft <= 0) return fail('Those ships have no movement points left.');
  if (!unitEntries(stack.units).some(([t]) => ctx.config.units[t].atk > 0)) {
    return fail('These ships cannot attack.');
  }
  const enemy = enemyOccupants(state, cmd.targetVertex, playerId);
  const naval = enemy.shipStack !== undefined;
  if (!naval && !enemy.landStack && !enemy.structure)
    return fail('There is nothing to attack there.');
  if (!naval && !enemy.landStack) {
    return fail('Ships can only shell a garrison. There is no garrison there to bombard.');
  }

  const next = cloneState(state);
  const attacker = next.stacks[stack.id] as Stack;
  delete next.stacks[stack.id];
  if (naval && enemy.shipStack) mergeShipStacksAt(next, cmd.targetVertex, enemy.shipStack.owner);
  const origin = attacker.vertex;
  const report = applyBattle(next, attacker, cmd.targetVertex, ctx, {
    mode: naval ? 'naval' : 'bombard',
  });
  settleAfterNaval(next, report.attackerStack, origin, cmd.targetVertex, playerId);
  return ok(next, report.events);
};
