// Rules module: production
// Resource production from dice rolls (Plan 8.4). Owns commands: (none, turn.ts calls produce()).
//
// A hex with the rolled number pays every adjacent structure's owner: settlement 1, city 2
// (config.structures.*.production). The robber blocks its hex. A Gathering archetype adds to it.
import { balance, type BalanceConfig } from '../config';
import { bagAdd } from '../bag';
import { verticesOfHex } from '../coords';
import {
  RESOURCES,
  type Bag,
  type GameEvent,
  type GameState,
  type PlayerId,
  type Res,
} from '../types';
import { structureProduction } from '../structures';
import { cloneState } from './guards';
import type { HandlerMap } from './types';

export const handlers: HandlerMap = {};

/** What each player would receive for this roll. Pure, does not touch the state. */
export function productionFor(
  state: GameState,
  total: number,
  config: BalanceConfig = balance,
): Record<PlayerId, Bag> {
  const gains: Record<PlayerId, Bag> = {};
  for (const [hexId, hex] of Object.entries(state.hexes)) {
    if (hex.number !== total || hexId === state.robber) continue;
    if (!(RESOURCES as readonly string[]).includes(hex.terrain)) continue;
    const res = hex.terrain as Res;
    for (const vertex of verticesOfHex(hexId)) {
      const structure = state.structures[vertex];
      if (!structure) continue;
      const amount = structureProduction(structure, config);
      const bag = (gains[structure.owner] ??= {});
      bag[res] = (bag[res] ?? 0) + amount;
    }
  }
  return gains;
}

function describe(bag: Bag): string {
  return RESOURCES.filter((r) => (bag[r] ?? 0) > 0)
    .map((r) => `${bag[r]} ${r}`)
    .join(', ');
}

/** Pay out a (non-7) roll. Returns the new state plus one private event per player who gained. */
export function produce(
  state: GameState,
  total: number,
  config: BalanceConfig = balance,
): { state: GameState; events: GameEvent[] } {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  const gains = productionFor(next, total, config);
  for (const player of next.players) {
    const gain = gains[player.id];
    if (!gain) continue;
    player.hand = bagAdd(player.hand, gain);
    events.push({
      kind: 'produce',
      text: `You received ${describe(gain)}.`,
      actor: player.id,
    });
  }
  if (events.length === 0) {
    events.push({ kind: 'produce', text: 'Nobody received any resources.', public: true });
  }
  return { state: next, events };
}
