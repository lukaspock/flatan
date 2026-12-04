// Rules module: development cards
// Buying a card from the secret deck and playing it. Owns commands: card:buy, card:play.
//
// SECRECY: the deck (GameState.devDeck) and every player's cards (PlayerState.devCards) never
// leave the server. Events that every player may read say only "bought a development card" and
// which card was PLAYED; what was drawn goes in a line only the buyer can read. Those private
// lines carry no `at`, so nobody who merely sees the place can read them (see fog.buildView).
//
// Cards (balance.json devCards):
//   classic  knight (move the robber, steal), victoryPoint (1 secret VP), roadBuilding (2 free
//            roads), yearOfPlenty (2 cards from the bank), monopoly (all of one resource)
//   seas     scoutParty (explore the hexes around an explored hex), levy (a free land unit at
//            one of your buildings), seaChart (extra movement points for all your ships)
// A card cannot be played in the turn it was bought, and only `maxPlayPerTurn` cards per turn.
import { devCardDraws } from '../structures';
import { bagAdd, bagGet, bagHas, bagSub } from '../bag';
import type { BalanceConfig } from '../config';
import { hexDistance, hexId, hexesWithin, parseHexId } from '../coords';
import { refreshKnowledge } from '../fog/knowledge';
import { computeVisible } from '../fog/vision';
import { nextInt } from '../rng';
import {
  DEV_CARD_KINDS,
  RESOURCES,
  type DevCard,
  type DevCardKind,
  type GameEvent,
  type GameState,
  type HexId,
  type PlayerId,
  type Res,
} from '../types';
import { edgeConnectsToNetwork, isLandEdge, isValidEdge, isValidVertex } from './boardQueries';
import { cloneState, getPlayer, missingText, playerName, requireActiveTurn } from './guards';
import { moveRobber } from './robber';
import { recruitLand } from './recruit';
import { hasShips, isShipType, movementPointsOf } from './units/stacks';
import { defineHandler, fail, ok, type HandlerMap, type Result, type RuleContext } from './types';
import type { Command } from '../protocol';

/** One message for every hex a Scout Party cannot target, so probing ids reveals nothing. */
export const SCOUT_REFUSED = 'You can only scout around a place you already know.';

export const DEV_CARD_NAMES: Record<DevCardKind, string> = {
  knight: 'Knight',
  victoryPoint: 'Victory Point',
  roadBuilding: 'Road Building',
  yearOfPlenty: 'Year of Plenty',
  monopoly: 'Monopoly',
  scoutParty: 'Scout Party',
  levy: 'Levy',
  seaChart: 'Sea Chart',
};

/** The deck as it stands: what is stored, or the full deck of a new game (and old saves). */
export function deckOf(
  state: GameState,
  config: BalanceConfig,
): Partial<Record<DevCardKind, number>> {
  if (state.devDeck) return state.devDeck;
  const deck: Partial<Record<DevCardKind, number>> = {};
  for (const kind of DEV_CARD_KINDS) {
    // A Scout Party only makes sense when there is fog to lift.
    if (kind === 'scoutParty' && !state.settings.fog) continue;
    const n = config.devCards.deck[kind] ?? 0;
    if (n > 0) deck[kind] = n;
  }
  return deck;
}

export function deckSize(state: GameState, config: BalanceConfig): number {
  return DEV_CARD_KINDS.reduce((sum, k) => sum + (deckOf(state, config)[k] ?? 0), 0);
}

/** Secret victory points from victoryPoint cards in hand (counted by victory.ts for the win). */
export function hiddenVictoryPoints(
  state: GameState,
  playerId: PlayerId,
  config: BalanceConfig,
): number {
  const me = state.players.find((p) => p.id === playerId);
  const n = (me?.devCards ?? []).filter((c) => c.kind === 'victoryPoint').length;
  return n * config.devCards.victoryPointValue;
}

/** Why this card cannot be played right now (undefined = it can). Shared with the client. */
export function cardPlayProblem(
  card: DevCard,
  turnN: number,
  playedThisTurn: number,
  maxPerTurn: number,
): string | undefined {
  if (card.kind === 'victoryPoint') return 'Victory Point cards count by themselves.';
  if (card.boughtTurn >= turnN) return 'You cannot play a card in the turn you bought it.';
  if (playedThisTurn >= maxPerTurn) return 'You already played a card this turn.';
  return undefined;
}

/** Cards a player already played in the current turn. */
export function playedThisTurn(state: GameState, playerId: PlayerId): number {
  const d = state.players.find((p) => p.id === playerId)?.devPlayed;
  return d && d.turn === state.turn.n ? d.count : 0;
}

/** True when a card may be played right now in terms of turn and phase (roll or main). */
export function myTurnForCards(state: GameState, playerId: PlayerId): boolean {
  const phase = state.turn.phase;
  return (
    (phase === 'roll' || phase === 'main') &&
    state.players[state.turn.index]?.id === playerId &&
    !state.winner
  );
}

type PlayCmd = Extract<Command, { type: 'card:play' }>;

export const handlers: HandlerMap = {
  'card:buy': defineHandler<'card:buy'>((state, playerId, _cmd, ctx) => {
    const err = requireActiveTurn(state, playerId, 'main');
    if (err) return fail(err);
    const me = getPlayer(state, playerId);
    const cost = ctx.config.devCards.cost;
    if (!bagHas(me.hand, cost)) return fail(missingText(me.hand, cost));
    const deck = { ...deckOf(state, ctx.config) };
    const total = DEV_CARD_KINDS.reduce((sum, k) => sum + (deck[k] ?? 0), 0);
    if (total <= 0) return fail('There are no development cards left.');

    // Weighted random draw from the remaining cards (seeded PRNG: replays stay identical).
    // A Trade structure draws several cards and keeps the best one (config devCards.quality);
    // the others go back into the deck.
    const draws = Math.min(
      devCardDraws(Object.values(state.structures), playerId, ctx.config),
      total,
    );
    const drawOne = (): DevCardKind => {
      const left = DEV_CARD_KINDS.reduce((sum, k) => sum + (deck[k] ?? 0), 0);
      let roll = nextInt(ctx.rng, left);
      let picked: DevCardKind = DEV_CARD_KINDS[0] as DevCardKind;
      for (const k of DEV_CARD_KINDS) {
        const n = deck[k] ?? 0;
        if (roll < n) {
          picked = k;
          break;
        }
        roll -= n;
      }
      deck[picked] = (deck[picked] ?? 0) - 1;
      return picked;
    };
    const drawn: DevCardKind[] = [];
    for (let i = 0; i < draws; i++) drawn.push(drawOne());
    const rank = (k: DevCardKind): number => ctx.config.devCards.quality.indexOf(k);
    const kind = [...drawn].sort((x, y) => rank(x) - rank(y))[0] as DevCardKind;
    for (const k of drawn.filter((_, i) => i !== drawn.indexOf(kind))) deck[k] = (deck[k] ?? 0) + 1;

    const next = cloneState(state);
    next.devDeck = deck;
    const mine = getPlayer(next, playerId);
    mine.hand = bagSub(mine.hand, cost);
    mine.devCards = [...(mine.devCards ?? []), { kind, boughtTurn: next.turn.n }];
    return ok(next, [
      {
        kind: 'card-buy',
        text: `${mine.name} bought a development card.`,
        actor: playerId,
        public: true,
      },
      // Only the buyer reads this one: no `at`, not public.
      {
        kind: 'card-drawn',
        text: `You drew a ${DEV_CARD_NAMES[kind]} card.`,
        actor: playerId,
      },
    ]);
  }),

  'card:play': defineHandler<'card:play'>((state, playerId, cmd, ctx) => {
    const phase = state.turn.phase;
    // Before the roll (the Knight is classically played then) or in the main phase.
    const err = requireActiveTurn(state, playerId, phase === 'roll' ? 'roll' : 'main');
    if (err) return fail(err);
    if (state.pendingDiscards && Object.keys(state.pendingDiscards).length > 0) {
      return fail('Wait until everybody has discarded.');
    }
    const me = getPlayer(state, playerId);
    const held = (me.devCards ?? []).filter((c) => c.kind === cmd.card);
    if (held.length === 0) return fail(`You do not have a ${DEV_CARD_NAMES[cmd.card]} card.`);
    const max = ctx.config.devCards.maxPlayPerTurn;
    const done = playedThisTurn(state, playerId);
    const playable = held.find((c) => !cardPlayProblem(c, state.turn.n, done, max));
    if (!playable) {
      return fail(
        cardPlayProblem(held[0] as DevCard, state.turn.n, done, max) ??
          'You cannot play that card now.',
      );
    }

    const played = PLAY[cmd.card](state, playerId, cmd, ctx);
    if (!played.ok) return played;

    // The card leaves the hand only when the effect worked.
    const next = played.state;
    const mine = getPlayer(next, playerId);
    const cards = [...(mine.devCards ?? [])];
    const at = cards.findIndex(
      (c) => c.kind === playable.kind && c.boughtTurn === playable.boughtTurn,
    );
    if (at >= 0) cards.splice(at, 1);
    mine.devCards = cards;
    mine.devPlayed = { turn: next.turn.n, count: done + 1 };
    return ok(next, [
      {
        kind: 'card-play',
        text: `${mine.name} played a ${DEV_CARD_NAMES[cmd.card]} card.`,
        actor: playerId,
        public: true,
      },
      ...played.events,
    ]);
  }),
};

type Player = (state: GameState, playerId: PlayerId, cmd: PlayCmd, ctx: RuleContext) => Result;

const PLAY: Record<DevCardKind, Player> = {
  victoryPoint: () => fail('Victory Point cards count by themselves.'),

  knight: (state, playerId, cmd, ctx) => {
    if (!cmd.hex) return fail('Pick a hex for the robber.');
    // The robber keeps the turn in its current phase (roll or main).
    return moveRobber(state, playerId, { hex: cmd.hex, victim: cmd.victim }, ctx, state.turn.phase);
  },

  roadBuilding: (state, playerId, cmd) => {
    const edges = cmd.edges ?? [];
    if (edges.length === 0) return fail('Pick where the free roads go.');
    if (new Set(edges).size !== edges.length) return fail('Pick two different spots.');
    const next = cloneState(state);
    for (const edge of edges) {
      if (!isValidEdge(edge) || !isLandEdge(next, edge)) {
        return fail('Roads can only be built on land.');
      }
      if (next.roads[edge]) return fail('There is already a road there.');
      // Checked one after the other: the second road may connect to the first.
      if (!edgeConnectsToNetwork(next, edge, playerId)) {
        return fail('A road must connect to your own roads or buildings.');
      }
      next.roads[edge] = { owner: playerId };
    }
    return ok(next, [
      {
        kind: 'build-road',
        text: `${playerName(next, playerId)} built ${edges.length === 1 ? 'a free road' : 'two free roads'}.`,
        actor: playerId,
        at: edges,
      },
    ]);
  },

  yearOfPlenty: (state, playerId, cmd, ctx) => {
    const want = ctx.config.devCards.plentyCount;
    const picks = cmd.resources ?? [];
    if (picks.length !== want) return fail(`Pick exactly ${want} resources.`);
    const next = cloneState(state);
    const mine = getPlayer(next, playerId);
    let gain = {};
    for (const r of picks) gain = bagAdd(gain, { [r]: 1 });
    mine.hand = bagAdd(mine.hand, gain);
    return ok(next, [
      {
        kind: 'plenty',
        text: `${mine.name} took ${picks.join(' and ')} from the bank.`,
        actor: playerId,
        public: true,
      },
    ]);
  },

  monopoly: (state, playerId, cmd) => {
    const res = cmd.resource as Res | undefined;
    if (!res || !RESOURCES.includes(res)) return fail('Pick a resource.');
    const next = cloneState(state);
    const mine = getPlayer(next, playerId);
    let taken = 0;
    const events: GameEvent[] = [];
    for (const other of next.players) {
      if (other.id === playerId) continue;
      const n = bagGet(other.hand, res);
      if (n <= 0) continue;
      other.hand = bagSub(other.hand, { [res]: n });
      taken += n;
      // Each victim learns how much they lost; the others do not.
      events.push({
        kind: 'monopoly-loss',
        text: `${mine.name} took your ${n} ${res}.`,
        actor: other.id,
      });
    }
    mine.hand = bagAdd(mine.hand, { [res]: taken });
    events.unshift({
      kind: 'monopoly',
      text: `${mine.name} called a monopoly on ${res} and took ${taken} cards.`,
      actor: playerId,
      public: true,
    });
    return ok(next, events);
  },

  scoutParty: (state, playerId, cmd, ctx) => {
    const centre = cmd.hex;
    // Unknown, unexplored and missing hexes all get the same answer (Plan 7.4).
    if (!centre || !state.hexes[centre]) return fail(SCOUT_REFUSED);
    const visible = computeVisible(state, playerId);
    const known = state.settings.fog
      ? refreshKnowledge(state, playerId, visible).explored
      : Object.keys(state.hexes);
    if (!known.includes(centre)) return fail(SCOUT_REFUSED);

    const radius = ctx.config.devCards.scoutRadius;
    const next = cloneState(state);
    const prev = next.knowledge[playerId] ?? { explored: [], ghosts: {} };
    const explored = new Set<HexId>(prev.explored);
    let fresh = 0;
    for (const h of hexesWithin(parseHexId(centre), radius)) {
      const id = hexId(h);
      if (!next.hexes[id] || hexDistance(h, parseHexId(centre)) > radius) continue;
      if (!known.includes(id) && !explored.has(id)) fresh++;
      explored.add(id);
    }
    next.knowledge[playerId] = { ...prev, explored: [...explored].sort() };
    return ok(next, [
      // Private: how much was new would hint at the size and shape of the unknown map.
      {
        kind: 'scout-party',
        text: `Your scouts explored the area${fresh === 0 ? ' (nothing new)' : ''}.`,
        actor: playerId,
      },
    ]);
  },

  levy: (state, playerId, cmd, ctx) => {
    if (!cmd.vertex || !isValidVertex(cmd.vertex)) return fail('Pick one of your buildings.');
    const unit = cmd.unit;
    if (!unit || isShipType(unit)) return fail('Pick a land unit to recruit.');
    return recruitLand(
      state,
      playerId,
      { vertex: cmd.vertex, unit, count: 1 },
      ctx,
      true,
      'called up',
    );
  },

  seaChart: (state, playerId, _cmd, ctx) => {
    const next = cloneState(state);
    let ships = 0;
    for (const stack of Object.values(next.stacks)) {
      if (stack.owner !== playerId) continue;
      if (!hasShips(stack.units)) continue;
      // Never above what the stack could ever have in one turn plus the bonus.
      const cap = movementPointsOf(stack.units, ctx.config) + ctx.config.devCards.seaChartMp;
      stack.mpLeft = Math.min(cap, stack.mpLeft + ctx.config.devCards.seaChartMp);
      ships++;
    }
    if (ships === 0) return fail('You have no ships to speed up.');
    return ok(next, [
      {
        kind: 'sea-chart',
        text: `${playerName(next, playerId)}'s fleet sails faster this turn.`,
        actor: playerId,
        public: true,
      },
    ]);
  },
};
