// The tutorial world: a tiny hand-built archipelago and the ids of every spot the lesson uses.
//
//   my island   (centre 0,0)   a 7-hex flower, desert in the middle, robber starts there
//   rival island (centre 7,0)  the same flower for the scripted opponent "Bot"
//   neutral island (3 hexes)   south of mine; the opponent already holds a weak outpost on it
//
// Everything is built with the real shared helpers (coords, createInitialState), so the real rules
// engine runs on this state unchanged. Ids are computed, never typed by hand.
import {
  DIRECTIONS,
  balance,
  createInitialState,
  edgeId,
  hexId,
  hexesWithin,
  vertexId,
  type EdgeId,
  type GameState,
  type Hex,
  type HexCoord,
  type HexId,
  type MapResult,
  type Terrain,
  type VertexId,
} from '@catan/shared';

export const ME = 'p1';
export const BOT = 'p2';

const RING_TERRAIN: readonly Terrain[] = ['wood', 'brick', 'wool', 'grain', 'ore', 'wood'];
const RING_NUMBERS: readonly number[] = [6, 8, 5, 9, 4, 10];

const hex = (q: number, r: number): HexCoord => ({ q, r });
const add = (a: HexCoord, b: HexCoord): HexCoord => ({ q: a.q + b.q, r: a.r + b.r });
const dir = (i: number): HexCoord => DIRECTIONS[i] as HexCoord;

const MY_CENTRE = hex(0, 0);
const BOT_CENTRE = hex(7, 0);

/** Neutral island: north coast has the colony spot, the east side holds the rival outpost. */
const NEUTRAL: ReadonlyArray<{ at: HexCoord; terrain: Terrain; number: number }> = [
  { at: hex(0, 3), terrain: 'ore', number: 11 },
  { at: hex(1, 3), terrain: 'grain', number: 10 },
  { at: hex(0, 4), terrain: 'wool', number: 3 },
];

/** The 6 ring hexes of an island flower. */
const ring = (centre: HexCoord): HexCoord[] => DIRECTIONS.map((d) => add(centre, d));

export function makeTutorialMap(): MapResult {
  const hexes: Record<HexId, Hex> = {};
  for (const c of [MY_CENTRE, hex(4, 1), BOT_CENTRE, hex(0, 5), hex(4, 5)]) {
    for (const h of hexesWithin(c, 5)) hexes[hexId(h)] = { ...h, terrain: 'sea', island: -1 };
  }
  const land = (h: HexCoord, island: number, terrain: Terrain, number?: number) => {
    hexes[hexId(h)] = { ...h, terrain, island, ...(number === undefined ? {} : { number }) };
  };
  [MY_CENTRE, BOT_CENTRE].forEach((centre, island) => {
    if (island === 0) land(centre, island, 'desert');
    else land(centre, island, 'wool', 3);
    ring(centre).forEach((h, k) => land(h, island, RING_TERRAIN[k] as Terrain, RING_NUMBERS[k]));
  });
  for (const n of NEUTRAL) land(n.at, 2, n.terrain, n.number);
  return {
    hexes,
    homeIslands: [MY_CENTRE, BOT_CENTRE].map((centre, island) => ({
      island,
      hexes: [hexId(centre), ...ring(centre).map(hexId)],
    })),
  };
}

export interface TutorialLayout {
  centre: HexId;
  /** My first, coastal settlement (the public beacon) and its road. */
  beacon: VertexId;
  beaconRoad: EdgeId;
  /** My second settlement and its road (pays out resources). */
  second: VertexId;
  secondRoad: EdgeId;
  /** Road to build and the settlement it leads to. */
  newRoad: EdgeId;
  newSettlement: VertexId;
  /** Hex where the robber goes after the 7 (touches the bot's beacon). */
  robberHex: HexId;
  /** Where the scout ship explores to, next to the rival island. */
  exploreTo: VertexId;
  botBeacon: VertexId;
  botBeaconRoad: EdgeId;
  botSecond: VertexId;
  botSecondRoad: EdgeId;
  /** Colony spot on the neutral island and the landing spot next to the rival outpost. */
  colony: VertexId;
  landing: VertexId;
  outpost: VertexId;
  outpostRoad: EdgeId;
  /** Second rival road, starting at the outpost: the one to pillage. */
  outpostRoad2: EdgeId;
}

/** Flower-island spots: [settlement, road] pairs on the coast, same pattern for every island. */
function flowerSpots(centre: HexCoord) {
  const r = ring(centre);
  const at = (k: number) => r[k] as HexCoord;
  const outEast = add(at(0), dir(1)); // sea hex next to ring 0 and 1
  const outWest = add(at(3), dir(4)); // sea hex next to ring 3 and 4
  const outSouthWest = add(at(2), dir(3)); // sea hex next to ring 2 and 3
  return {
    southEast: { vertex: vertexId(at(0), at(1), outEast), road: edgeId(at(0), at(1)) },
    northWest: { vertex: vertexId(at(3), at(4), outWest), road: edgeId(at(3), at(4)) },
    west: { vertex: vertexId(at(2), at(3), outSouthWest), road: edgeId(at(2), at(3)) },
    inner: vertexId(centre, at(0), at(1)),
    newSettlement: vertexId(centre, at(1), at(2)),
    newRoad: edgeId(centre, at(1)),
    ring: r.map(hexId),
  };
}

export function tutorialLayout(): TutorialLayout {
  const mine = flowerSpots(MY_CENTRE);
  const bot = flowerSpots(BOT_CENTRE);
  const [n0, n1] = NEUTRAL.map((n) => n.at) as [HexCoord, HexCoord];
  const seaN = hex(0, 2); // sea hexes north of the neutral island
  const seaNE = hex(1, 2);
  const seaE = hex(2, 2);
  return {
    centre: hexId(MY_CENTRE),
    beacon: mine.southEast.vertex,
    beaconRoad: mine.southEast.road,
    second: mine.northWest.vertex,
    secondRoad: mine.northWest.road,
    newRoad: mine.newRoad,
    newSettlement: mine.newSettlement,
    robberHex: bot.ring[3] as HexId,
    exploreTo: '3,1|3,2|4,1',
    botBeacon: bot.northWest.vertex,
    botBeaconRoad: bot.northWest.road,
    botSecond: bot.west.vertex,
    botSecondRoad: bot.west.road,
    colony: vertexId(seaN, seaNE, n0),
    landing: vertexId(seaNE, n0, n1),
    outpost: vertexId(seaNE, n1, seaE),
    outpostRoad: edgeId(n1, seaNE),
    outpostRoad2: edgeId(n1, seaE),
  };
}

/** A fresh tutorial game in the setup phase: me (p1) and the Bot (p2), fog on. */
export function makeTutorialState(names: { me: string; bot: string }): GameState {
  return createInitialState({
    id: 'tutorial',
    seed: 1,
    rngSeed: 4242,
    settings: { maxPlayers: 2, vpTarget: balance.victoryPointsTarget, turnSeconds: 0, fog: true },
    players: [
      { id: ME, name: names.me },
      { id: BOT, name: names.bot },
    ],
    map: makeTutorialMap(),
  });
}

/**
 * The rival's weak outpost on the neutral island. It is added after setup: a player's FIRST
 * structure becomes their public beacon, so it must not exist while the Bot places its start.
 */
export function addOutpost(state: GameState): GameState {
  const layout = tutorialLayout();
  return {
    ...state,
    structures: {
      ...state.structures,
      [layout.outpost]: { owner: BOT, kind: 'settlement', port: false, castle: false },
    },
    roads: {
      ...state.roads,
      [layout.outpostRoad]: { owner: BOT },
      [layout.outpostRoad2]: { owner: BOT },
    },
  };
}
