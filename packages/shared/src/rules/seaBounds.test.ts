// Regression: ships must not leave the board (found by the bot simulation harness).
import { describe, expect, it } from 'vitest';
import { hexNeighbours, hexId, parseHexId, edgeId } from '../coords';
import { makeSmallGame } from '../testing/fixtures';
import { isSeaEdge } from './boardQueries';

describe('isSeaEdge at the map border', () => {
  const g = makeSmallGame(2);

  it('is false for an edge made only of hexes outside the map', () => {
    expect(isSeaEdge(g, edgeId({ q: 90, r: 90 }, { q: 91, r: 90 }))).toBe(false);
  });

  it('is still true where an edge touches a sea hex of the board', () => {
    const sea = Object.entries(g.hexes).find(([, h]) => h.terrain === 'sea');
    expect(sea).toBeDefined();
    const [id] = sea as [string, unknown];
    const inner = hexNeighbours(parseHexId(id)).find((n) => g.hexes[hexId(n)]?.terrain === 'sea');
    expect(inner).toBeDefined();
    expect(isSeaEdge(g, edgeId(parseHexId(id), inner as { q: number; r: number }))).toBe(true);
  });
});
