// Rules module: setup
// Setup phase: snake-order placement of the two starting settlements and roads (setup:place),
// beacon, second-settlement payout and the starting kit (Plan 8.2).
// Owns commands: setup:place
//
// Each setup step is two sub-steps, driven by state.setup.sub:
//   'settlement' -> command {vertex}, then 'road' -> command {edge} (touching that settlement).
// A player's FIRST settlement must be coastal and becomes their public beacon; the SECOND pays one
// resource per adjacent land hex. Fog during setup is handled by buildView, not here.
import { balance, type BalanceConfig } from '../config';
import { bagAdd } from '../bag';
import { edgesOfVertex, verticesOfEdge, verticesOfHex } from '../coords';
import type { Command } from '../protocol';
import { pick, type Rng } from '../rng';
import {
  RESOURCES,
  LAND_UNITS,
  type Bag,
  type GameEvent,
  type GameState,
  type PlayerId,
  type Res,
  type Stack,
  type UnitType,
  type VertexId,
} from '../types';
import {
  freeBerths,
  isCoastalVertex,
  isLandEdge,
  isLandVertex,
  isValidEdge,
  isValidVertex,
  landHexesOfVertex,
  seaHexCount,
  structuresOf,
  violatesDistanceRule,
} from './boardQueries';
import { getPlayer, playerName, cloneState } from './guards';
import { beginTurn } from './turn';
import { defineHandler, fail, ok, type HandlerMap } from './types';

/** The resources of the start kit (everything in config.startKit except the unit list). */
export function startKitResources(config: BalanceConfig = balance): Bag {
  const kit: Bag = {};
  for (const res of RESOURCES) {
    const n = config.startKit[res];
    if (n) kit[res] = n;
  }
  return kit;
}

/** The sea vertex where a player's starting ship goes: next to the vertex, preferring open sea. */
export function startShipBerth(
  state: GameState,
  playerId: PlayerId,
  beacon: VertexId,
): VertexId | undefined {
  const berths = freeBerths(state, beacon, playerId);
  return [...berths].sort(
    (a, b) => seaHexCount(state, b) - seaHexCount(state, a) || (a < b ? -1 : 1),
  )[0];
}

/**
 * Give one player the start kit: resources, land units on their beacon settlement, ships on a sea
 * vertex next to it (Plan 8.2). Pure: returns a new state. Needs state.beacons[playerId].
 */
export function grantStartKit(
  state: GameState,
  playerId: PlayerId,
  config: BalanceConfig = balance,
): GameState {
  const next = cloneState(state);
  const beacon = next.beacons[playerId];
  const player = getPlayer(next, playerId);
  player.hand = bagAdd(player.hand, startKitResources(config));
  if (!beacon) return next;
  for (const unit of config.startKit.units) {
    const isLand = (LAND_UNITS as readonly UnitType[]).includes(unit);
    const vertex = isLand ? beacon : startShipBerth(next, playerId, beacon);
    if (!vertex) continue;
    const id = `setup-${playerId}-${unit}`;
    const stack: Stack = {
      id,
      owner: playerId,
      vertex,
      units: { [unit]: 1 },
      mpLeft: config.units[unit].mp,
      lastActedTurn: -1,
    };
    next.stacks[id] = stack;
  }
  return next;
}

/** One resource per adjacent land hex that produces (the desert gives nothing). */
export function secondSettlementPayout(state: GameState, vertex: VertexId): Bag {
  const payout: Bag = {};
  for (const h of landHexesOfVertex(state, vertex)) {
    const terrain = state.hexes[h]?.terrain;
    if (terrain && (RESOURCES as readonly string[]).includes(terrain)) {
      const res = terrain as Res;
      payout[res] = (payout[res] ?? 0) + 1;
    }
  }
  return payout;
}

/**
 * A random LEGAL setup:place command for whoever must place next (settlement step or road step),
 * used by the server when the setup timer runs out. Mirrors the checks of the handler below, so
 * the command is accepted unless the board has no legal spot left (then undefined).
 */
export function randomSetupCommand(
  state: GameState,
  playerId: PlayerId,
  rng: Rng,
): Extract<Command, { type: 'setup:place' }> | undefined {
  const setup = state.setup;
  if (state.turn.phase !== 'setup' || !setup || setup.order[setup.step] !== playerId) {
    return undefined;
  }
  if (setup.sub === 'road') {
    const last = setup.lastVertex;
    if (!last) return undefined;
    const edges = edgesOfVertex(last)
      .filter((e) => isValidEdge(e) && isLandEdge(state, e) && !state.roads[e])
      .sort();
    return edges.length > 0 ? { type: 'setup:place', edge: pick(rng, edges) } : undefined;
  }
  const me = state.players.find((p) => p.id === playerId);
  if (!me) return undefined;
  const isFirst = structuresOf(state, playerId).length === 0;
  const candidates = new Set<VertexId>();
  for (const [hexId, hex] of Object.entries(state.hexes)) {
    if (hex.island !== me.homeIsland || hex.terrain === 'sea') continue;
    for (const v of verticesOfHex(hexId)) candidates.add(v);
  }
  const legal = [...candidates]
    .filter(
      (v) =>
        isValidVertex(v) &&
        isLandVertex(state, v) &&
        !state.structures[v] &&
        !violatesDistanceRule(state, v) &&
        (!isFirst || isCoastalVertex(state, v)),
    )
    .sort();
  return legal.length > 0 ? { type: 'setup:place', vertex: pick(rng, legal) } : undefined;
}

function bagText(bag: Bag): string {
  const parts = RESOURCES.filter((r) => (bag[r] ?? 0) > 0).map((r) => `${bag[r]} ${r}`);
  return parts.length > 0 ? parts.join(', ') : 'nothing';
}

export const handlers: HandlerMap = {
  'setup:place': defineHandler<'setup:place'>((state, playerId, cmd, ctx) => {
    if (state.turn.phase !== 'setup' || !state.setup)
      return fail('The game is not in the setup phase.');
    const expected = state.setup.order[state.setup.step];
    if (expected !== playerId) {
      return fail(`It is ${playerName(state, expected ?? '')}'s turn to place.`);
    }
    const next = cloneState(state);
    const setup = next.setup as NonNullable<GameState['setup']>;
    const me = getPlayer(next, playerId);
    const events: GameEvent[] = [];

    if (setup.sub === 'settlement') {
      const vertex = cmd.vertex;
      if (!vertex) return fail('Choose a spot for your settlement.');
      if (!isValidVertex(vertex) || !isLandVertex(next, vertex))
        return fail('That is not a valid spot on land.');
      const onHomeIsland = landHexesOfVertex(next, vertex).some(
        (h) => next.hexes[h]?.island === me.homeIsland,
      );
      if (!onHomeIsland) return fail('Your starting settlements must be on your home island.');
      if (violatesDistanceRule(next, vertex)) {
        return fail(
          'Too close to another settlement. Settlements need at least two edges between them.',
        );
      }
      const isFirst = structuresOf(next, playerId).length === 0;
      if (isFirst && !isCoastalVertex(next, vertex)) {
        return fail('Your first settlement must be on the coast, next to the sea.');
      }
      next.structures[vertex] = { owner: playerId, kind: 'settlement', port: false, castle: false };
      setup.sub = 'road';
      setup.lastVertex = vertex;
      if (isFirst) {
        next.beacons[playerId] = vertex;
        events.push({
          kind: 'beacon',
          text: `${me.name} lit a beacon on the coast.`,
          actor: playerId,
          at: [vertex],
          public: true,
        });
      } else {
        const payout = secondSettlementPayout(next, vertex);
        me.hand = bagAdd(me.hand, payout);
        events.push({
          kind: 'setup-payout',
          text: `You received ${bagText(payout)} for your second settlement.`,
          actor: playerId,
          at: [vertex],
        });
      }
      events.push({
        kind: 'setup-settlement',
        text: `${me.name} placed a settlement.`,
        actor: playerId,
        at: [vertex],
      });
      return ok(next, events);
    }

    // sub === 'road'
    const edge = cmd.edge;
    if (!edge) return fail('Choose a road next to the settlement you just placed.');
    if (!isValidEdge(edge) || !isLandEdge(next, edge))
      return fail('Roads can only be built on land.');
    if (next.roads[edge]) return fail('There is already a road there.');
    const last = setup.lastVertex;
    if (!last || !verticesOfEdge(edge).includes(last)) {
      return fail('Your road must touch the settlement you just placed.');
    }
    next.roads[edge] = { owner: playerId };
    events.push({
      kind: 'setup-road',
      text: `${me.name} placed a road.`,
      actor: playerId,
      at: [edge],
    });
    setup.sub = 'settlement';
    delete setup.lastVertex;
    setup.step += 1;

    if (setup.step < setup.order.length) return ok(next, events);

    // Last road placed: hand out the kit and start the first turn.
    let finished: GameState = next;
    for (const p of next.players) {
      finished = grantStartKit(finished, p.id, ctx.config);
      events.push({
        kind: 'setup-kit',
        text: 'You received your starting kit: resources, a scout and a scout ship.',
        actor: p.id,
      });
    }
    delete finished.setup;
    finished.turn = { index: 0, phase: 'roll', n: 0 };
    finished = beginTurn(finished, ctx);
    events.push({
      kind: 'setup-done',
      text: `Setup is complete. ${playerName(finished, finished.players[0]?.id ?? '')} rolls first.`,
      public: true,
    });
    return ok(finished, events);
  }),
};
