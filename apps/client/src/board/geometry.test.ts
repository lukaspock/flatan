import { describe, expect, it } from 'vitest';
import { hexCorners, hexId, hexToPixel, vertexId, edgeId } from '@catan/shared';
import {
  HEX_SIZE,
  anyPos,
  distanceToSegment,
  edgeSegment,
  hexPos,
  mapBounds,
  nearestEdge,
  nearestVertex,
  vertexPos,
} from './geometry';

const hex = (q: number, r: number) => ({ q, r });

describe('pixel positions', () => {
  it('hex centres follow the pointy-top formula', () => {
    expect(hexPos('0,0')).toEqual({ x: 0, y: 0 });
    const p = hexPos('2,-1');
    const expected = hexToPixel(hex(2, -1), HEX_SIZE);
    expect(p.x).toBeCloseTo(expected.x);
    expect(p.y).toBeCloseTo(expected.y);
    expect(hexPos('1,0').x).toBeCloseTo(Math.sqrt(3) * HEX_SIZE);
  });

  it('vertices lie one hex-size from the centres of all three hexes', () => {
    const v = hexCorners(hex(0, 0))[0] as string;
    const p = vertexPos(v);
    for (const id of v.split('|')) {
      const c = hexPos(id);
      expect(Math.hypot(p.x - c.x, p.y - c.y)).toBeCloseTo(HEX_SIZE);
    }
  });

  it('edges have the hex size as length and a midpoint between the hex centres', () => {
    const e = edgeId(hex(0, 0), hex(1, 0));
    const s = edgeSegment(e);
    expect(s.length).toBeCloseTo(HEX_SIZE);
    expect(s.mid.x).toBeCloseTo(hexPos('1,0').x / 2);
    expect(s.mid.y).toBeCloseTo(0);
  });

  it('anyPos tells hex, edge and vertex ids apart', () => {
    expect(anyPos('0,0')).toEqual(hexPos('0,0'));
    expect(anyPos(edgeId(hex(0, 0), hex(1, 0)))).toEqual(
      edgeSegment(edgeId(hex(0, 0), hex(1, 0))).mid,
    );
    const v = vertexId(hex(0, 0), hex(1, 0), hex(0, 1));
    expect(anyPos(v)).toEqual(vertexPos(v));
  });

  it('map bounds contain the corners of the outermost hexes', () => {
    const b = mapBounds(3);
    for (const q of [-3, 3]) {
      const c = hexPos(hexId(hex(q, 0)));
      expect(c.x - HEX_SIZE).toBeGreaterThan(b.x0);
      expect(c.x + HEX_SIZE).toBeLessThan(b.x1);
    }
    expect(hexPos('0,3').y + HEX_SIZE).toBeLessThan(b.y1);
  });
});

describe('nearest lookups', () => {
  it('finds the vertex a point sits on', () => {
    const v = hexCorners(hex(1, 1))[3] as string;
    const p = vertexPos(v);
    const hit = nearestVertex({ x: p.x + 2, y: p.y - 3 });
    expect(hit.id).toBe(v);
    expect(hit.dist).toBeLessThan(4);
  });

  it('finds the edge a point sits on', () => {
    const e = edgeId(hex(0, 0), hex(0, 1));
    const m = edgeSegment(e).mid;
    expect(nearestEdge({ x: m.x + 1, y: m.y + 1 }).id).toBe(e);
  });

  it('distance to a segment clamps at the ends', () => {
    expect(distanceToSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(3);
    expect(distanceToSegment({ x: -4, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5);
  });
});
