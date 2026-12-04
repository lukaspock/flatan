// Rules module: robber
// A rolled 7: players over the card limit choose half of their cards to discard, then the active
// player moves the robber to a land hex and steals one random card (Plan 8.3, 8.10).
// Owns commands: robber:move, robber:discard
import { bagGet, bagSub, bagTotal, bagAdd } from '../bag';
import { verticesOfHex } from '../coords';
import { refreshKnowledge } from '../fog/knowledge';
import { computeVisible } from '../fog/vision';
import { pick, shuffle } from '../rng';
import { protectedCards } from '../structures';
import {
  RESOURCES,
  type Bag,
  type GameEvent,
  type GameState,
  type PlayerId,
  type Res,
} from '../types';
import { getPlayer, playerName, requireActiveTurn, cloneState } from './guards';
import { defineHandler, fail, ok, type HandlerMap, type Result, type RuleContext } from './types';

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

/** How many cards a player owes after a 7 (0 when at or under the limit). */
export function discardOwed(hand: Bag, threshold: number, safe = 0): number {
  // Cards a Trade structure protects count neither towards the limit nor towards the discard.
  const total = Math.max(0, bagTotal(hand) - safe);
  return total > threshold ? Math.floor(total / 2) : 0;
}

/** Random cards for a discard of `count` (used for players who cannot or do not choose in time). */
export function randomDiscard(hand: Bag, count: number, rng: RuleContext['rng']): Bag {
  return bagOf(shuffle(rng, cardsOf(hand)).slice(0, count));
}

/** A sensible discard for bots: always drop a card from the biggest stack, so every kind survives. */
export function bestDiscard(hand: Bag, count: number): Bag {
  const left: Bag = { ...hand };
  const out: Bag = {};
  for (let i = 0; i < count; i++) {
    const top = [...RESOURCES].sort((a, b) => bagGet(left, b) - bagGet(left, a))[0] as Res;
    if (bagGet(left, top) <= 0) break;
    left[top] = bagGet(left, top) - 1;
    out[top] = (out[top] ?? 0) + 1;
  }
  return out;
}

function takeCards(player: GameState['players'][number], lost: Bag, events: GameEvent[]): void {
  player.hand = bagSub(player.hand, lost);
  const count = bagTotal(lost);
  events.push({
    kind: 'discard',
    text: `${player.name} discarded ${count} cards.`,
    actor: player.id,
    public: true,
  });
  events.push({
    kind: 'discard-detail',
    text: `You discarded ${describe(lost)}.`,
    actor: player.id,
  });
}

/**
 * A 7 was rolled: everybody over config.discardThreshold owes half of their cards (rounded down)
 * and chooses which ones go (command robber:discard). Players who are offline or idle cannot
 * choose, so random cards are taken at once; the server does the same for the rest when the
 * turn timer runs out. The robber cannot move while somebody still owes cards.
 */
export function discardForSeven(
  state: GameState,
  ctx: Pick<RuleContext, 'rng' | 'config'>,
): { state: GameState; events: GameEvent[] } {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  const owing: Record<PlayerId, number> = {};
  for (const player of next.players) {
    if (player.eliminated) continue;
    const safe = protectedCards(Object.values(next.structures), player.id, ctx.config);
    const count = discardOwed(player.hand, ctx.config.discardThreshold, safe);
    if (count === 0) continue;
    if (!player.connected || player.idle) {
      takeCards(player, randomDiscard(player.hand, count, ctx.rng), events);
    } else {
      owing[player.id] = count;
      events.push({
        kind: 'discard-owed',
        text: `${player.name} must discard ${count} cards.`,
        actor: player.id,
        public: true,
      });
    }
  }
  if (Object.keys(owing).length > 0) next.pendingDiscards = owing;
  else delete next.pendingDiscards;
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
  'robber:discard': defineHandler<'robber:discard'>((state, playerId, cmd) => {
    const owed = state.pendingDiscards?.[playerId];
    if (!owed) return fail('You do not have to discard any cards.');
    const player = getPlayer(state, playerId);
    const lost = cmd.cards;
    if (bagTotal(lost) !== owed) return fail(`Choose exactly ${owed} cards to discard.`);
    for (const r of RESOURCES) {
      if (bagGet(lost, r) > bagGet(player.hand, r)) return fail('You do not have those cards.');
    }
    const next = cloneState(state);
    const events: GameEvent[] = [];
    takeCards(getPlayer(next, playerId), lost, events);
    delete next.pendingDiscards?.[playerId];
    if (next.pendingDiscards && Object.keys(next.pendingDiscards).length === 0) {
      delete next.pendingDiscards;
    }
    return ok(next, events);
  }),

  'robber:move': defineHandler<'robber:move'>((state, playerId, cmd, ctx) => {
    const err = requireActiveTurn(state, playerId, 'robber');
    if (err) return fail(err);
    return moveRobber(state, playerId, cmd, ctx, 'main');
  }),
};

/**
 * Move the robber and steal a card. The caller has checked whose turn it is. `phaseAfter` is the
 * phase the turn ends up in ('main' after a 7; a Knight card keeps the current phase).
 */
export function moveRobber(
  state: GameState,
  playerId: PlayerId,
  cmd: { hex: string; victim?: string },
  ctx: Pick<RuleContext, 'rng' | 'config'>,
  phaseAfter: GameState['turn']['phase'],
): Result {
  {
    const waiting = Object.keys(state.pendingDiscards ?? {});
    if (waiting.length > 0) {
      return fail(
        `Waiting for ${waiting.map((id) => playerName(state, id)).join(', ')} to discard.`,
      );
    }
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
    const stealable = (id: PlayerId): boolean =>
      bagTotal(getPlayer(state, id).hand) >
      protectedCards(Object.values(state.structures), id, ctx.config);
    const withCards = candidates.filter(stealable);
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
    next.turn.phase = phaseAfter;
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
    if (target && stealable(target.id)) {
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
  }
}
