// Rules module: victory
// Victory points and end-of-game detection (Plan 8.11). Owns commands: (none, turn.ts calls
// checkGameEnd() when a turn ends).
//
// HOOK for later features (Largest Army, Master of the Seas ...): add the points to
// extraVictoryPoints() below. Everything else (view, game end) reads victoryPoints().
import { balance, type BalanceConfig } from '../config';
import type { GameState, PlayerId } from '../types';
import type { HandlerMap } from './types';

export const handlers: HandlerMap = {};

/** Bonus points that do not come from structures. Largest army etc. plug in here. */
export function extraVictoryPoints(
  _state: GameState,
  _playerId: PlayerId,
  _config: BalanceConfig = balance,
): number {
  return 0;
}

/** Public victory points of a player: settlement 1, city 2, castle +1, plus the extras hook. */
export function victoryPoints(
  state: GameState,
  playerId: PlayerId,
  config: BalanceConfig = balance,
): number {
  let vp = 0;
  for (const s of Object.values(state.structures)) {
    if (s.owner !== playerId) continue;
    vp += config.structures[s.kind].vp;
    if (s.castle) vp += config.structures.castle.vpBonus;
  }
  return vp + extraVictoryPoints(state, playerId, config);
}

function structureCount(state: GameState, playerId: PlayerId): number {
  return Object.values(state.structures).filter((s) => s.owner === playerId).length;
}

/**
 * Called at the END of a turn. Returns the winner when anybody has reached settings.vpTarget:
 * highest VP wins, ties go to the player with more structures, then to the earlier seat.
 */
export function checkGameEnd(
  state: GameState,
  config: BalanceConfig = balance,
): PlayerId | undefined {
  const contenders = state.players
    .map((p, seat) => ({
      id: p.id,
      seat,
      vp: victoryPoints(state, p.id, config),
      structures: structureCount(state, p.id),
    }))
    .filter((c) => c.vp >= state.settings.vpTarget);
  contenders.sort((a, b) => b.vp - a.vp || b.structures - a.structures || a.seat - b.seat);
  return contenders[0]?.id;
}
