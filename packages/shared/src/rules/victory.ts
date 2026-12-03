// Rules module: victory
// Victory points, largest army, end-of-game detection. Owns commands: (none, it is called by turn.ts)
// Export your handlers in the `handlers` map below; rules/index.ts merges all modules.
import { balance } from '../config';
import type { GameState, PlayerId } from '../types';
import type { HandlerMap } from './types';

export const handlers: HandlerMap = {};

/** Public victory points of a player (settlement, city, castle). Largest army etc. come later. */
export function victoryPoints(state: GameState, playerId: PlayerId): number {
  let vp = 0;
  for (const s of Object.values(state.structures)) {
    if (s.owner !== playerId) continue;
    vp += balance.structures[s.kind].vp;
    if (s.castle) vp += balance.structures.castle.vpBonus;
  }
  return vp;
}
