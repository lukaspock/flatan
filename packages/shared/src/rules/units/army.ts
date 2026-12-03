// Largest Army (Plan 8.11): most land supply, at least `minSupply`, strictly more than the holder.
// The holder is remembered in state.largestArmy so that ties keep it. victory.ts reads it through
// largestArmyHolder(), which is correct even if updateLargestArmy() was not called yet.
import { balance, type BalanceConfig } from '../../config';
import type { GameState, PlayerId } from '../../types';
import { stackSupply } from './stacks';

/** Land supply of a player: all land units, including those riding on ships as cargo. */
export function landSupply(
  state: GameState,
  playerId: PlayerId,
  config: BalanceConfig = balance,
): number {
  let sum = 0;
  for (const st of Object.values(state.stacks)) {
    if (st.owner !== playerId) continue;
    // Ship stacks only count their cargo, land stacks only their units.
    sum += stackSupply(st, config);
  }
  return sum;
}

/** Who holds Largest Army right now (given the stored previous holder). Pure. */
export function largestArmyHolder(
  state: GameState,
  config: BalanceConfig = balance,
): PlayerId | undefined {
  const min = config.combat.largestArmy.minSupply;
  const supply = new Map<PlayerId, number>();
  for (const p of state.players) supply.set(p.id, landSupply(state, p.id, config));
  const prev = state.largestArmy;
  const prevSupply = prev !== undefined ? (supply.get(prev) ?? 0) : 0;
  let best: PlayerId | undefined;
  let bestSupply = 0;
  for (const p of state.players) {
    const s = supply.get(p.id) ?? 0;
    if (s > bestSupply) {
      best = p.id;
      bestSupply = s;
    }
  }
  if (prev !== undefined && prevSupply >= min && prevSupply >= bestSupply) return prev;
  return best !== undefined && bestSupply >= min ? best : undefined;
}

/** New state with state.largestArmy refreshed; also returns who gained it (for a log line). */
export function updateLargestArmy(
  state: GameState,
  config: BalanceConfig = balance,
): { state: GameState; gained?: PlayerId } {
  const holder = largestArmyHolder(state, config);
  if (holder === state.largestArmy) return { state };
  const next = { ...state };
  if (holder === undefined) delete next.largestArmy;
  else next.largestArmy = holder;
  return holder !== undefined ? { state: next, gained: holder } : { state: next };
}
