// Rules module: move
// Movement of land stacks along vertices and edges, split, merge and ambush (Plan 8.7).
// Owns command: move.
//
// Rules in short:
//  - one step = one edge that touches at least one land hex; cost 1, or 0.5 on your own road.
//  - the whole path must be affordable, otherwise nothing happens.
//  - `split` moves only part of a stack (the rest stays; both parts keep their own pace).
//  - arriving on a vertex where you already have a land stack merges the two (movement points =
//    the lower of the two).
//  - stepping onto a vertex with enemy units or a building is an ambush: the stack stops in front
//    of it, terrain along the way is revealed first, then the battle is fought (see combat.ts).
//  - moving into unexplored territory is allowed.
//  - ship stacks are handled by the ships module through units/hooks.ts.
import { edgeBetween, neighbourVertices } from '../coords';
import { revealFrom } from '../fog/knowledge';
import { stackRadius } from '../fog/vision';
import type { GameEvent, Stack, UnitCounts, VertexId } from '../types';
import { isLandEdge, isValidVertex } from './boardQueries';
import { applyBattle } from './combat';
import { cloneState, playerName, requireMainPhase } from './guards';
import { shipHooks } from './units/hooks';
import {
  cleanUnits,
  containsUnits,
  describeUnits,
  enemyOccupants,
  hasShips,
  isLandStack,
  movementPointsOf,
  newStackId,
  placeStack,
  subUnits,
  unitTotal,
} from './units/stacks';
import { defineHandler, fail, ok, type HandlerMap } from './types';

/** Cost of one land step over `edge` for `owner` (0.5 on their own road). */
export function landStepCost(
  roads: Record<string, { owner: string }>,
  edge: string,
  owner: string,
): number {
  return roads[edge]?.owner === owner ? 0.5 : 1;
}

export const handlers: HandlerMap = {
  move: defineHandler<'move'>((state, playerId, cmd, ctx) => {
    const err = requireMainPhase(state, playerId);
    if (err) return fail(err);
    const stack = state.stacks[cmd.stackId];
    if (!stack || stack.owner !== playerId) return fail('You do not have that stack.');
    if (!isLandStack(stack)) return shipHooks.move(state, playerId, cmd, ctx);
    if (cmd.path.length === 0) return fail('Pick where the stack should go.');
    if (stack.mpLeft <= 0) return fail('That stack has no movement points left.');

    // which units go?
    let part: UnitCounts = stack.units;
    let splitting = false;
    if (cmd.split && unitTotal(cmd.split) > 0) {
      if (hasShips(cmd.split)) return fail('Ships cannot be split off a land stack.');
      if (!containsUnits(stack.units, cmd.split)) {
        return fail('The stack does not have that many units.');
      }
      if (unitTotal(subUnits(stack.units, cmd.split)) > 0) {
        part = cleanUnits(cmd.split);
        splitting = true;
      }
    }

    // movement points of the moving part and of what stays behind
    const fresh = stack.lastActedTurn < state.turn.n;
    const paceOf = (units: UnitCounts): number =>
      fresh
        ? movementPointsOf(units, ctx.config)
        : Math.min(stack.mpLeft, movementPointsOf(units, ctx.config));
    let mp = splitting ? paceOf(part) : stack.mpLeft;
    if (mp <= 0) return fail('Those units have no movement points left.');

    // walk the path on the read-only state, collecting the result
    const visited: VertexId[] = [stack.vertex];
    let here = stack.vertex;
    let ambushAt: VertexId | undefined;
    for (const v of cmd.path) {
      if (!isValidVertex(v)) return fail('That is not a valid spot.');
      if (!neighbourVertices(here).includes(v))
        return fail('The path must go from spot to neighbouring spot.');
      const edge = edgeBetween(here, v);
      if (!edge || !isLandEdge(state, edge)) return fail('Land units cannot cross open water.');
      const cost = landStepCost(state.roads, edge, playerId);
      if (mp < cost) {
        return fail(
          `Not enough movement: this path needs more than the ${stack.mpLeft} movement points left.`,
        );
      }
      mp -= cost;
      visited.push(v);
      const enemy = enemyOccupants(state, v, playerId);
      if (enemy.landStack || enemy.structure) {
        ambushAt = v;
        break;
      }
      if (enemy.shipStack) return fail('Enemy ships are in the way.');
      here = v;
    }

    const next0 = cloneState(state);
    const events: GameEvent[] = [];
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

    // reveal terrain along the way first, then fight
    const next = revealFrom(next0, playerId, visited, stackRadius(mover, ctx.config));

    const who = playerName(next, playerId);
    const from = stack.vertex;
    if (ambushAt) {
      if (mover.vertex !== from) {
        events.push({
          kind: 'move',
          text: `${who} moved ${describeUnits(mover.units)} and ran into an enemy.`,
          actor: playerId,
          at: [from, mover.vertex],
        });
      }
      const report = applyBattle(next, mover, ambushAt, ctx);
      events.push(...report.events);
    } else {
      placeStack(next, mover);
      events.push({
        kind: 'move',
        text: `${who} moved ${describeUnits(mover.units)}.`,
        actor: playerId,
        at: [from, mover.vertex],
      });
    }
    return ok(next, events);
  }),
};
