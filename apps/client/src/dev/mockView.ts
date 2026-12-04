// Deterministic mock PlayerView generator for the board dev harness (no server needed).
// An archipelago of islands, three players, structures, roads, stacks, ghosts and fog.
import {
  PLAYER_COLOURS,
  newStructure,
  edgeBetween,
  hexCorners,
  hexDistance,
  hexId,
  hexesOfVertex,
  hexesWithin,
  edgesOfVertex,
  neighbourVertices,
  parseHexId,
} from '@catan/shared';
import type {
  Archetype,
  EdgeId,
  StructureKind,
  Ghost,
  HexCoord,
  HexId,
  PlayerView,
  Res,
  Terrain,
  VertexId,
  ViewHex,
  ViewRoad,
  ViewStack,
  ViewStructure,
} from '@catan/shared';
import { seededRandom } from '../board/palette';

export interface MockOptions {
  /** Map radius in hexes (default 8; 15 is the maximum map size). */
  radius?: number;
  seed?: number;
  /** Mark the whole map as explored (stress test: every hex is drawn). */
  exploreAll?: boolean;
  /** Put an enemy raiding party, an enemy road and a hostile castle next to my units (combat demo). */
  war?: boolean;
}

const NUMBERS = [5, 2, 6, 3, 8, 10, 9, 12, 11, 4, 8, 10, 9, 4, 5, 6, 3, 11];
const LAND: Res[] = ['wood', 'brick', 'wool', 'grain', 'ore'];

function shuffle<T>(list: T[], rnd: () => number): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [list[i], list[j]] = [list[j] as T, list[i] as T];
  }
  return list;
}

export function makeMockView(opts: MockOptions = {}): PlayerView {
  const radius = opts.radius ?? 8;
  const rnd = seededRandom(opts.seed ?? 42);
  const origin: HexCoord = { q: 0, r: 0 };
  const all = hexesWithin(origin, radius);
  const inMap = new Set(all.map(hexId));

  // ---- islands: centres spaced out, ragged blobs around them
  const centres: HexCoord[] = [];
  const wanted = Math.max(7, Math.round(radius * 0.9));
  for (let tries = 0; tries < 400 && centres.length < wanted; tries++) {
    const c = shuffle(all.slice(), rnd)[0] as HexCoord;
    if (hexDistance(c, origin) > radius - 2) continue;
    if (centres.every((o) => hexDistance(o, c) >= 5)) centres.push(c);
  }
  const terrain = new Map<HexId, Terrain>();
  const numbers = new Map<HexId, number>();
  const islandOf = new Map<HexId, number>();
  let n = 0;
  centres.forEach((c, i) => {
    const size = i < 3 ? 2 : 1 + Math.floor(rnd() * 2);
    for (const h of hexesWithin(c, size)) {
      const id = hexId(h);
      if (!inMap.has(id) || islandOf.has(id)) continue;
      if (hexDistance(h, c) === size && rnd() < 0.35) continue;
      islandOf.set(id, i);
    }
  });
  for (const [id, island] of islandOf) {
    const isDesert = island % 4 === 3 && id === hexId(centres[island] as HexCoord);
    terrain.set(id, isDesert ? 'desert' : (LAND[Math.floor(rnd() * LAND.length)] as Res));
    if (!isDesert) numbers.set(id, NUMBERS[n++ % NUMBERS.length] as number);
  }
  for (const h of all) if (!terrain.has(hexId(h))) terrain.set(hexId(h), 'sea');
  const isLand = (id: HexId) => terrain.get(id) !== undefined && terrain.get(id) !== 'sea';

  // ---- helpers over vertices
  const landCount = (v: VertexId) => hexesOfVertex(v).filter(isLand).length;
  const islandVertices = (island: number): VertexId[] => {
    const out = new Set<VertexId>();
    for (const [id, i] of islandOf)
      if (i === island) for (const v of hexCorners(parseHexId(id))) out.add(v);
    return [...out].sort();
  };
  const coastal = (v: VertexId) => landCount(v) > 0 && landCount(v) < 3;
  const seaOnly = (v: VertexId) =>
    landCount(v) === 0 && hexesOfVertex(v).every((h) => inMap.has(h));
  const pathBetween = (from: VertexId, to: VertexId): VertexId[] => {
    const prev = new Map<VertexId, VertexId | null>([[from, null]]);
    const queue = [from];
    while (queue.length) {
      const v = queue.shift() as VertexId;
      if (v === to) break;
      for (const nb of neighbourVertices(v)) {
        if (prev.has(nb) || landCount(nb) === 0) continue;
        prev.set(nb, v);
        queue.push(nb);
      }
    }
    const path: VertexId[] = [];
    for (let v: VertexId | null | undefined = to; v; v = prev.get(v)) path.unshift(v);
    return path[0] === from ? path : [from];
  };

  // ---- players
  const players = ['Ada', 'Bo', 'Cy'].map((name, i) => ({
    id: `p${i + 1}`,
    name,
    colour: PLAYER_COLOURS[i] as string,
    connected: true,
    idle: false,
    vp: 3 + i,
    cardCount: 4 + i * 2,
    devCardCount: 0,
  }));
  const me = 'p1';

  const structures: Record<VertexId, ViewStructure> = {};
  const roads: Record<EdgeId, ViewRoad> = {};
  const beacons: Record<string, VertexId> = {};
  const homeVertices: Record<string, VertexId[]> = {};

  players.forEach((p, i) => {
    const verts = islandVertices(i);
    const coast = verts.filter(coastal);
    const inland = verts.filter((v) => landCount(v) === 3);
    const first = coast[Math.floor(rnd() * coast.length)] as VertexId;
    const second = (inland[Math.floor(rnd() * inland.length)] ??
      coast[coast.length - 1]) as VertexId;
    const third = coast[(coast.indexOf(first) + 6) % coast.length] as VertexId;
    beacons[p.id] = first;
    // one of every level and archetype across the three players (a gallery for the board art)
    const sets: Array<Array<[StructureKind, Archetype | undefined]>> = [
      [
        ['capital', 'port'],
        ['city', 'fortress'],
        ['village', 'trade'],
      ],
      [
        ['city', 'port'],
        ['village', 'gathering'],
        ['settlement', undefined],
      ],
      [
        ['village', 'fortress'],
        ['city', 'gathering'],
        ['village', 'port'],
      ],
    ];
    const [k1, k2, k3] = sets[i % 3] as Array<[StructureKind, Archetype | undefined]>;
    structures[first] = newStructure(p.id, (k1 as [StructureKind, Archetype?])[0], k1?.[1]);
    structures[second] = newStructure(p.id, (k2 as [StructureKind, Archetype?])[0], k2?.[1]);
    structures[third] = newStructure(p.id, (k3 as [StructureKind, Archetype?])[0], k3?.[1]);
    homeVertices[p.id] = [first, second, third];
    for (const [a, b] of [
      [first, second],
      [second, third],
    ] as Array<[VertexId, VertexId]>) {
      const path = pathBetween(a, b);
      for (let k = 0; k + 1 < path.length; k++) {
        const e = edgeBetween(path[k] as VertexId, path[k + 1] as VertexId);
        if (e) roads[e] = { owner: p.id };
      }
    }
  });

  // ---- stacks
  const stacks: Record<string, ViewStack> = {};
  const addStack = (
    id: string,
    owner: string,
    vertex: VertexId,
    units: ViewStack['units'],
    cargo?: ViewStack['cargo'],
  ) => {
    stacks[id] = {
      id,
      owner,
      vertex,
      units,
      ...(cargo ? { cargo } : {}),
      ...(owner === me ? { mpLeft: 3, lastActedTurn: 0 } : {}),
    };
  };
  const [myPort, myCity, myThird] = homeVertices[me] as VertexId[];
  addStack('s-army', me, myCity as VertexId, { infantry: 3, archer: 2, siege: 1 });
  addStack('s-cav', me, myThird as VertexId, { cavalry: 2, scout: 1 });
  const harbour =
    neighbourVertices(myPort as VertexId).find(seaOnly) ?? neighbourVertices(myPort as VertexId)[0];
  /** Walk `steps` sea vertices away from `v`, never stepping back. */
  const farSea = (v: VertexId, steps: number): VertexId => {
    const seen = new Set<VertexId>([v]);
    let cur = v;
    for (let i = 0; i < steps; i++) {
      const next = neighbourVertices(cur).find((x) => seaOnly(x) && !seen.has(x));
      if (!next) break;
      seen.add(next);
      cur = next;
    }
    return cur;
  };
  if (harbour) {
    addStack(
      's-fleet',
      me,
      harbour,
      { transport: 1, frigate: 2, tradeShip: 1 },
      { infantry: 2, archer: 1 },
    );
    addStack('s-galleon', me, farSea(harbour, 5), { galleon: 1 });
    addStack('s-scout', me, farSea(harbour, 9), { scoutShip: 1 });
  }
  if (opts.war) {
    // raiders camp next to my cavalry; one of their roads and a castle city lie within reach
    const free = (v: VertexId) =>
      landCount(v) > 0 && !structures[v] && !Object.values(stacks).some((s) => s.vertex === v);
    const camp = neighbourVertices(myThird as VertexId).find(free);
    if (camp) addStack('e-raiders', 'p2', camp, { infantry: 2, archer: 1 });
    const spare = edgesOfVertex(myThird as VertexId).find(
      (e) => !roads[e] && e.split('|').some((h) => isLand(h)),
    );
    if (spare) roads[spare] = { owner: 'p2' };
    const ring = new Set([myCity as VertexId, ...neighbourVertices(myCity as VertexId)]);
    const hill = neighbourVertices(myCity as VertexId)
      .flatMap((n) => neighbourVertices(n))
      .find((v) => !ring.has(v) && free(v) && landCount(v) === 3);
    if (hill) {
      structures[hill] = newStructure('p2', 'city', 'fortress');
      addStack('e-garrison', 'p2', hill, { infantry: 3 });
    }
  }
  const enemyCity = homeVertices.p2?.[1] as VertexId;
  addStack('e-army', 'p2', neighbourVertices(enemyCity)[0] as VertexId, {
    infantry: 4,
    cavalry: 1,
  });
  const enemyPort = homeVertices.p3?.[0] as VertexId;
  const enemyShip = neighbourVertices(enemyPort).find(seaOnly);
  if (enemyShip) addStack('e-ship', 'p3', enemyShip, { frigate: 1, transport: 1 });

  // ---- fog: vision from my structures and stacks
  const visible = new Set<HexId>();
  const reveal = (v: VertexId, r: number) => {
    for (const h of hexesOfVertex(v))
      for (const x of hexesWithin(parseHexId(h), r - 1)) visible.add(hexId(x));
  };
  for (const [v, s] of Object.entries(structures))
    if (s.owner === me) reveal(v, s.kind === 'city' ? 3 : 2);
  for (const s of Object.values(stacks))
    if (s.owner === me) reveal(s.vertex, s.units.scoutShip ? 4 : 2);
  const exploredIds = new Set<HexId>();
  for (const id of visible) if (inMap.has(id)) exploredIds.add(id);
  // remembered areas: the other home islands (as seen from the beacons) and a trail of sea
  for (const [i, p] of players.entries()) {
    if (p.id === me) continue;
    for (const [id, isl] of islandOf) if (isl === i) exploredIds.add(id);
    for (const h of hexesOfVertex(beacons[p.id] as VertexId)) {
      for (const x of hexesWithin(parseHexId(h), 2))
        if (inMap.has(hexId(x))) exploredIds.add(hexId(x));
    }
  }
  for (const h of hexesWithin(origin, Math.min(radius, 6))) {
    if (
      rnd() < 0.5 &&
      inMap.has(hexId(h)) &&
      hexDistance(h, parseHexId(hexesOfVertex(myPort as VertexId)[0] as HexId)) < 9
    ) {
      exploredIds.add(hexId(h));
    }
  }
  if (opts.exploreAll) for (const h of all) exploredIds.add(hexId(h));
  const explored: Record<HexId, ViewHex> = {};
  for (const id of exploredIds) {
    const t = terrain.get(id) as Terrain;
    const num = numbers.get(id);
    explored[id] = {
      ...parseHexId(id),
      terrain: t,
      ...(num ? { number: num } : {}),
      visible: visible.has(id),
    };
  }

  // ---- strip what I cannot see; remember it as ghosts
  const ghosts: Record<string, Ghost> = {};
  const touchesVisible = (id: string) => id.split('|').some((h) => visible.has(h));
  const touchesExplored = (id: string) => id.split('|').some((h) => exploredIds.has(h));
  for (const [v, s] of Object.entries(structures)) {
    if (s.owner === me || touchesVisible(v)) continue;
    delete structures[v];
    if (touchesExplored(v))
      ghosts[v] = { owner: s.owner, kind: s.kind, level: s.castle ? 2 : 1, seenAtRev: 3 };
  }
  for (const [e, r] of Object.entries(roads)) {
    if (r.owner === me || touchesVisible(e)) continue;
    delete roads[e];
    if (touchesExplored(e)) ghosts[e] = { owner: r.owner, kind: 'road', level: 1, seenAtRev: 3 };
  }
  for (const [id, s] of Object.entries(stacks)) {
    if (s.owner === me || touchesVisible(s.vertex)) continue;
    delete stacks[id];
  }
  const staleStack = neighbourVertices(homeVertices.p3?.[1] as VertexId).find(
    (v) => touchesExplored(v) && !touchesVisible(v),
  );
  if (staleStack && !structures[staleStack])
    ghosts[staleStack] = { owner: 'p3', kind: 'stack', level: 3, seenAtRev: 2 };

  const robberHex =
    [...visible].find((id) => isLand(id) && numbers.get(id) === 8) ?? [...visible].find(isLand);
  const settings = {
    maxPlayers: radius >= 15 ? 8 : radius >= 12 ? 6 : radius >= 10 ? 4 : 3,
    vpTarget: 12,
    turnSeconds: 90,
    fog: true,
  };
  return {
    rev: 7,
    gameId: 'mock',
    me,
    settings,
    players,
    turn: { activePlayer: me, phase: 'main', n: 4 },
    hand: { wood: 2, brick: 1, wool: 3, grain: 1, ore: 0 },
    devCards: [],
    hiddenVp: 0,
    devDeckCount: 29,
    explored,
    ...(robberHex ? { robber: robberHex } : {}),
    structures,
    roads,
    stacks,
    ghosts,
    beacons,
    log: [],
  };
}
