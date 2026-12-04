// Test helper: builds GameState values for fog tests (plain hand-made states and random ones).
// Not used by production code.
import { newStructure } from '../structures';
import { PLAYER_COLOURS } from '../constants';
import { edgeBetween, hexCorners, hexesWithin, neighbourVertices, hexId } from '../coords';
import { nextInt, makeRng, pick, type Rng } from '../rng';
import { DEFAULT_SETTINGS } from '../protocol';
import {
  DEV_CARD_KINDS,
  type GameState,
  type Hex,
  type HexId,
  type Terrain,
  type VertexId,
} from '../types';

export const TERRAINS: Terrain[] = ['wood', 'brick', 'wool', 'grain', 'ore', 'desert', 'sea'];

/** A disc of `radius` rings; every hex is `terrain` (default grain land on island 0). */
export function discHexes(radius: number, terrain: Terrain = 'grain'): Record<HexId, Hex> {
  const hexes: Record<HexId, Hex> = {};
  for (const h of hexesWithin({ q: 0, r: 0 }, radius)) {
    hexes[hexId(h)] = {
      q: h.q,
      r: h.r,
      terrain,
      ...(terrain !== 'sea' && terrain !== 'desert' ? { number: 8 } : {}),
      island: terrain === 'sea' ? -1 : 0,
    };
  }
  return hexes;
}

export function emptyState(playerIds: string[], hexes: Record<HexId, Hex>, fog = true): GameState {
  return {
    id: 'test',
    seed: 987654321,
    rngState: 424242424,
    rev: 1,
    settings: { ...DEFAULT_SETTINGS, fog, seed: 987654321 },
    players: playerIds.map((id, i) => ({
      id,
      name: id.toUpperCase(),
      colour: PLAYER_COLOURS[i] ?? '#000',
      hand: {},
      connected: true,
      idle: false,
      homeIsland: 99, // no hex belongs to island 99 unless a test says so
    })),
    turn: { index: 0, phase: 'main', n: 3 },
    hexes,
    robber: Object.keys(hexes)[0] as HexId,
    structures: {},
    roads: {},
    stacks: {},
    beacons: {},
    tradeRoutes: [],
    knowledge: Object.fromEntries(playerIds.map((id) => [id, { explored: [], ghosts: {} }])),
    log: [],
  };
}

/** The vertex where hexes (q,r), (q+1,r) and (q,r+1) meet. */
export function vertexAt(q: number, r: number): VertexId {
  const corners = hexCorners({ q, r });
  // corner 1 (lower right) touches (q,r), (q+1,r) and (q,r+1)
  return corners[1] as VertexId;
}

/** A random, internally consistent state with several players, pieces, hands and log lines. */
export function randomState(seed: number, fog = true): GameState {
  const rng: Rng = makeRng(seed);
  const hexes = discHexes(7, 'sea');
  for (const h of Object.values(hexes)) {
    if (nextInt(rng, 100) < 65) {
      h.terrain = pick(
        rng,
        TERRAINS.filter((t) => t !== 'sea'),
      );
      h.island = nextInt(rng, 3);
      if (h.terrain !== 'desert') h.number = 2 + nextInt(rng, 11);
    }
  }
  const ids = ['p1', 'p2', 'p3', 'p4'].slice(0, 2 + nextInt(rng, 3));
  const state = emptyState(ids, hexes, fog);
  state.rngState = 1_234_567_000 + nextInt(rng, 999);
  state.seed = 7_654_321_000 + nextInt(rng, 999);
  state.settings.seed = state.seed;
  state.players.forEach((p, i) => {
    p.homeIsland = i % 3;
    p.hand = { wood: nextInt(rng, 4), ore: nextInt(rng, 4), grain: 1 + nextInt(rng, 3) };
    p.devCards = Array.from({ length: nextInt(rng, 3) }, () => ({
      kind: pick(rng, DEV_CARD_KINDS),
      boughtTurn: nextInt(rng, 4),
    }));
  });
  const vertices = [
    ...new Set(
      Object.keys(hexes).flatMap((id) => {
        const [q, r] = id.split(',').map(Number) as [number, number];
        return hexCorners({ q, r });
      }),
    ),
  ].sort();
  const taken = new Set<VertexId>();
  const free = (): VertexId => {
    for (;;) {
      const v = pick(rng, vertices);
      if (!taken.has(v)) {
        taken.add(v);
        return v;
      }
    }
  };
  let stackCounter = 0;
  for (const id of ids) {
    const settlements = 1 + nextInt(rng, 3);
    for (let i = 0; i < settlements; i++) {
      const v = free();
      const level = nextInt(rng, 4);
      const kind = (['settlement', 'village', 'city', 'capital'] as const)[level] ?? 'settlement';
      const archetype =
        kind === 'settlement'
          ? undefined
          : (['port', 'fortress', 'trade', 'gathering'] as const)[nextInt(rng, 4)];
      state.structures[v] = newStructure(id, kind, archetype);
      if (i === 0) state.beacons[id] = v;
      const next = pick(rng, neighbourVertices(v));
      const edge = edgeBetween(v, next);
      if (edge && nextInt(rng, 2) === 0) state.roads[edge] = { owner: id };
    }
    const stacks = nextInt(rng, 3);
    for (let i = 0; i < stacks; i++) {
      stackCounter++;
      const sid = `STK#${String(stackCounter).padStart(4, '0')}#`;
      state.stacks[sid] = {
        id: sid,
        owner: id,
        vertex: free(),
        units: nextInt(rng, 2) === 0 ? { scout: 1 } : { scoutShip: 1, infantry: nextInt(rng, 2) },
        mpLeft: 3,
        lastActedTurn: 2,
      };
    }
  }
  for (let i = 1; i <= 12; i++) {
    const actor = pick(rng, ids);
    state.log.push({
      id: i,
      rev: i,
      kind: 'event',
      text: `LOGTOKEN#${String(i).padStart(3, '0')}#`,
      actor,
      at: nextInt(rng, 3) === 0 ? undefined : [pick(rng, vertices)],
      public: nextInt(rng, 5) === 0,
    });
  }
  state.robber = pick(rng, Object.keys(hexes));
  return state;
}
