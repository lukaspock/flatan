import { describe, expect, it } from 'vitest';
import { STACK_SPACING_X, STACKS_PER_ROW, stackAnchors } from './stackLayout';

describe('stackAnchors', () => {
  const base = { x: 100, y: 50 };

  it('puts a single stack exactly on the vertex', () => {
    expect(stackAnchors(base, 1, false)).toEqual([base]);
  });

  it('centres a row of stacks on the vertex and keeps neighbours apart', () => {
    const [a, b] = stackAnchors(base, 2, false);
    expect(a && b && b.x - a.x).toBe(STACK_SPACING_X);
    expect(((a?.x ?? 0) + (b?.x ?? 0)) / 2).toBe(base.x);
  });

  it('wraps into a new row after the row limit', () => {
    const anchors = stackAnchors(base, STACKS_PER_ROW + 1, false);
    const last = anchors[STACKS_PER_ROW];
    expect(last?.y).toBeGreaterThan(base.y);
    expect(new Set(anchors.map((p) => `${p.x},${p.y}`)).size).toBe(anchors.length);
  });

  it('moves markers aside when a building stands on the vertex', () => {
    const [p] = stackAnchors(base, 1, true);
    expect(p?.x).toBeGreaterThan(base.x);
    expect(p?.y).toBeLessThan(base.y);
  });
});
