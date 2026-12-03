// EXTENSION POINTS for the ships module (rules/ships.ts, written in the next wave).
//
// recruit.ts and move.ts / combat.ts handle LAND units only. As soon as a command involves ships
// they call the hook below. The default implementations answer "ships are not available yet".
// The ships module replaces them at import time:
//
//   import { registerShipHooks } from './units/hooks';
//   registerShipHooks({ recruit: myRecruit, move: myMove, attack: myAttack });
//
// Dispatch rules (so the ships agent knows when each hook fires):
//   recruit  command.unit is a ship type (scoutShip, tradeShip, transport, frigate, galleon).
//            The hook must do ALL checks (port, free berth, fleet cap, cost) and the placement.
//   move     the stack to move contains at least one ship unit (stack.units has a ship type).
//   attack   the attacking stack contains at least one ship unit (naval combat or bombard).
//            Use resolveCombat(... mode 'naval' | 'bombard') and applyBattle from rules/combat.ts.
// Hooks have the same signature as a rules handler, plus the typed command. They must be pure.
import type { CommandOf } from '../../protocol';
import type { GameState, PlayerId } from '../../types';
import { fail, type Result, type RuleContext } from '../types';

export type ShipHook<T extends 'recruit' | 'move' | 'attack'> = (
  state: GameState,
  playerId: PlayerId,
  command: CommandOf<T>,
  ctx: RuleContext,
) => Result;

export interface ShipHooks {
  recruit: ShipHook<'recruit'>;
  move: ShipHook<'move'>;
  attack: ShipHook<'attack'>;
}

const notYet = (): Result => fail('Ships are not available yet.');

/** The live hook table. Read it at call time (`shipHooks.recruit(...)`), never copy it. */
export const shipHooks: ShipHooks = {
  recruit: notYet,
  move: notYet,
  attack: notYet,
};

/** Replace some or all ship hooks (called once by rules/ships.ts when it is loaded). */
export function registerShipHooks(hooks: Partial<ShipHooks>): void {
  Object.assign(shipHooks, hooks);
}
