// Rules module: recruit
// Recruiting land units at a settlement or city (Plan 8.6). Owns command: recruit.
//
// Settlement: scout, infantry, archer. City (and port city, castle): also cavalry and siege.
// Supply cap: the supply of all your units (and cargo) may not exceed the supply of your
// structures (settlement 3, city 5, castle +4). Recruits arrive with 0 movement points: they can
// act from your next turn on. Ship types are passed to the ships module (units/hooks.ts).
import { bagHas, bagSub } from '../bag';
import type {
  Bag,
  GameEvent,
  GameState,
  LandUnit,
  PlayerId,
  Stack,
  StructureKind,
  UnitType,
} from '../types';
import { RESOURCES } from '../types';
import { isCityOrAbove } from '../structures';
import { isValidVertex } from './boardQueries';
import { cloneState, getPlayer, missingText, playerName, requireMainPhase } from './guards';
import { updateLargestArmy } from './units/army';
import { shipHooks } from './units/hooks';
import {
  describeUnits,
  isShipType,
  newStackId,
  placeStack,
  supplyCap,
  supplyUsed,
  unitName,
} from './units/stacks';
import { defineHandler, fail, ok, type HandlerMap, type Result, type RuleContext } from './types';

const BASIC: readonly LandUnit[] = ['scout', 'infantry', 'archer'];
const ADVANCED: readonly LandUnit[] = ['cavalry', 'siege'];

/** Land units a structure of this kind may recruit. */
export function landRecruitable(kind: StructureKind): LandUnit[] {
  return isCityOrAbove(kind) ? [...BASIC, ...ADVANCED] : [...BASIC];
}

function scaled(cost: Bag, n: number): Bag {
  const out: Bag = {};
  for (const r of RESOURCES) if ((cost[r] ?? 0) > 0) out[r] = (cost[r] as number) * n;
  return out;
}

export const handlers: HandlerMap = {
  recruit: defineHandler<'recruit'>((state, playerId, cmd, ctx) => {
    const err = requireMainPhase(state, playerId);
    if (err) return fail(err);
    if (isShipType(cmd.unit)) return shipHooks.recruit(state, playerId, cmd, ctx);
    return recruitLand(state, playerId, cmd, ctx, false);
  }),
};

/**
 * Recruit land units at one of the player's buildings. `free` skips the resource cost (the
 * Levy development card); the supply cap and the city rule still apply. The caller has checked
 * whose turn it is.
 */
export function recruitLand(
  state: GameState,
  playerId: PlayerId,
  cmd: { vertex: string; unit: UnitType; count?: number },
  ctx: Pick<RuleContext, 'config'>,
  free: boolean,
  what = 'recruited',
): Result {
  {
    const unit = cmd.unit as LandUnit;
    const count = cmd.count ?? 1;
    if (!Number.isInteger(count) || count < 1) return fail('Pick at least one unit.');
    if (!isValidVertex(cmd.vertex)) return fail('That is not a valid spot.');
    const structure = state.structures[cmd.vertex];
    if (!structure || structure.owner !== playerId)
      return fail('You can only recruit at your own buildings.');
    if (!landRecruitable(structure.kind).includes(unit)) {
      return fail(`${cap(unitName(unit))} units can only be recruited in a city.`);
    }

    const me = getPlayer(state, playerId);
    const cost = free ? {} : scaled(ctx.config.costs[unit], count);
    if (!bagHas(me.hand, cost)) return fail(missingText(me.hand, cost));

    const supply = (ctx.config.units[unit].supply ?? 0) * count;
    const used = supplyUsed(state, playerId, ctx.config);
    const limit = supplyCap(state, playerId, ctx.config);
    if (used + supply > limit) {
      return fail(
        `Not enough supply: your units use ${used} of ${limit}, and this needs ${supply} more. Build a city or castle first.`,
      );
    }

    let next = cloneState(state);
    const mine = getPlayer(next, playerId);
    mine.hand = bagSub(mine.hand, cost);
    const stack: Stack = {
      id: newStackId(next),
      owner: playerId,
      vertex: cmd.vertex,
      units: { [unit]: count },
      mpLeft: 0,
      lastActedTurn: next.turn.n,
    };
    placeStack(next, stack);
    const events: GameEvent[] = [
      {
        kind: 'recruit',
        text: `${playerName(next, playerId)} ${what} ${describeUnits({ [unit]: count })}.`,
        actor: playerId,
        at: [cmd.vertex],
      },
    ];
    const army = updateLargestArmy(next, ctx.config);
    next = army.state;
    if (army.gained) {
      events.push({
        kind: 'largest-army',
        text: `${playerName(next, army.gained)} now has the Largest Army.`,
        actor: army.gained,
        public: true,
      });
    }
    return ok(next, events);
  }
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
