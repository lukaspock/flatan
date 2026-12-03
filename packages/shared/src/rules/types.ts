// Contracts for the rules plug-in system.
//
// A Handler is a PURE function: it must not mutate the state it receives (structuredClone it
// first) and must not do I/O. Randomness only through ctx.rng. Every rules area lives in its own
// module under rules/ and exports `handlers`; rules/index.ts merges them.
import type { BalanceConfig } from '../config';
import type { Command, CommandOf, CommandType } from '../protocol';
import type { Rng } from '../rng';
import type { GameEvent, GameState, PlayerId } from '../types';

export interface RuleContext {
  /** Handle on the seeded PRNG. applyCommand writes its final state back to state.rngState. */
  rng: Rng;
  config: BalanceConfig;
  /** Current time in ms (injected so tests are deterministic). */
  now: number;
}

export type Result =
  { ok: true; state: GameState; events: GameEvent[] } | { ok: false; error: string };

export type Handler = (
  state: GameState,
  playerId: PlayerId,
  command: Command,
  ctx: RuleContext,
) => Result;

/** What each rules module exports as `handlers`. */
export type HandlerMap = Partial<Record<CommandType, Handler>>;

/** Typed handler for ONE command: `defineHandler<'build:road'>((state, pid, cmd, ctx) => ...)`. */
export function defineHandler<T extends CommandType>(
  fn: (state: GameState, playerId: PlayerId, command: CommandOf<T>, ctx: RuleContext) => Result,
): Handler {
  return fn as unknown as Handler;
}

export function ok(state: GameState, events: GameEvent[] = []): Result {
  return { ok: true, state, events };
}

/** `error` must be plain language a player can understand ("You need 1 more brick."). */
export function fail(error: string): Result {
  return { ok: false, error };
}
