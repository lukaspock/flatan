// Rules module: resign
// Owns commands: game:resign
//
// A player may leave a running game for good. Everything they own is removed (so nothing of theirs
// keeps blocking the board), they are marked eliminated (the existing elimination rules then skip
// their turns and keep them from winning), and when only one player is left that player wins.
import type { GameEvent, GameState } from '../types';
import { activePlayer, cloneState, getPlayer, playerName } from './guards';
import { beginTurnEvents } from './turn';
import { checkGameEnd } from './victory';
import { defineHandler, fail, ok, type HandlerMap } from './types';

export const handlers: HandlerMap = {
  'game:resign': defineHandler<'game:resign'>((state, playerId, _cmd, ctx) => {
    if (state.turn.phase === 'setup') {
      return fail('You cannot leave during the setup phase. Wait until the first turn.');
    }
    if (getPlayer(state, playerId).eliminated) return fail('You have already left the game.');
    if (state.players.length < 2) return fail('You are the only player: just leave the room.');

    const wasActive = activePlayer(state)?.id === playerId;
    const next: GameState = cloneState(state);
    getPlayer(next, playerId).eliminated = true;

    for (const [id, s] of Object.entries(next.structures)) {
      if (s.owner === playerId) delete next.structures[id];
    }
    for (const [id, r] of Object.entries(next.roads)) {
      if (r.owner === playerId) delete next.roads[id];
    }
    for (const [id, s] of Object.entries(next.stacks)) {
      if (s.owner === playerId) delete next.stacks[id];
    }
    next.tradeRoutes = next.tradeRoutes.filter((r) => r.owner !== playerId);
    delete next.beacons[playerId];
    delete next.pendingDiscards?.[playerId];
    if (next.tradeOffer?.from === playerId) delete next.tradeOffer;
    if (next.largestArmy === playerId) delete next.largestArmy;

    const events: GameEvent[] = [
      {
        kind: 'eliminated',
        text: `${playerName(next, playerId)} left the game.`,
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

    if (!wasActive) return ok(next, events);

    // The leaving player was on turn: hand over to the next player who is still in.
    let index = next.turn.index;
    for (let i = 0; i < next.players.length; i++) {
      index = (index + 1) % next.players.length;
      if (!next.players[index]?.eliminated) break;
    }
    delete next.tradeOffer;
    next.turn = { ...next.turn, index, n: next.turn.n + 1, phase: 'roll' };
    const begun = beginTurnEvents(next, ctx);
    return ok(begun.state, [...events, ...begun.events]);
  }),
};
