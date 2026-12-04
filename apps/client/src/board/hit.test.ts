import { describe, expect, it } from 'vitest';
import { edgeId, hexCorners } from '@catan/shared';
import { edgeSegment, hexPos, vertexPos } from './geometry';
import { hitRadius, hitTest } from './hit';
import type { HitContext } from './hit';

const explored = Object.fromEntries(
  ['0,0', '1,0', '0,1', '-1,1', '-1,0', '0,-1', '1,-1'].map((id) => [id, { visible: true }]),
);

function ctx(extra: Partial<HitContext> = {}): HitContext {
  return {
    zoom: 1,
    explored,
    stacks: [],
    structureVertices: new Set(),
    roadEdges: new Set(),
    hintVertices: new Set(),
    hintEdges: new Set(),
    hintHexes: new Set(),
    hintStacks: new Set(),
    ...extra,
  };
}

describe('hit testing', () => {
  it('hits an explored hex in its middle and nothing in the fog', () => {
    expect(hitTest(hexPos('0,0'), ctx())).toEqual({ kind: 'hex', id: '0,0' });
    expect(hitTest(hexPos('4,0'), ctx())).toBeNull();
  });

  it('hits a vertex near a corner', () => {
    const v = hexCorners({ q: 0, r: 0 })[1] as string;
    const p = vertexPos(v);
    expect(hitTest({ x: p.x + 3, y: p.y + 2 }, ctx())).toEqual({ kind: 'vertex', id: v });
  });

  it('hits an edge near its middle', () => {
    const e = edgeId({ q: 0, r: 0 }, { q: 1, r: 0 });
    const m = edgeSegment(e).mid;
    expect(hitTest({ x: m.x + 2, y: m.y }, ctx())).toEqual({ kind: 'edge', id: e });
  });

  it('stacks win over everything else', () => {
    const v = hexCorners({ q: 0, r: 0 })[0] as string;
    const p = vertexPos(v);
    const result = hitTest(p, ctx({ stacks: [{ id: 's1', x: p.x + 4, y: p.y }] }));
    expect(result).toEqual({ kind: 'stack', id: 's1' });
  });

  it('hinted unexplored vertices are still clickable', () => {
    const v = hexCorners({ q: 5, r: 5 })[0] as string;
    const p = vertexPos(v);
    expect(hitTest(p, ctx())).toBeNull();
    expect(hitTest(p, ctx({ hintVertices: new Set([v]) }))).toEqual({ kind: 'vertex', id: v });
  });

  it('hit radius grows when zoomed out but is capped', () => {
    expect(hitRadius(1, 14, 14)).toBe(14);
    expect(hitRadius(0.2, 14, 14)).toBeGreaterThan(14);
    expect(hitRadius(0.01, 14, 14)).toBeLessThanOrEqual(24);
  });

  it('ignores plain vertices and edges that only touch sea', () => {
    const e = edgeId({ q: 0, r: 0 }, { q: 1, r: 0 });
    const m = edgeSegment(e).mid;
    expect(hitTest(m, ctx({ landHexes: new Set() }))?.kind).toBe('hex');
    expect(hitTest(m, ctx({ landHexes: new Set(['0,0']) }))).toEqual({ kind: 'edge', id: e });
  });
});
