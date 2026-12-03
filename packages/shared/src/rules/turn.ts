// Rules module: turn
// Turn flow: dice roll, end of turn, timers, chat. Calls production.ts after a roll.
// Owns commands: turn:roll,turn:end,chat
//
// Phases: setup -> roll -> (robber) -> main -> next player's roll ... -> ended.
// A 7 sends the turn through the robber phase; any other roll goes straight to main.
import { balance, type BalanceConfig } from '../config';
import { rollDie } from '../rng';
import type { GameEvent, GameState, UnitCounts } from '../types';
import { activePlayer, playerName, requireActiveTurn, cloneState } from './guards';
import { produce } from './production';
import { discardForSeven } from './robber';
import { checkGameEnd } from './victory';
import { defineHandler, fail, ok, type HandlerMap, type RuleContext } from './types';

/** A mixed stack moves at the pace of its slowest unit type. */
export function stackMovementPoints(units: UnitCounts, config: BalanceConfig = balance): number {
  const speeds = Object.entries(units)
    .filter(([, count]) => (count ?? 0) > 0)
    .map(([type]) => config.units[type as keyof BalanceConfig['units']].mp);
  return speeds.length > 0 ? Math.min(...speeds) : 0;
}

/**
 * Start-of-turn hook for the ACTIVE player: restores movement points of their stacks and ships
 * and (re)starts the turn timer. Other modules that need start-of-turn work (trade routes ...)
 * should be called from here. Pure: returns a new state.
 */
export function beginTurn(state: GameState, ctx: Pick<RuleContext, 'config' | 'now'>): GameState {
  const next = cloneState(state);
  const active = activePlayer(next);
  if (active) {
    for (const stack of Object.values(next.stacks)) {
      if (stack.owner === active.id) stack.mpLeft = stackMovementPoints(stack.units, ctx.config);
    }
  }
  if (next.settings.turnSeconds > 0) {
    next.turn.timerEndsAt = ctx.now + next.settings.turnSeconds * 1000;
  } else {
    delete next.turn.timerEndsAt;
  }
  return next;
}

export const handlers: HandlerMap = {
  'turn:roll': defineHandler<'turn:roll'>((state, playerId, _cmd, ctx) => {
    const err = requireActiveTurn(state, playerId, 'roll');
    if (err) return fail(err);

    const d1 = rollDie(ctx.rng);
    const d2 = rollDie(ctx.rng);
    const total = d1 + d2;
    let next = cloneState(state);
    next.lastRoll = { dice: [d1, d2], total };
    const events: GameEvent[] = [
      {
        kind: 'roll',
        text: `${playerName(next, playerId)} rolled ${total} (${d1} + ${d2}).`,
        actor: playerId,
        public: true,
      },
    ];

    if (total === 7) {
      const sevenResult = discardForSeven(next, ctx);
      next = sevenResult.state;
      next.turn.phase = 'robber';
      events.push(...sevenResult.events);
    } else {
      const production = produce(next, total, ctx.config);
      next = production.state;
      next.turn.phase = 'main';
      events.push(...production.events);
    }
    return ok(next, events);
  }),

  'turn:end': defineHandler<'turn:end'>((state, playerId, _cmd, ctx) => {
    const err = requireActiveTurn(state, playerId, 'main');
    if (err) return fail(err);

    let next = cloneState(state);
    delete next.tradeOffer; // open offers expire with the turn
    const events: GameEvent[] = [
      {
        kind: 'end-turn',
        text: `${playerName(next, playerId)} ended their turn.`,
        actor: playerId,
        public: true,
      },
    ];

    const winner = checkGameEnd(next, ctx.config);
    if (winner) {
      next.winner = winner;
      next.turn.phase = 'ended';
      delete next.turn.timerEndsAt;
      events.push({
        kind: 'victory',
        text: `${playerName(next, winner)} wins the game!`,
        actor: winner,
        public: true,
      });
      return ok(next, events);
    }

    next.turn = {
      ...next.turn,
      index: (next.turn.index + 1) % next.players.length,
      n: next.turn.n + 1,
      phase: 'roll',
    };
    next = beginTurn(next, ctx);
    return ok(next, events);
  }),

  chat: defineHandler<'chat'>((state, playerId, cmd) => {
    const text = cmd.text.trim();
    if (!text) return fail('Write a message first.');
    const event: GameEvent = {
      kind: 'chat',
      text: `${playerName(state, playerId)}: ${text}`,
      actor: playerId,
      public: true,
    };
    return ok(state, [event]);
  }),
};
