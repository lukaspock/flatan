// Creating a fresh GameState. The server calls this after mapgen has produced a MapResult.
import { PLAYER_COLOURS } from './constants';
import type { GameState, HexId, MapResult, PlayerId, PlayerState, Settings } from './types';

export interface NewPlayer {
  id: PlayerId;
  name: string;
  /** Optional: defaults to the palette colour for the player's seat. */
  colour?: string;
}

export interface CreateGameInput {
  id: string;
  /** Map seed (mapgen already used it). Stored in the state but never sent to clients. */
  seed: number;
  /**
   * Seed of the dice/shuffle PRNG (becomes `rngState`). REQUIRED and independent of `seed`:
   * the server passes a crypto-random value, because `seed` may be chosen by the host and is
   * guessable. Tests pass a fixed number to stay deterministic.
   */
  rngSeed: number;
  settings: Settings;
  /** In seat order. Player i gets map.homeIslands[i]. */
  players: NewPlayer[];
  map: MapResult;
}

/** Snake order for setup: 0..n-1 then n-1..0 (Plan 2.2). */
export function snakeOrder(ids: PlayerId[]): PlayerId[] {
  return [...ids, ...[...ids].reverse()];
}

/** The robber starts on a desert if there is one, otherwise on the first land hex. */
export function initialRobberHex(hexes: MapResult['hexes']): HexId {
  const all = Object.entries(hexes);
  const desert = all.find(([, h]) => h.terrain === 'desert');
  const land = all.find(([, h]) => h.terrain !== 'sea');
  const found = desert ?? land;
  if (!found) throw new Error('The map has no land hexes');
  return found[0];
}

export function createInitialState(input: CreateGameInput): GameState {
  const { map, players } = input;
  if (map.homeIslands.length < players.length) {
    throw new Error('The map has fewer home islands than players');
  }
  const playerStates: PlayerState[] = players.map((p, i) => ({
    id: p.id,
    name: p.name,
    colour: p.colour ?? PLAYER_COLOURS[i % PLAYER_COLOURS.length] ?? '#888888',
    hand: {},
    connected: true,
    idle: false,
    homeIsland: (map.homeIslands[i] as MapResult['homeIslands'][number]).island,
  }));
  const ids = playerStates.map((p) => p.id);
  return {
    id: input.id,
    seed: input.seed,
    rngState: input.rngSeed >>> 0,
    rev: 0,
    settings: input.settings,
    players: playerStates,
    turn: { index: 0, phase: 'setup', n: 0 },
    setup: { order: snakeOrder(ids), step: 0, sub: 'settlement' },
    hexes: map.hexes,
    robber: initialRobberHex(map.hexes),
    structures: {},
    roads: {},
    stacks: {},
    beacons: {},
    tradeRoutes: [],
    knowledge: Object.fromEntries(ids.map((id) => [id, { explored: [], ghosts: {} }])),
    log: [],
  };
}
