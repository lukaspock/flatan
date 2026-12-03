// Rules module: robber
// A rolled 7: players over the card limit discard half (random cards), then the active player
// moves the robber to a land hex and steals one random card (Plan 8.3, 8.10).
// Owns commands: robber:move
import { bagGet, bagSub, bagTotal, bagAdd } from '../bag';
import { verticesOfHex } from '../coords';
import { refreshKnowledge } from '../fog/knowledge';
import { computeVisible } from '../fog/vision';
import { pick, shuffle } from '../rng';
import {
  RESOURCES,
  type Bag,
  type GameEvent,
  type GameState,
  type PlayerId,
  type Res,
} from '../types';
import { getPlayer, playerName, requireActiveTurn, cloneState } from './guards';
import { defineHandler, fail, ok, type HandlerMap, type RuleContext } from './types';

/** Every card in a hand as a flat list, e.g. {wood:2, ore:1} -> [wood, wood, ore]. */
function cardsOf(hand: Bag): Res[] {
  return RESOURCES.flatMap((r) => Array<Res>(bagGet(hand, r)).fill(r));
}

function bagOf(cards: Res[]): Bag {
  return cards.reduce<Bag>((bag, r) => bagAdd(bag, { [r]: 1 }), {});
}

function describe(bag: Bag): string {
  return RESOURCES.filter((r) => (bag[r] ?? 0) > 0)
    .map((r) => `${bag[r]} ${r}`)
    .join(', ');
}

/**
 * Players holding more than config.discardThreshold cards lose half of them (rounded down), chosen
 * at random with ctx.rng. Returns a new state and events: a public one with the count and a private
 * one telling the player what they lost.
 */
export function discardForSeven(
  state: GameState,
  ctx: Pick<RuleContext, 'rng' | 'config'>,
): { state: GameState; events: GameEvent[] } {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  for (const player of next.players) {
    const total = bagTotal(player.hand);
    if (total <= ctx.config.discardThreshold) continue;
    const count = Math.floor(total / 2);
    const lost = shuffle(ctx.rng, cardsOf(player.hand)).slice(0, count);
    const lostBag = bagOf(lost);
    player.hand = bagSub(player.hand, lostBag);
    events.push({
      kind: 'discard',
      text: `${player.name} discarded ${count} cards.`,
      actor: player.id,
      public: true,
    });
    events.push({
      kind: 'discard-detail',
      text: `You discarded ${describe(lostBag)}.`,
      actor: player.id,
    });
  }
  return { state: next, events };
}

/** Other players with a structure on a corner of this hex. */
export function robberVictims(state: GameState, hex: string, thief: PlayerId): PlayerId[] {
  const owners = new Set<PlayerId>();
  for (const vertex of verticesOfHex(hex)) {
    const owner = state.structures[vertex]?.owner;
    if (owner && owner !== thief) owners.add(owner);
  }
  return state.players.map((p) => p.id).filter((id) => owners.has(id));
}

/** One message for every hex the robber cannot go to without revealing anything about the map. */
export const ROBBER_REFUSED = 'The robber cannot go there.';

export const handlers: HandlerMap = {
  'robber:move': defineHandler<'robber:move'>((state, playerId, cmd, ctx) => {
    const err = requireActiveTurn(state, playerId, 'robber');
    if (err) return fail(err);
    const hex = state.hexes[cmd.hex];
    const fog = state.settings.fog;
    // With fog on, a hex the player has not explored, a sea hex and a hex that does not exist all
    // get the SAME answer, so probing ids never reveals terrain (Plan 7.4).
    const visible = fog ? computeVisible(state, playerId) : undefined;
    if (fog) {
      const explored = refreshKnowledge(state, playerId, visible).explored;
      if (!hex || hex.terrain === 'sea' || !explored.includes(cmd.hex)) {
        return fail(ROBBER_REFUSED);
      }
    } else if (!hex || hex.terrain === 'sea') {
      return fail('The robber can only stand on land.');
    }
    // Out of sight the robber's position is secret, so it cannot be named in an error.
    const inSight = !visible || visible.has(cmd.hex);
    if (cmd.hex === state.robber && inSight) {
      return fail('The robber must move to a different hex.');
    }

    const candidates = robberVictims(state, cmd.hex, playerId);
    const withCards = candidates.filter((id) => bagTotal(getPlayer(state, id).hand) > 0);
    let victim: PlayerId | undefined;
    if (!inSight) {
      // Buildings out of sight must not be revealed by errors: steal from a random one, if any.
      if (withCards.length > 0) victim = pick(ctx.rng, withCards);
    } else if (cmd.victim !== undefined) {
      if (!candidates.includes(cmd.victim))
        return fail('That player has no building next to this hex.');
      victim = cmd.victim;
    } else if (withCards.length === 1) {
      victim = withCards[0];
    } else if (withCards.length > 1) {
      return fail('Choose which player to steal from.');
    }

    const next = cloneState(state);
    next.robber = cmd.hex;
    next.turn.phase = 'main';
    const thiefName = playerName(next, playerId);
    const events: GameEvent[] = [
      {
        kind: 'robber',
        text: `${thiefName} moved the robber.`,
        actor: playerId,
        at: [cmd.hex],
        public: true,
      },
    ];

    const target = victim ? getPlayer(next, victim) : undefined;
    if (target && bagTotal(target.hand) > 0) {
      const card = pick(ctx.rng, cardsOf(target.hand));
      target.hand = bagSub(target.hand, { [card]: 1 });
      const thief = getPlayer(next, playerId);
      thief.hand = bagAdd(thief.hand, { [card]: 1 });
      events.push(
        {
          kind: 'steal',
          text: `${thiefName} stole a card from ${target.name}.`,
          actor: playerId,
          public: true,
        },
        { kind: 'steal-detail', text: `You stole 1 ${card} from ${target.name}.`, actor: playerId },
        { kind: 'stolen', text: `${thiefName} stole 1 ${card} from you.`, actor: target.id },
      );
    } else if (target) {
      events.push({
        kind: 'steal',
        text: `${target.name} had no cards to steal.`,
        actor: playerId,
        public: true,
      });
    }
    return ok(next, events);
  }),
};
