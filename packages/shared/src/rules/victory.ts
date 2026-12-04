// Rules module: victory
// Victory points and end-of-game detection (Plan 8.11). Owns commands: (none, turn.ts calls
// checkGameEnd() when a turn ends).
//
// HOOK for later features (Largest Army, Master of the Seas ...): add the points to
// extraVictoryPoints() below. Everything else (view, game end) reads victoryPoints().
import { balance, type BalanceConfig } from '../config';
import type { GameState, PlayerId } from '../types';
import { masterOfTheSeasHolder } from './ships/shipUtils';
import { hiddenVictoryPoints } from './devcards';
import { largestArmyHolder } from './units/army';
import type { HandlerMap } from './types';

export const handlers: HandlerMap = {};

/**
 * Bonus points that do not come from structures: Largest Army (+2, see units/army.ts) and Master
 * of the Seas (+2: strictly the most warship value, at least 3; see ships/shipUtils.ts).
 */
export function extraVictoryPoints(
  state: GameState,
  playerId: PlayerId,
  config: BalanceConfig = balance,
): number {
  let vp = 0;
  if (largestArmyHolder(state, config) === playerId) vp += config.combat.largestArmy.vp;
  if (masterOfTheSeasHolder(state, config) === playerId) vp += config.combat.masterOfTheSeas.vp;
  return vp;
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

/** Public points plus the secret Victory Point cards. Used to decide the winner. */
export function totalVictoryPoints(
  state: GameState,
  playerId: PlayerId,
  config: BalanceConfig = balance,
): number {
  return victoryPoints(state, playerId, config) + hiddenVictoryPoints(state, playerId, config);
}

function structureCount(state: GameState, playerId: PlayerId): number {
  return Object.values(state.structures).filter((s) => s.owner === playerId).length;
}

/**
 * Called at the END of a turn. Returns the winner when anybody has reached settings.vpTarget:
 * highest VP wins, ties go to the player with more structures, then to the earlier seat.
 * Eliminated players cannot win. In a game of two or more players the last player who is not
 * eliminated wins at once.
 */
export function checkGameEnd(
  state: GameState,
  config: BalanceConfig = balance,
): PlayerId | undefined {
  const contenders = state.players
    .map((p, seat) => ({
      id: p.id,
      seat,
      vp: totalVictoryPoints(state, p.id, config),
      structures: structureCount(state, p.id),
    }))
    .filter((c) => c.vp >= state.settings.vpTarget && !state.players[c.seat]?.eliminated);
  contenders.sort((a, b) => b.vp - a.vp || b.structures - a.structures || a.seat - b.seat);
  if (contenders[0]) return contenders[0].id;
  const alive = state.players.filter((p) => !p.eliminated);
  return state.players.length > 1 && alive.length === 1 ? alive[0]?.id : undefined;
}
