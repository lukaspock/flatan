// Test fixtures: a tiny, hand-made, fully deterministic game for rules/fog/server/UI tests.
// Import with  `import { makeSmallGame } from '@catan/shared/testing'`  (package export) or by
// relative path. KEEP THIS API STABLE: other agents' tests depend on it. Only add things.
//
// THE MAP (makeSmallMap): one 7-hex "flower" island per player, 5 hexes apart on the q axis.
//   Island i (= player i, 0-based) has its centre at hex "5i,0" (q = 5i, r = 0) and 6 ring hexes
//   centre + DIRECTIONS[k] (k = 0..5, see coords.ts). Island 0: "0,0" and "1,0","0,1","-1,1",
//   "-1,0","0,-1","1,-1". Sea hexes (terrain 'sea', island -1) fill everything within 3 hexes of a
//   centre. A neutral 2-hex island (island index = playerCount, NOT a home island) sits at
//   "5n+5,0" and "5n+6,0", for colonisation tests.
//   All home islands are IDENTICAL (so a roll pays every player alike): ring hex k has terrain
//   wood, brick, wool, grain, ore, wood (k = 0..5) and number 6, 8, 5, 9, 4, 10; the centre is
//   wool with number 3, except island 0 whose centre is the desert (no number, robber start).
//   The neutral island is ore (11) and grain (12).
//
// THE GAME (makeSmallGame): players "p1".."p8" (names Ann, Ben, Cy, Dee, Eli, Fay, Gus, Hal),
//   settings {fog: false, vpTarget: balance, turnSeconds: 0}, setup already finished:
//   each player has 2 settlements + 2 roads on their island (see smallGameLayout), beacon on the
//   first, hand = exactly the start-kit resources (1 wood, brick, wool, grain), a scout stack on
//   the beacon and a scout ship on a berth next to it. Phase 'main' (override with options.phase),
//   active player p1, turn.n = 0, rev = 0, rngState = seed (default 1234).
//   makeSetupGame gives the same map but a fresh game still in the setup phase.
import { bagAdd } from '../bag';
import { newStructure } from '../structures';
import { balance } from '../config';
import { DIRECTIONS, edgeId, hexId, hexesWithin, vertexId, type HexCoord } from '../coords';
import { makeRng, rollDie } from '../rng';
import { createInitialState } from '../state';
import type { Command } from '../protocol';
import { applyCommand, type ApplyOptions } from '../rules';
import {
  type Archetype,
  type Bag,
  type EdgeId,
  type GameState,
  type Hex,
  type HexId,
  type MapResult,
  type PlayerId,
  type Settings,
  type StructureKind,
  type Terrain,
  type TurnPhase,
  type VertexId,
} from '../types';
import { grantStartKit } from '../rules/setup';

export const PLAYER_IDS: readonly PlayerId[] = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'];
export const PLAYER_NAMES: readonly string[] = [
  'Ann',
  'Ben',
  'Cy',
  'Dee',
  'Eli',
  'Fay',
  'Gus',
  'Hal',
];

/** Distance in hexes between island centres along the q axis. */
export const ISLAND_SPACING = 5;
const RING_TERRAIN: readonly Terrain[] = ['wood', 'brick', 'wool', 'grain', 'ore', 'wood'];
const RING_NUMBERS: readonly number[] = [6, 8, 5, 9, 4, 10];
const CENTRE_NUMBER = 3;

export interface PlayerLayout {
  player: PlayerId;
  island: number;
  centre: HexId;
  /** The 6 ring hexes, ring[k] = centre + DIRECTIONS[k]. */
  ring: HexId[];
  /** First (coastal, beacon) settlement and the road leading from it inland. */
  settlementA: VertexId;
  roadA: EdgeId;
  /** Second settlement (coastal, opposite side of the island) and its road. */
  settlementB: VertexId;
  roadB: EdgeId;
  /** Interior vertex at the end of roadA (free, next to settlementA: blocked by the distance rule). */
  innerA: VertexId;
  /** The sea berth where the start-kit scout ship stands. */
  shipVertex: VertexId;
}

function add(a: HexCoord, b: HexCoord): HexCoord {
  return { q: a.q + b.q, r: a.r + b.r };
}

function centreOf(island: number): HexCoord {
  return { q: ISLAND_SPACING * island, r: 0 };
}

/** Where everything stands for each player in makeSmallGame / makeSmallMap. */
export function smallGameLayout(playerCount: number): PlayerLayout[] {
  const map = makeSmallMap(playerCount);
  return Array.from({ length: playerCount }, (_, i) => {
    const c = centreOf(i);
    const ring = DIRECTIONS.map((d) => add(c, d));
    const r = (k: number): HexCoord => ring[k] as HexCoord;
    const outA = add(r(0), DIRECTIONS[1] as HexCoord); // sea hex next to ring 0 and ring 1
    const outB = add(r(3), DIRECTIONS[4] as HexCoord); // sea hex next to ring 3 and ring 4
    const settlementA = vertexId(r(0), r(1), outA);
    const settlementB = vertexId(r(3), r(4), outB);
    const state = { hexes: map.hexes } as GameState;
    return {
      player: PLAYER_IDS[i] as PlayerId,
      island: i,
      centre: hexId(c),
      ring: ring.map(hexId),
      settlementA,
      roadA: edgeId(r(0), r(1)),
      settlementB,
      roadB: edgeId(r(3), r(4)),
      innerA: vertexId(c, r(0), r(1)),
      shipVertex: shipBerth(state, settlementA, PLAYER_IDS[i] as PlayerId),
    };
  });
}

function shipBerth(state: GameState, vertex: VertexId, owner: PlayerId): VertexId {
  const start = grantStartKit(
    {
      ...state,
      beacons: { [owner]: vertex },
      players: [{ id: owner, hand: {} }],
      stacks: {},
      structures: {},
    } as unknown as GameState,
    owner,
  );
  const stack = Object.values(start.stacks).find((s) => s.units.scoutShip);
  if (!stack) throw new Error('fixture: no berth for the start ship');
  return stack.vertex;
}

/** The deterministic map described at the top of this file. */
export function makeSmallMap(playerCount: number): MapResult {
  const hexes: Record<HexId, Hex> = {};
  const centres = Array.from({ length: playerCount + 2 }, (_, i) => centreOf(i));
  for (const c of centres) {
    for (const h of hexesWithin(c, 3)) hexes[hexId(h)] = { ...h, terrain: 'sea', island: -1 };
  }
  const land = (h: HexCoord, island: number, terrain: Terrain, number?: number): void => {
    const hex: Hex = { ...h, terrain, island };
    if (number !== undefined) hex.number = number;
    hexes[hexId(h)] = hex;
  };
  for (let i = 0; i < playerCount; i++) {
    const c = centreOf(i);
    if (i === 0) land(c, i, 'desert');
    else land(c, i, 'wool', CENTRE_NUMBER);
    DIRECTIONS.forEach((d, k) => land(add(c, d), i, RING_TERRAIN[k] as Terrain, RING_NUMBERS[k]));
  }
  const neutral = playerCount;
  land(centreOf(neutral + 1), neutral, 'ore', 11);
  land(add(centreOf(neutral + 1), { q: 1, r: 0 }), neutral, 'grain', 12);
  const homeIslands = Array.from({ length: playerCount }, (_, i) => ({
    island: i,
    hexes: [hexId(centreOf(i)), ...DIRECTIONS.map((d) => hexId(add(centreOf(i), d)))],
  }));
  return { hexes, homeIslands };
}

export interface SmallGameOptions {
  seed?: number;
  settings?: Partial<Settings>;
  /** Phase of the returned game; default 'main'. 'roll' is handy for testing turn:roll. */
  phase?: Extract<TurnPhase, 'roll' | 'main'>;
  /** Override every player's starting hand (default: the start-kit resources). */
  hand?: Bag;
}

function baseSettings(playerCount: number, overrides: Partial<Settings> = {}): Settings {
  return {
    maxPlayers: Math.max(2, playerCount),
    vpTarget: balance.victoryPointsTarget,
    turnSeconds: 0,
    fog: false,
    ...overrides,
  };
}

/** A fresh game in the SETUP phase on the small map (nobody has placed anything). */
export function makeSetupGame(playerCount = 2, options: SmallGameOptions = {}): GameState {
  return createInitialState({
    id: 'test-game',
    seed: options.seed ?? 1234,
    rngSeed: options.seed ?? 1234,
    settings: baseSettings(playerCount, options.settings),
    players: Array.from({ length: playerCount }, (_, i) => ({
      id: PLAYER_IDS[i] as PlayerId,
      name: PLAYER_NAMES[i] as string,
    })),
    map: makeSmallMap(playerCount),
  });
}

/** A game after setup: 2 settlements + 2 roads each, start kit given, phase 'main' (see top). */
export function makeSmallGame(playerCount = 2, options: SmallGameOptions = {}): GameState {
  let state = makeSetupGame(playerCount, options);
  for (const l of smallGameLayout(playerCount)) {
    state.structures[l.settlementA] = {
      owner: l.player,
      kind: 'settlement',
      port: false,
      castle: false,
    };
    state.structures[l.settlementB] = {
      owner: l.player,
      kind: 'settlement',
      port: false,
      castle: false,
    };
    state.roads[l.roadA] = { owner: l.player };
    state.roads[l.roadB] = { owner: l.player };
    state.beacons[l.player] = l.settlementA;
  }
  for (const p of state.players) state = grantStartKit(state, p.id);
  delete state.setup;
  state.turn = { index: 0, phase: options.phase ?? 'main', n: 0 };
  if (options.hand) for (const p of state.players) p.hand = { ...options.hand };
  return state;
}

// ---------- small pure editors (return a NEW state, never mutate) ----------

function copy(state: GameState): GameState {
  return JSON.parse(JSON.stringify(state)) as GameState;
}

/** Replace a player's hand. */
export function withHand(state: GameState, player: PlayerId, hand: Bag): GameState {
  const next = copy(state);
  const p = next.players.find((x) => x.id === player);
  if (!p) throw new Error(`fixture: unknown player ${player}`);
  p.hand = { ...hand };
  return next;
}

/** Add cards to a player's hand. */
export function giveCards(state: GameState, player: PlayerId, bag: Bag): GameState {
  const p = state.players.find((x) => x.id === player);
  if (!p) throw new Error(`fixture: unknown player ${player}`);
  return withHand(state, player, bagAdd(p.hand, bag));
}

/** Put (or overwrite) a structure on a vertex. */
export function withStructure(
  state: GameState,
  vertex: VertexId,
  owner: PlayerId,
  kind: StructureKind = 'settlement',
  extra: { port?: boolean; castle?: boolean; archetype?: Archetype } = {},
): GameState {
  const next = copy(state);
  const archetype: Archetype | undefined =
    extra.archetype ?? (extra.castle ? 'fortress' : extra.port ? 'port' : undefined);
  next.structures[vertex] = newStructure(owner, kind, archetype);
  return next;
}

/** Put a road on an edge. */
export function withRoad(state: GameState, edge: EdgeId, owner: PlayerId): GameState {
  const next = copy(state);
  next.roads[edge] = { owner };
  return next;
}

/** Make `player` the active player in the given phase. */
export function withTurn(state: GameState, player: PlayerId, phase: TurnPhase = 'main'): GameState {
  const next = copy(state);
  const index = next.players.findIndex((p) => p.id === player);
  if (index < 0) throw new Error(`fixture: unknown player ${player}`);
  next.turn = { ...next.turn, index, phase };
  return next;
}

/** A PRNG seed (for state.rngState) whose next two dice add up to `total`. Deterministic. */
export function seedForRoll(total: number): number {
  for (let seed = 1; seed < 100000; seed++) {
    const rng = makeRng(seed);
    if (rollDie(rng) + rollDie(rng) === total) return seed;
  }
  throw new Error(`fixture: no seed rolls ${total}`);
}

// ---------- running commands in tests ----------

/** Freeze a state recursively, so any handler that mutates its input throws in a test. */
export function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/** Apply a command to a frozen copy of `state` and return the new state; throws if it fails. */
export function applyOk(
  state: GameState,
  player: PlayerId,
  command: Command,
  options: ApplyOptions = {},
): { state: GameState; events: import('../types').GameEvent[] } {
  const result = applyCommand(deepFreeze(copy(state)), player, command, { now: 0, ...options });
  if (!result.ok) throw new Error(`Expected ${command.type} to work but got: ${result.error}`);
  return { state: result.state, events: result.events };
}

/** Apply a command that should be refused; returns the error text (throws if it succeeded). */
export function applyErr(
  state: GameState,
  player: PlayerId,
  command: Command,
  options: ApplyOptions = {},
): string {
  const result = applyCommand(deepFreeze(copy(state)), player, command, { now: 0, ...options });
  if (result.ok) throw new Error(`Expected ${command.type} to fail but it worked`);
  return result.error;
}
