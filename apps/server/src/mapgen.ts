// Archipelago generator (Plan section 6). OWNED BY THE SERVER/MAPGEN AGENT.
// STUB: only the signature is fixed. Replace the body, keep the contract.
import { balance, type MapResult } from '@catan/shared';

export type MapParams = typeof balance.map;

/** Seeded, deterministic: the same (seed, playerCount, params) always gives the same map. */
export function generateMap(
  _seed: number,
  _playerCount: number,
  _params: MapParams = balance.map,
): MapResult {
  throw new Error('Map generation is not implemented yet');
}
