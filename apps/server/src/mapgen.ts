// Archipelago generator (Plan section 6). OWNED BY THE SERVER/MAPGEN AGENT.
//
//   generateMap(seed, playerCount, params?) -> { hexes, homeIslands }
//
// Pure and deterministic: the same (seed, playerCount, params) always gives the same map, all
// randomness comes from the shared seeded rng. Island index == player seat for home islands
// (island 0..playerCount-1); neutral islands follow. `hexes` holds EVERY hex of the board disc
// (sea hexes have terrain 'sea' and island -1).
//
// Sea gap: `params.minSeaGap` is measured as hexDistance between hexes of two different islands,
// so a gap of 3 leaves at least 2 sea hexes between coastlines.
//
// Map queries used by validation (coastalVertices, validStartVertices, islandProduction, ...)
// live in @catan/shared (mapquery.ts) so rules and UI code can use them as well.
import {
  RESOURCES,
  balance,
  coastalVertices,
  hasStartPair,
  hexDistance,
  hexId,
  hexNeighbours,
  hexesWithin,
  islandProduction,
  makeRng,
  nextFloat,
  nextInt,
  pixelToHex,
  portCityVertices,
  shuffle,
  type Hex,
  type HexCoord,
  type HexId,
  type MapResult,
  type Res,
  type Rng,
  type Terrain,
} from '@catan/shared';

export type MapParams = typeof balance.map;

// ---------- tunables that are algorithm details, not game balance ----------

const MAX_ATTEMPTS = 50;
const MIN_PORT_VERTICES = 3;
const FAIRNESS_LIMIT = 0.15; // home island production within +-15% of the mean
const FAIRNESS_TARGET = 0.08; // the token optimiser stops once it is this close
const TOKEN_ITERATIONS = 6000;
/**
 * Smallest radius at which the generator reliably fits the home islands (measured: with 3 players
 * on radius 8, 80% of seeds cannot fit three 10+ hex islands with 2 sea hexes between them).
 * Only raises radii that config sets too low; keep config/balance.json at or above these.
 */
const MIN_FEASIBLE_RADIUS: Readonly<Record<number, number>> = { 3: 9 };
/** Share of the usable disc (radius - 2) that islands may cover before neutrals are trimmed. */
const LAND_BUDGET = 0.55;
const HOME_DESERT_CHANCE = 0.3;
const NEUTRAL_DESERT_CHANCE = 0.35;
/** Standard Catan token pool (18 tokens, no 7). Scaled by repetition for bigger maps. */
const TOKEN_POOL = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];

// ---------- public ----------

/** Board disc radius for a player count (first `bySize` row that fits; the last row for more). */
export function boardRadius(playerCount: number, params: MapParams = balance.map): number {
  const rows = [...params.bySize].sort((a, b) => a.maxPlayers - b.maxPlayers);
  const row = rows.find((r) => playerCount <= r.maxPlayers) ?? rows[rows.length - 1];
  if (!row) throw new Error('balance.map.bySize is empty');
  return Math.max(row.radius, MIN_FEASIBLE_RADIUS[playerCount] ?? 0);
}

/** Number of large neutral islands for a player count (first `largeIslandsBySize` row that fits). */
export function largeIslandCount(playerCount: number, params: MapParams = balance.map): number {
  const rows = [...params.largeIslandsBySize].sort((a, b) => a.maxPlayers - b.maxPlayers);
  const row = rows.find((r) => playerCount <= r.maxPlayers) ?? rows[rows.length - 1];
  return row?.count ?? 0;
}

/** Seeded, deterministic: the same (seed, playerCount, params) always gives the same map. */
export function generateMap(
  seed: number,
  playerCount: number,
  params: MapParams = balance.map,
): MapResult {
  if (!Number.isInteger(playerCount) || playerCount < 1) {
    throw new Error(`Cannot generate a map for ${playerCount} players`);
  }
  const failures: string[] = [];
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const rng = makeRng(subSeed(seed, playerCount, attempt));
    const result = tryGenerate(rng, playerCount, params);
    if (typeof result !== 'string') return result;
    failures.push(result);
  }
  const counts = new Map<string, number>();
  for (const f of failures) counts.set(f, (counts.get(f) ?? 0) + 1);
  const summary = [...counts].map(([reason, n]) => `${reason} x${n}`).join(', ');
  throw new Error(
    `Map generation failed for seed ${seed} and ${playerCount} players after ${MAX_ATTEMPTS} attempts (${summary})`,
  );
}

// ---------- one attempt ----------

interface Island {
  index: number;
  home: boolean;
  large?: boolean;
  centre: HexCoord;
  target: number;
  min: number;
  hexes: HexCoord[];
}

/** Returns a MapResult, or a short failure reason (so the caller can retry with a new sub-seed). */
function tryGenerate(rng: Rng, players: number, params: MapParams): MapResult | string {
  const radius = boardRadius(players, params);
  const gap = params.minSeaGap;

  const centres = placeCentres(rng, players, radius, gap, params);
  if (!centres) return 'no room for island centres';
  const islands = makeIslands(rng, centres, players, params, radius);

  const owner = growIslands(rng, islands, radius, gap);
  if (islands.some((i) => i.hexes.length < i.min)) return 'island stalled below minimum size';

  const sea = (id: HexId): boolean => !owner.has(id);
  if (!seaConnected(radius, sea)) return 'sea not connected';

  const terrain = assignTerrain(rng, islands);
  const numbers = assignNumbers(rng, islands, terrain, players);

  const hexes: Record<HexId, Hex> = {};
  for (const c of hexesWithin({ q: 0, r: 0 }, radius)) {
    const id = hexId(c);
    const island = owner.get(id) ?? -1;
    const t = terrain.get(id) ?? 'sea';
    const hex: Hex = { q: c.q, r: c.r, terrain: t, island };
    const n = numbers.get(id);
    if (n !== undefined) hex.number = n;
    hexes[id] = hex;
  }
  const homeIslands = islands
    .filter((i) => i.home)
    .map((i) => ({ island: i.index, hexes: i.hexes.map(hexId) }));

  return validate(hexes, players) ?? { hexes, homeIslands };
}

function validate(hexes: Record<HexId, Hex>, players: number): string | undefined {
  const prod: number[] = [];
  for (let i = 0; i < players; i++) {
    if (portCityVertices(hexes, i).length < MIN_PORT_VERTICES) return 'too few port-city vertices';
    if (coastalVertices(hexes, i).length < MIN_PORT_VERTICES) return 'too few coastal vertices';
    if (!hasStartPair(hexes, i)) return 'no valid starting settlement pair';
    prod.push(islandProduction(hexes, i));
  }
  if (relativeSpread(prod) > FAIRNESS_LIMIT) return 'home production unfair';
  return undefined;
}

/** Largest |x - mean| / mean. */
function relativeSpread(values: number[]): number {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  if (mean === 0) return 1;
  return Math.max(...values.map((v) => Math.abs(v - mean) / mean));
}

// ---------- islands: centres ----------

function placeCentres(
  rng: Rng,
  players: number,
  radius: number,
  gap: number,
  params: MapParams,
): { home: HexCoord[]; large: HexCoord[]; neutral: HexCoord[] } | undefined {
  const home = placeHomeCentres(rng, players, radius);
  const neutralCount = Math.ceil(players * params.neutralIslandsPerPlayer);
  const candidates = hexesWithin({ q: 0, r: 0 }, radius - 2);
  const large: HexCoord[] = [];
  const neutral: HexCoord[] = [];
  const largeCount = largeIslandCount(players, params);
  // Poisson-disc style dart throwing; relax the spacing a little if the board is crowded. The
  // large islands are placed first and need extra room around their centre.
  for (let n = 0; n < largeCount + neutralCount; n++) {
    const isLarge = n < largeCount;
    const extra = isLarge ? 3 : 0;
    const others = [...large, ...neutral];
    let placed = false;
    for (let slack = 0; slack <= 3 && !placed; slack++) {
      for (let tries = 0; tries < 120 && !placed; tries++) {
        const c = candidates[nextInt(rng, candidates.length)] as HexCoord;
        const farFromHome = home.every((h) => hexDistance(c, h) >= gap + 3 + extra - slack);
        const farFromNeutral = others.every(
          (o) => hexDistance(c, o) >= gap + 2 + extra + (large.includes(o) ? 3 : 0) - slack,
        );
        if (farFromHome && farFromNeutral) {
          (isLarge ? large : neutral).push(c);
          placed = true;
        }
      }
    }
    if (!placed) return undefined;
  }
  return { home, large, neutral };
}

/** One centre per player seat: even angles plus jitter, about the same distance from the middle. */
function placeHomeCentres(rng: Rng, players: number, radius: number): HexCoord[] {
  if (players === 1) {
    return [polarToHex(nextFloat(rng) * 2 * Math.PI, radius * 0.4)];
  }
  const slot = (2 * Math.PI) / players;
  const base = nextFloat(rng) * 2 * Math.PI;
  const spaced = (8 * players) / (2 * Math.PI); // radius that gives ~8 hexes between neighbours
  const dist = Math.min(radius - 4.5, Math.max(0.55 * radius, spaced));
  const out: HexCoord[] = [];
  for (let i = 0; i < players; i++) {
    const angle = base + i * slot + (nextFloat(rng) - 0.5) * 0.5 * slot;
    const d = Math.min(radius - 3, dist + (nextFloat(rng) - 0.5) * 1.2);
    out.push(polarToHex(angle, d));
  }
  return out;
}

function polarToHex(angle: number, hexSteps: number): HexCoord {
  const r = hexSteps * Math.sqrt(3); // neighbouring hex centres are sqrt(3) apart (size 1)
  return pixelToHex({ x: Math.cos(angle) * r, y: Math.sin(angle) * r }, 1);
}

function makeIslands(
  rng: Rng,
  centres: { home: HexCoord[]; large: HexCoord[]; neutral: HexCoord[] },
  players: number,
  params: MapParams,
  radius: number,
): Island[] {
  const [hMin, hMax] = params.homeIslandHexes;
  const [nMin, nMax] = params.neutralIslandHexes;
  // Home islands share one base size (+-1) so their production can be balanced.
  const base = hMin + nextInt(rng, hMax - hMin + 1);
  const islands: Island[] = [];
  centres.home.forEach((centre, i) => {
    const offset = [-1, 0, 0, 1][nextInt(rng, 4)] as number;
    const target = Math.min(hMax, Math.max(hMin, base + offset));
    islands.push({ index: i, home: true, centre, target, min: hMin, hexes: [centre] });
  });
  const [lMin, lMax] = params.largeIslandHexes;
  centres.large.forEach((centre, k) => {
    const target = lMin + nextInt(rng, lMax - lMin + 1);
    islands.push({
      index: players + k,
      home: false,
      large: true,
      centre,
      target,
      min: lMin,
      hexes: [centre],
    });
  });
  centres.neutral.forEach((centre, k) => {
    const target = nMin + nextInt(rng, nMax - nMin + 1);
    islands.push({
      index: players + centres.large.length + k,
      home: false,
      centre,
      target,
      min: nMin,
      hexes: [centre],
    });
  });
  trimNeutralTargets(islands, radius);
  return islands;
}

/**
 * Wide seas eat board space: islands plus their sea gaps need roughly twice their own area. On
 * small boards, shrink the biggest neutral islands (never below their minimum) until the total
 * land stays within LAND_BUDGET of the usable disc.
 */
function trimNeutralTargets(islands: Island[], radius: number): void {
  const budget = Math.floor(LAND_BUDGET * hexesWithin({ q: 0, r: 0 }, radius - 2).length);
  const total = (): number => islands.reduce((s, i) => s + i.target, 0);
  while (total() > budget) {
    const biggest = islands
      .filter((i) => !i.home && i.target > i.min)
      .sort((a, b) => b.target - a.target)[0];
    if (!biggest) return;
    biggest.target--;
  }
}

// ---------- islands: growth ----------

/** Round-robin randomised frontier growth. Returns hexId -> island index for all land. */
function growIslands(rng: Rng, islands: Island[], radius: number, gap: number): Map<HexId, number> {
  const owner = new Map<HexId, number>();
  for (const isl of islands) owner.set(hexId(isl.centre), isl.index);
  const origin = { q: 0, r: 0 };
  const open = new Set(islands.map((i) => i.index));

  // A hex may join island k if it stays inside radius-2 (never touches the outer ring) and no
  // hex of another island lies closer than the sea gap.
  const canJoin = (h: HexCoord, k: number): boolean => {
    if (owner.has(hexId(h))) return false;
    if (hexDistance(h, origin) > radius - 2) return false;
    return hexesWithin(h, gap - 1).every((n) => {
      const o = owner.get(hexId(n));
      return o === undefined || o === k;
    });
  };

  while (open.size > 0) {
    for (const idx of shuffle(rng, [...open])) {
      const isl = islands[idx] as Island;
      const next = pickFrontier(rng, isl, canJoin);
      if (!next || isl.hexes.length >= isl.target) {
        open.delete(idx);
        continue;
      }
      isl.hexes.push(next);
      owner.set(hexId(next), isl.index);
      if (isl.hexes.length >= isl.target) open.delete(idx);
    }
  }
  return owner;
}

/** Weighted frontier pick: hexes touching more of the island are likelier (compact, few lakes). */
function pickFrontier(
  rng: Rng,
  isl: Island,
  canJoin: (h: HexCoord, k: number) => boolean,
): HexCoord | undefined {
  const touching = new Map<HexId, { hex: HexCoord; count: number }>();
  for (const h of isl.hexes) {
    for (const n of hexNeighbours(h)) {
      const id = hexId(n);
      const entry = touching.get(id);
      if (entry) entry.count++;
      else touching.set(id, { hex: n, count: 1 });
    }
  }
  const options = [...touching.values()]
    .filter((e) => canJoin(e.hex, isl.index))
    .map((e) => ({ hex: e.hex, weight: Math.pow(e.count, 1.5) }));
  return weightedPick(rng, options)?.hex;
}

function weightedPick<T extends { weight: number }>(rng: Rng, items: T[]): T | undefined {
  const total = items.reduce((s, i) => s + i.weight, 0);
  if (items.length === 0 || total <= 0) return undefined;
  let roll = nextFloat(rng) * total;
  for (const item of items) {
    roll -= item.weight;
    if (roll < 0) return item;
  }
  return items[items.length - 1];
}

/** Every sea hex of the disc is reachable from the outer ring through sea hexes. */
function seaConnected(radius: number, isSea: (id: HexId) => boolean): boolean {
  const all = hexesWithin({ q: 0, r: 0 }, radius);
  const seaIds = new Set(all.filter((c) => isSea(hexId(c))).map(hexId));
  const start = hexId({ q: radius, r: 0 });
  if (!seaIds.has(start)) return false;
  const seen = new Set<HexId>([start]);
  const stack: HexCoord[] = [{ q: radius, r: 0 }];
  while (stack.length > 0) {
    const cur = stack.pop() as HexCoord;
    for (const n of hexNeighbours(cur)) {
      const id = hexId(n);
      if (seaIds.has(id) && !seen.has(id)) {
        seen.add(id);
        stack.push(n);
      }
    }
  }
  return seen.size === seaIds.size;
}

// ---------- terrain ----------

/** Weighted resource mix per island; home islands always get all five resources. */
function assignTerrain(rng: Rng, islands: Island[]): Map<HexId, Terrain> {
  const out = new Map<HexId, Terrain>();
  for (const isl of islands) {
    const n = isl.hexes.length;
    const counts: Record<Res, number> = { wood: 0, brick: 0, wool: 0, grain: 0, ore: 0 };
    const list: Terrain[] = [];
    const add = (r: Res): void => {
      counts[r]++;
      list.push(r);
    };
    // Home islands carry every resource once and are then filled evenly; neutral islands are
    // purely random (some have no wood at all, which is what makes them worth a voyage).
    if (isl.home) RESOURCES.forEach(add);
    while (list.length < n) {
      if (isl.home) {
        const options = RESOURCES.map((r) => ({ r, weight: 1 / (1 + 0.6 * counts[r]) }));
        add((weightedPick(rng, options) as { r: Res }).r);
      } else {
        add(RESOURCES[nextInt(rng, RESOURCES.length)] as Res);
      }
    }
    const chance = isl.home ? HOME_DESERT_CHANCE : NEUTRAL_DESERT_CHANCE;
    if (n >= 5 && nextFloat(rng) < chance) {
      // Replace a resource that appears at least twice, so no resource disappears from the island.
      const spare = list.map((t, i) => ({ t, i })).filter((e) => counts[e.t as Res] > 1);
      if (spare.length > 0) {
        const victim = spare[nextInt(rng, spare.length)] as { t: Terrain; i: number };
        list[victim.i] = 'desert';
        counts[victim.t as Res]--;
      }
    }
    const shuffled = shuffle(rng, list);
    isl.hexes.forEach((h, i) => out.set(hexId(h), shuffled[i] as Terrain));
  }
  return out;
}

// ---------- number tokens ----------

/**
 * Hands out a scaled standard token pool, then hill-climbs by swapping tokens until no 6/8 touch
 * and every home island's pip total is close to the mean of the home islands.
 */
function assignNumbers(
  rng: Rng,
  islands: Island[],
  terrain: Map<HexId, Terrain>,
  players: number,
): Map<HexId, number> {
  const cells: { id: HexId; coord: HexCoord; island: number }[] = [];
  for (const isl of islands) {
    for (const h of isl.hexes) {
      const id = hexId(h);
      if (terrain.get(id) !== 'desert') cells.push({ id, coord: h, island: isl.index });
    }
  }
  const tokens = scaledPool(rng, cells.length);

  const cellIndex = new Map<HexId, number>(cells.map((c, i) => [c.id, i]));
  const pairs: [number, number][] = [];
  cells.forEach((c, i) => {
    for (const n of hexNeighbours(c.coord)) {
      const j = cellIndex.get(hexId(n));
      if (j !== undefined && j > i) pairs.push([i, j]);
    }
  });

  const pips = (n: number): number => 6 - Math.abs(7 - n);
  const hot = (n: number): boolean => n === 6 || n === 8;
  const score = (): { adjacent: number; spread: number } => {
    const prod = new Array<number>(players).fill(0);
    cells.forEach((c, i) => {
      if (c.island < players)
        prod[c.island] = (prod[c.island] as number) + pips(tokens[i] as number);
    });
    let adjacent = 0;
    for (const [a, b] of pairs)
      if (hot(tokens[a] as number) && hot(tokens[b] as number)) adjacent++;
    return { adjacent, spread: relativeSpread(prod) };
  };
  const cost = (s: { adjacent: number; spread: number }): number => s.adjacent * 10 + s.spread;

  let current = score();
  for (let it = 0; it < TOKEN_ITERATIONS; it++) {
    if (current.adjacent === 0 && current.spread <= FAIRNESS_TARGET) break;
    const i = nextInt(rng, cells.length);
    const j = nextInt(rng, cells.length);
    if (tokens[i] === tokens[j]) continue;
    [tokens[i], tokens[j]] = [tokens[j] as number, tokens[i] as number];
    const next = score();
    if (cost(next) <= cost(current)) current = next;
    else [tokens[i], tokens[j]] = [tokens[j] as number, tokens[i] as number];
  }

  const out = new Map<HexId, number>();
  cells.forEach((c, i) => out.set(c.id, tokens[i] as number));
  return out;
}

/** The standard pool repeated to cover `count` tokens (a random subset fills the remainder). */
function scaledPool(rng: Rng, count: number): number[] {
  const out: number[] = [];
  while (out.length + TOKEN_POOL.length <= count) out.push(...TOKEN_POOL);
  out.push(...shuffle(rng, TOKEN_POOL).slice(0, count - out.length));
  return shuffle(rng, out);
}

// ---------- sub-seeds ----------

/** Well-mixed 32-bit sub-seed so neighbouring seeds and attempts give unrelated maps. */
function subSeed(seed: number, players: number, attempt: number): number {
  let h = (seed >>> 0) ^ Math.imul(attempt + 1, 0x9e3779b1) ^ Math.imul(players, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
}
