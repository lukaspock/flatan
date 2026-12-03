// Fog of war (Plan section 7). The server only ever serialises buildView(...) output.
//
// STUB: a minimal but safe version. Vision is "hexes touching your own structures and stacks";
// the fog agent replaces computeVisible with real radii, ghosts and beacons. Everything in
// buildView is built only from data the player is allowed to know.
import { hexesOfVertex, hexesOfEdge } from './coords';
import { victoryPoints } from './rules/victory';
import { bagTotal } from './bag';
import type { GameState, HexId, PlayerId } from './types';
import type { PlayerView, ViewHex, ViewStack } from './view';

/** Hexes this player can see right now. */
export function computeVisible(state: GameState, playerId: PlayerId): Set<HexId> {
  if (!state.settings.fog) return new Set(Object.keys(state.hexes));
  const visible = new Set<HexId>();
  for (const [vertex, s] of Object.entries(state.structures)) {
    if (s.owner === playerId) hexesOfVertex(vertex).forEach((h) => visible.add(h));
  }
  for (const stack of Object.values(state.stacks)) {
    if (stack.owner === playerId) hexesOfVertex(stack.vertex).forEach((h) => visible.add(h));
  }
  for (const [edge, road] of Object.entries(state.roads)) {
    if (road.owner === playerId) hexesOfEdge(edge).forEach((h) => visible.add(h));
  }
  for (const h of Array.from(visible)) if (!state.hexes[h]) visible.delete(h);
  return visible;
}

function vertexIsVisible(vertex: string, visible: Set<HexId>, fog: boolean): boolean {
  return !fog || hexesOfVertex(vertex).some((h) => visible.has(h));
}

export function buildView(state: GameState, playerId: PlayerId): PlayerView {
  const me = state.players.find((p) => p.id === playerId);
  if (!me) throw new Error(`Unknown player ${playerId}`);
  const fog = state.settings.fog;
  const visible = computeVisible(state, playerId);
  const known = new Set<HexId>([...(state.knowledge[playerId]?.explored ?? []), ...visible]);
  if (!fog) Object.keys(state.hexes).forEach((h) => known.add(h));

  const explored: Record<HexId, ViewHex> = {};
  for (const id of known) {
    const hex = state.hexes[id];
    if (!hex) continue;
    explored[id] = {
      q: hex.q,
      r: hex.r,
      terrain: hex.terrain,
      number: hex.number,
      visible: visible.has(id),
    };
  }

  const structures: PlayerView['structures'] = {};
  for (const [vertex, s] of Object.entries(state.structures)) {
    if (vertexIsVisible(vertex, visible, fog)) structures[vertex] = s;
  }
  const roads: PlayerView['roads'] = {};
  for (const [edge, road] of Object.entries(state.roads)) {
    if (!fog || hexesOfEdge(edge).some((h) => visible.has(h))) roads[edge] = road;
  }
  const stacks: Record<string, ViewStack> = {};
  for (const [id, stack] of Object.entries(state.stacks)) {
    if (!vertexIsVisible(stack.vertex, visible, fog)) continue;
    stacks[id] =
      stack.owner === playerId
        ? stack
        : { id: stack.id, owner: stack.owner, vertex: stack.vertex, units: stack.units };
  }

  const active = state.players[state.turn.index];
  const setupStep = state.setup ? state.setup.order[state.setup.step] : undefined;
  const activePlayer = state.turn.phase === 'setup' && setupStep ? setupStep : (active?.id ?? '');

  return {
    rev: state.rev,
    gameId: state.id,
    me: playerId,
    settings: state.settings,
    players: state.players.map((p) => ({
      id: p.id,
      name: p.name,
      colour: p.colour,
      connected: p.connected,
      idle: p.idle,
      vp: victoryPoints(state, p.id),
      cardCount: bagTotal(p.hand),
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
    hand: me.hand,
    explored,
    robber: visible.has(state.robber) || !fog ? state.robber : undefined,
    structures,
    roads,
    stacks,
    ghosts: state.knowledge[playerId]?.ghosts ?? {},
    beacons: state.beacons,
    tradeOffer: state.tradeOffer,
    log: state.log.filter((e) => e.public || e.actor === playerId),
  };
}
