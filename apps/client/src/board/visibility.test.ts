import { describe, expect, it } from 'vitest';
import { edgeId, hexCorners, vertexId } from '@catan/shared';
import { hexKnowledge, isKnownPlace, placeKnowledge } from './visibility';

const h = (q: number, r: number) => ({ q, r });
const explored = {
  '0,0': { visible: true },
  '1,0': { visible: false },
};

describe('fog classification', () => {
  it('hexes absent from the view are unexplored', () => {
    expect(hexKnowledge(explored, '5,5')).toBe('unexplored');
    expect(hexKnowledge(explored, '1,0')).toBe('explored');
    expect(hexKnowledge(explored, '0,0')).toBe('visible');
  });

  it('a vertex is as well known as its best hex', () => {
    expect(placeKnowledge(explored, vertexId(h(0, 0), h(1, 0), h(0, 1)))).toBe('visible');
    expect(placeKnowledge(explored, vertexId(h(1, 0), h(2, 0), h(1, 1)))).toBe('explored');
    expect(placeKnowledge(explored, vertexId(h(4, 0), h(5, 0), h(4, 1)))).toBe('unexplored');
  });

  it('edges follow the same rule', () => {
    expect(placeKnowledge(explored, edgeId(h(1, 0), h(2, 0)))).toBe('explored');
    expect(placeKnowledge(explored, edgeId(h(7, 0), h(8, 0)))).toBe('unexplored');
  });

  it('isKnownPlace is false for fully unexplored places', () => {
    const corners = hexCorners(h(0, 0));
    expect(corners.every((v) => isKnownPlace(explored, v))).toBe(true);
    expect(isKnownPlace({}, corners[0] as string)).toBe(false);
  });
});
