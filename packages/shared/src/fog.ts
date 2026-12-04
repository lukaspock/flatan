// Fog of war (Plan section 7). The server only ever serialises buildView(...) output, never
// GameState. Implementation is split: fog/vision.ts (radii, visible hexes) and fog/knowledge.ts
// (explored hexes, ghosts, log memory, updateKnowledge). This file builds the PlayerView.
import { bagTotal } from './bag';
import { hexesOfEdge } from './coords';
import { victoryPoints } from './rules/victory';
import { balance } from './config';
import { cardPlayProblem, deckSize, hiddenVictoryPoints, playedThisTurn } from './rules/devcards';
import { myTurnForCards } from './rules/devcards';
import type { GameState, HexId, Knowledge, PlayerId } from './types';
import type { PlayerView, ViewHex, ViewStack } from './view';
import { refreshKnowledge } from './fog/knowledge';
import { computeVisible, isLocationVisible, isVertexVisible } from './fog/vision';

/** How many log lines a player's view carries (keeps the view under the 50 KB budget). */
const VIEW_LOG_LIMIT = 80;

export {
  computeVisible,
  hexesSeenFrom,
  visionSources,
  structureRadius,
  stackRadius,
} from './fog/vision';
export type { VisionSource } from './fog/vision';
export {
  updateKnowledge,
  refreshKnowledge,
  revealFrom,
  homeHexes,
  beaconHexes,
} from './fog/knowledge';

function publicSettings(settings: GameState['settings']): PlayerView['settings'] {
  const { seed: _seed, ...rest } = settings;
  void _seed;
  return rest;
}

/** Ghosts are only for things outside current vision; live ones are sent as live pieces. */
function staleGhosts(
  ghosts: Knowledge['ghosts'],
  visible: ReadonlySet<HexId>,
): Knowledge['ghosts'] {
  const out: Knowledge['ghosts'] = {};
  for (const [key, ghost] of Object.entries(ghosts)) {
    if (!isLocationVisible(key, visible)) out[key] = { ...ghost };
  }
  return out;
}

export function buildView(state: GameState, playerId: PlayerId): PlayerView {
  const me = state.players.find((p) => p.id === playerId);
  if (!me) throw new Error(`Unknown player ${playerId}`);
  const fog = state.settings.fog;
  const visible = computeVisible(state, playerId);
  const knowledge = refreshKnowledge(state, playerId, visible);

  const explored: Record<HexId, ViewHex> = {};
  for (const id of knowledge.explored) {
    const hex = state.hexes[id];
    if (!hex) continue;
    explored[id] = {
      q: hex.q,
      r: hex.r,
      terrain: hex.terrain,
      island: hex.island,
      ...(hex.number !== undefined ? { number: hex.number } : {}),
      visible: visible.has(id),
    };
  }

  const structures: PlayerView['structures'] = {};
  for (const [vertex, s] of Object.entries(state.structures)) {
    if (isVertexVisible(vertex, visible)) structures[vertex] = { ...s };
  }
  const roads: PlayerView['roads'] = {};
  for (const [edge, road] of Object.entries(state.roads)) {
    if (hexesOfEdge(edge).some((h) => visible.has(h))) roads[edge] = { ...road };
  }
  const stacks: Record<string, ViewStack> = {};
  for (const [id, stack] of Object.entries(state.stacks)) {
    if (!isVertexVisible(stack.vertex, visible)) continue;
    stacks[id] =
      stack.owner === playerId
        ? { ...stack, units: { ...stack.units }, cargo: stack.cargo && { ...stack.cargo } }
        : { id: stack.id, owner: stack.owner, vertex: stack.vertex, units: { ...stack.units } };
  }

  const active = state.players[state.turn.index];
  const setupStep = state.setup ? state.setup.order[state.setup.step] : undefined;
  const activePlayer = state.turn.phase === 'setup' && setupStep ? setupStep : (active?.id ?? '');

  // A line is readable if it is public, our own, or happened where we could see (judged by
  // refreshKnowledge). Lines we may read only because they are public/own lose their location
  // when we could not see it: the location itself could reveal a hidden piece.
  const readable = new Set(knowledge.seenLog ?? []);
  const log = state.log
    .filter((e) => e.public || e.actor === playerId || readable.has(e.id))
    .map((e) => {
      const { at, ...rest } = e;
      return readable.has(e.id) && at ? { ...rest, at: [...at] } : rest;
    })
    // Only the newest lines travel to the client, so a view stays small in long games (Plan §14.9).
    .slice(-VIEW_LOG_LIMIT);

  return {
    rev: state.rev,
    gameId: state.id,
    me: playerId,
    settings: publicSettings(state.settings),
    players: state.players.map((p) => ({
      id: p.id,
      name: p.name,
      colour: p.colour,
      connected: p.connected,
      idle: p.idle,
      vp: victoryPoints(state, p.id),
      cardCount: bagTotal(p.hand),
      devCardCount: (p.devCards ?? []).length,
      homeIsland: p.homeIsland,
      ...(p.eliminated ? { eliminated: true } : {}),
    })),
    turn: {
      activePlayer,
      phase: state.turn.phase,
      n: state.turn.n,
      timerEndsAt: state.turn.timerEndsAt,
      lastRoll: state.lastRoll,
    },
    setup: state.setup
      ? {
          activePlayer: setupStep ?? '',
          sub: state.setup.sub,
          lastVertex: setupStep === playerId ? state.setup.lastVertex : undefined,
        }
      : undefined,
    winner: state.winner,
    ...(state.pendingDiscards ? { pendingDiscards: { ...state.pendingDiscards } } : {}),
    hand: { ...me.hand },
    devCards: (me.devCards ?? []).map((c) => {
      const reason = myTurnForCards(state, playerId)
        ? cardPlayProblem(
            c,
            state.turn.n,
            playedThisTurn(state, playerId),
            balance.devCards.maxPlayPerTurn,
          )
        : 'It is not your turn.';
      return { kind: c.kind, playable: !reason, ...(reason ? { reason } : {}) };
    }),
    hiddenVp: hiddenVictoryPoints(state, playerId, balance),
    devDeckCount: deckSize(state, balance),
    explored,
    robber: !fog || visible.has(state.robber) ? state.robber : undefined,
    structures,
    roads,
    stacks,
    ghosts: staleGhosts(knowledge.ghosts, visible),
    beacons: { ...state.beacons },
    tradeOffer: state.tradeOffer,
    log,
  };
}
