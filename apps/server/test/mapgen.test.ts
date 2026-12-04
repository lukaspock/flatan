// Property tests for the archipelago generator (Plan 6). 200 seeds for every player count.
import {
  balance,
  coastalVertices,
  hasStartPair,
  hexDistance,
  hexNeighbours,
  hexesWithin,
  islandProduction,
  portCityVertices,
  validStartVertices,
  type Hex,
  type MapResult,
} from '@catan/shared';
import { describe, expect, it } from 'vitest';
import { boardRadius, generateMap, largeIslandCount } from '../src/mapgen';

const SEEDS = 200;
const PLAYER_COUNTS = [1, 2, 3, 4, 5, 6, 7, 8];
const params = balance.map;

function islandsOf(map: MapResult): Map<number, Hex[]> {
  const out = new Map<number, Hex[]>();
  for (const h of Object.values(map.hexes)) {
    if (h.island < 0) continue;
    out.set(h.island, [...(out.get(h.island) ?? []), h]);
  }
  return out;
}

function checkMap(map: MapResult, players: number): void {
  const radius = boardRadius(players);
  const all = Object.values(map.hexes);
  expect(all.length).toBe(3 * radius * radius + 3 * radius + 1);

  // Outer ring is sea; land never touches it.
  for (const h of all) {
    const d = hexDistance(h, { q: 0, r: 0 });
    if (h.terrain === 'sea') {
      expect(h.island).toBe(-1);
      expect(h.number).toBeUndefined();
    } else {
      expect(d).toBeLessThanOrEqual(radius - 2);
    }
  }

  const islands = islandsOf(map);
  const neutral =
    Math.ceil(players * params.neutralIslandsPerPlayer) + largeIslandCount(players, params);
  expect(islands.size).toBe(players + neutral);
  expect(map.homeIslands.map((h) => h.island)).toEqual([...Array(players).keys()]);

  // Sizes, and every island is one connected piece.
  for (const [idx, hexes] of islands) {
    const large = largeIslandCount(players, params);
    const [min, max] =
      idx < players
        ? params.homeIslandHexes
        : idx < players + large
          ? params.largeIslandHexes
          : params.neutralIslandHexes;
    expect(hexes.length).toBeGreaterThanOrEqual(min);
    expect(hexes.length).toBeLessThanOrEqual(max);
    const ids = new Set(hexes.map((h) => `${h.q},${h.r}`));
    const seen = new Set<string>([`${hexes[0]?.q},${hexes[0]?.r}`]);
    const stack = [hexes[0] as Hex];
    while (stack.length > 0) {
      for (const n of hexNeighbours(stack.pop() as Hex)) {
        const id = `${n.q},${n.r}`;
        if (ids.has(id) && !seen.has(id)) {
          seen.add(id);
          stack.push(n as Hex);
        }
      }
    }
    expect(seen.size).toBe(hexes.length);
  }
  for (const home of map.homeIslands) {
    expect(home.hexes.length).toBe(islands.get(home.island)?.length);
  }

  // Minimum sea gap between different islands.
  const land = all.filter((h) => h.terrain !== 'sea');
  for (const a of land) {
    for (const b of hexesWithin(a, params.minSeaGap - 1)) {
      const other = map.hexes[`${b.q},${b.r}`];
      if (other && other.terrain !== 'sea') expect(other.island).toBe(a.island);
    }
  }

  // Sea is one connected body.
  const sea = all.filter((h) => h.terrain === 'sea');
  const seaIds = new Set(sea.map((h) => `${h.q},${h.r}`));
  const seen = new Set<string>([`${radius},0`]);
  const stack = [{ q: radius, r: 0 }];
  while (stack.length > 0) {
    for (const n of hexNeighbours(stack.pop() as { q: number; r: number })) {
      const id = `${n.q},${n.r}`;
      if (seaIds.has(id) && !seen.has(id)) {
        seen.add(id);
        stack.push(n);
      }
    }
  }
  expect(seen.size).toBe(seaIds.size);

  // Terrain and tokens.
  for (const [idx, hexes] of islands) {
    const deserts = hexes.filter((h) => h.terrain === 'desert').length;
    expect(deserts).toBeLessThanOrEqual(1);
    if (idx < players) {
      const kinds = new Set<string>(hexes.map((h) => h.terrain).filter((t) => t !== 'desert'));
      expect(kinds.size).toBeGreaterThanOrEqual(4);
      expect((['wood', 'brick', 'grain'] as Hex['terrain'][]).some((t) => kinds.has(t))).toBe(true);
      // Desert never removes a home island's only wood/brick.
      expect(kinds.has('wood') && kinds.has('brick')).toBe(true);
    }
  }
  for (const h of land) {
    if (h.terrain === 'desert') expect(h.number).toBeUndefined();
    else expect(h.number).toBeGreaterThanOrEqual(2);
    if (h.number === 6 || h.number === 8) {
      for (const n of hexNeighbours(h)) {
        const o = map.hexes[`${n.q},${n.r}`];
        expect(o?.number === 6 || o?.number === 8).toBe(false);
      }
    }
    expect(h.number).not.toBe(7);
  }

  // Home islands: fairness, ports, start spots.
  const prod = map.homeIslands.map((h) => islandProduction(map.hexes, h.island));
  const mean = prod.reduce((a, b) => a + b, 0) / prod.length;
  for (const p of prod) expect(Math.abs(p - mean) / mean).toBeLessThanOrEqual(0.15);
  for (const h of map.homeIslands) {
    expect(portCityVertices(map.hexes, h.island).length).toBeGreaterThanOrEqual(3);
    expect(coastalVertices(map.hexes, h.island).length).toBeGreaterThanOrEqual(3);
    expect(validStartVertices(map.hexes, h.island).length).toBeGreaterThanOrEqual(2);
    expect(hasStartPair(map.hexes, h.island)).toBe(true);
  }
}

describe('generateMap', () => {
  for (const players of PLAYER_COUNTS) {
    it(`${players} player(s): ${SEEDS} seeds satisfy every map property`, () => {
      for (let seed = 1; seed <= SEEDS; seed++) {
        try {
          checkMap(generateMap(seed, players), players);
        } catch (e) {
          throw new Error(`seed ${seed}, ${players} players: ${(e as Error).message}`, {
            cause: e,
          });
        }
      }
    }, 120_000);
  }

  it('is deterministic and seed-sensitive', () => {
    for (const players of PLAYER_COUNTS) {
      for (const seed of [0, 1, 42, 123456789, 4294967295]) {
        expect(generateMap(seed, players)).toEqual(generateMap(seed, players));
      }
    }
    expect(generateMap(1, 4)).not.toEqual(generateMap(2, 4));
  });

  it('rejects impossible player counts', () => {
    expect(() => generateMap(1, 0)).toThrow();
  });

  it('fails loudly when the board cannot hold the islands', () => {
    const cramped = { ...params, bySize: [{ maxPlayers: 8, radius: 5 }] };
    expect(() => generateMap(1, 8, cramped)).toThrow(/Map generation failed/);
  });

  it('generates the 8-player radius-15 map quickly', () => {
    const t0 = performance.now();
    const runs = 20;
    for (let seed = 1; seed <= runs; seed++) generateMap(seed, 8);
    const avg = (performance.now() - t0) / runs;
    console.log(`8-player average generation time: ${avg.toFixed(1)} ms`);
    expect(avg).toBeLessThan(1000);
  });
});
