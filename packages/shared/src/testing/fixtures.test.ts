import { describe, expect, it } from 'vitest';
import { isCoastalVertex, isLandVertex, violatesDistanceRule } from '../rules/boardQueries';
import { makeRng, rollDie } from '../rng';
import { bagTotal } from '../bag';
import {
  makeSetupGame,
  makeSmallGame,
  makeSmallMap,
  seedForRoll,
  smallGameLayout,
  withHand,
} from './fixtures';

describe('fixtures', () => {
  it('builds one 7-hex island per player plus sea and a neutral island', () => {
    const map = makeSmallMap(3);
    expect(map.homeIslands).toHaveLength(3);
    const landByIsland: Record<number, number> = {};
    for (const h of Object.values(map.hexes)) {
      if (h.terrain !== 'sea') landByIsland[h.island] = (landByIsland[h.island] ?? 0) + 1;
    }
    expect(landByIsland).toEqual({ 0: 7, 1: 7, 2: 7, 3: 2 });
    expect(map.hexes['0,0']?.terrain).toBe('desert');
    expect(Object.values(map.hexes).some((h) => h.number === 7)).toBe(false);
    expect(map.hexes['1,0']).toMatchObject({ terrain: 'wood', number: 6 });
  });

  it('the setup game starts in the setup phase with the snake order', () => {
    const g = makeSetupGame(3);
    expect(g.turn.phase).toBe('setup');
    expect(g.setup?.order).toEqual(['p1', 'p2', 'p3', 'p3', 'p2', 'p1']);
  });

  it('the small game is a legal, finished setup', () => {
    const g = makeSmallGame(4);
    expect(g.turn).toEqual({ index: 0, phase: 'main', n: 0 });
    expect(g.setup).toBeUndefined();
    for (const l of smallGameLayout(4)) {
      expect(isLandVertex(g, l.settlementA)).toBe(true);
      expect(isCoastalVertex(g, l.settlementA)).toBe(true);
      expect(g.beacons[l.player]).toBe(l.settlementA);
      expect(g.roads[l.roadA]?.owner).toBe(l.player);
      expect(g.stacks[`setup-${l.player}-scoutShip`]?.vertex).toBe(l.shipVertex);
      expect(g.stacks[`setup-${l.player}-scout`]?.vertex).toBe(l.settlementA);
      expect(g.players.find((p) => p.id === l.player)?.hand).toEqual({
        wood: 1,
        brick: 1,
        wool: 1,
        grain: 1,
      });
    }
    // no two structures break the distance rule
    const copy = JSON.parse(JSON.stringify(g)) as typeof g;
    for (const v of Object.keys(g.structures)) {
      delete copy.structures[v];
      expect(violatesDistanceRule(copy, v)).toBe(false);
      copy.structures[v] = g.structures[v] as never;
    }
  });

  it('is deterministic and honours options', () => {
    expect(makeSmallGame(2)).toEqual(makeSmallGame(2));
    const g = makeSmallGame(2, { phase: 'roll', hand: { ore: 2 }, settings: { vpTarget: 5 } });
    expect(g.turn.phase).toBe('roll');
    expect(g.settings.vpTarget).toBe(5);
    expect(g.players.every((p) => bagTotal(p.hand) === 2)).toBe(true);
  });

  it('editors return new states', () => {
    const g = makeSmallGame(2);
    const h = withHand(g, 'p1', { ore: 9 });
    expect(g.players[0]?.hand.ore).toBeUndefined();
    expect(h.players[0]?.hand).toEqual({ ore: 9 });
  });

  it('seedForRoll finds seeds that roll the wanted total', () => {
    for (const total of [2, 7, 12]) {
      const rng = makeRng(seedForRoll(total));
      expect(rollDie(rng) + rollDie(rng)).toBe(total);
    }
  });
});
