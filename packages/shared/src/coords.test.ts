import { describe, expect, it } from 'vitest';
import {
  edgeBetween,
  edgeId,
  edgesOfHex,
  edgesOfVertex,
  edgeToPixel,
  hexCornerPixels,
  hexCorners,
  hexDistance,
  hexesOfEdge,
  hexesOfVertex,
  hexesWithin,
  hexId,
  hexNeighbours,
  hexToPixel,
  neighbourVertices,
  parseHexId,
  pixelToHex,
  vertexId,
  verticesOfEdge,
  verticesOfHex,
  vertexToPixel,
} from './coords';

const origin = { q: 0, r: 0 };
const SAMPLE_HEXES = [origin, { q: 2, r: -1 }, { q: -3, r: 2 }, { q: 5, r: 5 }, { q: -4, r: -2 }];

describe('hex ids', () => {
  it('round-trips', () => {
    for (const h of SAMPLE_HEXES) expect(parseHexId(hexId(h))).toEqual(h);
  });
  it('rejects garbage', () => {
    expect(() => parseHexId('nope')).toThrow();
  });
});

describe('hex neighbours and distance', () => {
  it('has 6 distinct neighbours, all at distance 1', () => {
    for (const h of SAMPLE_HEXES) {
      const n = hexNeighbours(h);
      expect(new Set(n.map(hexId)).size).toBe(6);
      for (const x of n) expect(hexDistance(h, x)).toBe(1);
    }
  });
  it('neighbour relation is symmetric', () => {
    for (const h of SAMPLE_HEXES) {
      for (const n of hexNeighbours(h)) {
        expect(hexNeighbours(n).map(hexId)).toContain(hexId(h));
      }
    }
  });
  it('computes distances', () => {
    expect(hexDistance(origin, origin)).toBe(0);
    expect(hexDistance(origin, { q: 3, r: -3 })).toBe(3);
    expect(hexDistance(origin, { q: 2, r: 2 })).toBe(4);
    expect(hexDistance({ q: -2, r: 1 }, { q: 3, r: -1 })).toBe(5);
  });
  it('hexesWithin has 3n^2+3n+1 hexes, all within range', () => {
    for (let n = 0; n <= 6; n++) {
      const hexes = hexesWithin({ q: 2, r: -1 }, n);
      expect(hexes.length).toBe(3 * n * n + 3 * n + 1);
      expect(new Set(hexes.map(hexId)).size).toBe(hexes.length);
      for (const h of hexes) expect(hexDistance({ q: 2, r: -1 }, h)).toBeLessThanOrEqual(n);
    }
  });
});

describe('vertices of a hex', () => {
  it('a hex has 6 distinct corners and 6 distinct edges', () => {
    for (const h of SAMPLE_HEXES) {
      expect(new Set(hexCorners(h)).size).toBe(6);
      expect(new Set(edgesOfHex(hexId(h))).size).toBe(6);
      expect(verticesOfHex(hexId(h))).toEqual(hexCorners(h));
    }
  });
  it('every corner touches the hex and 2 neighbours (3 hexes in total)', () => {
    for (const h of SAMPLE_HEXES) {
      for (const v of hexCorners(h)) {
        const hexes = hexesOfVertex(v);
        expect(hexes).toHaveLength(3);
        expect(hexes).toContain(hexId(h));
        for (const a of hexes)
          for (const b of hexes)
            if (a !== b) {
              expect(hexDistance(parseHexId(a), parseHexId(b))).toBe(1);
            }
      }
    }
  });
  it('vertex ids are canonical: any hex order gives the same id', () => {
    const a = { q: 0, r: 0 };
    const b = { q: 1, r: 0 };
    const c = { q: 0, r: 1 };
    const id = vertexId(a, b, c);
    expect(vertexId(c, a, b)).toBe(id);
    expect(vertexId(b, c, a)).toBe(id);
    expect(hexesOfVertex(id)).toEqual([...hexesOfVertex(id)].sort());
  });
  it('off-map (negative) hexes sort consistently', () => {
    const v = vertexId({ q: -1, r: 0 }, { q: 0, r: -1 }, origin);
    expect(vertexId(origin, { q: 0, r: -1 }, { q: -1, r: 0 })).toBe(v);
  });
  it('neighbouring hexes share exactly 2 vertices', () => {
    for (const n of hexNeighbours(origin)) {
      const shared = hexCorners(origin).filter((v) => hexCorners(n).includes(v));
      expect(shared).toHaveLength(2);
    }
  });
  it('three mutually adjacent hexes share exactly 1 vertex', () => {
    const [a, b] = hexNeighbours(origin).slice(0, 2) as [typeof origin, typeof origin];
    const shared = hexCorners(origin).filter(
      (v) => hexCorners(a).includes(v) && hexCorners(b).includes(v),
    );
    expect(shared).toHaveLength(1);
  });
});

describe('edges', () => {
  it('edge ids are canonical and have 2 adjacent hexes', () => {
    const e = edgeId({ q: 1, r: 0 }, origin);
    expect(e).toBe(edgeId(origin, { q: 1, r: 0 }));
    expect(hexesOfEdge(e)).toHaveLength(2);
  });
  it('edges of a hex join corner i and i+1', () => {
    for (const h of SAMPLE_HEXES) {
      const corners = hexCorners(h);
      edgesOfHex(hexId(h)).forEach((e, i) => {
        const ends = verticesOfEdge(e);
        expect(new Set(ends)).toEqual(new Set([corners[i], corners[(i + 1) % 6]]));
      });
    }
  });
  it('every edge has 2 different end vertices that both touch both of its hexes', () => {
    for (const e of edgesOfHex(hexId(origin))) {
      const [v1, v2] = verticesOfEdge(e);
      expect(v1).not.toBe(v2);
      for (const v of [v1, v2]) {
        for (const h of hexesOfEdge(e)) expect(hexesOfVertex(v)).toContain(h);
      }
    }
  });
  it('rejects edges whose hexes are not adjacent', () => {
    expect(() => verticesOfEdge(edgeId(origin, { q: 2, r: 0 }))).toThrow();
  });
});

describe('vertex relations', () => {
  it('a vertex has 3 edges and 3 neighbour vertices', () => {
    for (const v of hexCorners({ q: 1, r: -2 })) {
      expect(new Set(edgesOfVertex(v)).size).toBe(3);
      expect(new Set(neighbourVertices(v)).size).toBe(3);
    }
  });
  it('edge and vertex relations round-trip', () => {
    for (const v of hexCorners(origin)) {
      for (const e of edgesOfVertex(v)) expect(verticesOfEdge(e)).toContain(v);
    }
    for (const e of edgesOfHex(hexId(origin))) {
      for (const v of verticesOfEdge(e)) expect(edgesOfVertex(v)).toContain(e);
    }
  });
  it('neighbour relation is symmetric', () => {
    for (const v of hexCorners(origin)) {
      for (const n of neighbourVertices(v)) expect(neighbourVertices(n)).toContain(v);
    }
  });
  it('edgeBetween finds the shared edge, or nothing', () => {
    const v = hexCorners(origin)[0] as string;
    const n = neighbourVertices(v)[0] as string;
    const e = edgeBetween(v, n);
    expect(e).toBeDefined();
    expect(verticesOfEdge(e as string)).toContain(n);
    const far = hexCorners({ q: 5, r: 5 })[0] as string;
    expect(edgeBetween(v, far)).toBeUndefined();
  });
});

describe('disc counts (Euler check)', () => {
  it.each([0, 1, 2, 3, 5, 8])('radius %i has 6(R+1)^2 vertices and V+F-1 edges', (R) => {
    const hexes = hexesWithin(origin, R);
    const vertices = new Set<string>();
    const edges = new Set<string>();
    for (const h of hexes) {
      hexCorners(h).forEach((v) => vertices.add(v));
      edgesOfHex(hexId(h)).forEach((e) => edges.add(e));
    }
    expect(vertices.size).toBe(6 * (R + 1) * (R + 1));
    expect(edges.size).toBe(vertices.size + hexes.length - 1);
  });
  it('an interior edge touches exactly 2 hexes of the map, a coastal one only 1', () => {
    const inMap = new Set(hexesWithin(origin, 2).map(hexId));
    const count = (e: string) => hexesOfEdge(e).filter((h) => inMap.has(h)).length;
    expect(edgesOfHex('0,0').every((e) => count(e) === 2)).toBe(true);
    const rim = edgesOfHex(hexId({ q: 2, r: 0 })).map(count);
    expect(rim).toContain(1);
  });
});

describe('pixels', () => {
  const SIZE = 40;
  it('hex centre matches the Plan formula', () => {
    const p = hexToPixel({ q: 2, r: 1 }, SIZE);
    expect(p.x).toBeCloseTo(Math.sqrt(3) * (2 + 0.5) * SIZE);
    expect(p.y).toBeCloseTo(1.5 * SIZE);
  });
  it('pixelToHex inverts hexToPixel', () => {
    for (const h of hexesWithin(origin, 4))
      expect(pixelToHex(hexToPixel(h, SIZE), SIZE)).toEqual(h);
  });
  it('vertex pixels equal the drawn hex corner pixels', () => {
    for (const h of SAMPLE_HEXES) {
      const drawn = hexCornerPixels(h, SIZE);
      hexCorners(h).forEach((v, k) => {
        const p = vertexToPixel(v, SIZE);
        expect(p.x).toBeCloseTo((drawn[k] as { x: number }).x, 6);
        expect(p.y).toBeCloseTo((drawn[k] as { y: number }).y, 6);
      });
    }
  });
  it('edge pixel is the midpoint of its end vertices', () => {
    for (const e of edgesOfHex('0,0')) {
      const [a, b] = verticesOfEdge(e).map((v) => vertexToPixel(v, SIZE)) as [
        { x: number; y: number },
        { x: number; y: number },
      ];
      const m = edgeToPixel(e, SIZE);
      expect(m.x).toBeCloseTo((a.x + b.x) / 2, 6);
      expect(m.y).toBeCloseTo((a.y + b.y) / 2, 6);
    }
  });
  it('corners are one hex-size from the centre', () => {
    const c = hexToPixel(origin, SIZE);
    for (const p of hexCornerPixels(origin, SIZE)) {
      expect(Math.hypot(p.x - c.x, p.y - c.y)).toBeCloseTo(SIZE);
    }
  });
});
