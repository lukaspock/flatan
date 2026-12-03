// Fog of war and error text: a client must not learn about unexplored map by probing ids.
import { describe, expect, it } from 'vitest';
import { buildView } from '../fog';
import { applyErr, applyOk, makeSmallGame, smallGameLayout, withTurn } from '../testing/fixtures';
import { ROBBER_REFUSED } from './robber';

const fogGame = () => withTurn(makeSmallGame(3, { settings: { fog: true } }), 'p1', 'robber');

describe('robber:move under fog', () => {
  it('gives the same plain answer for unexplored land, unexplored sea, explored sea and missing hexes', () => {
    const g = fogGame();
    const explored = buildView(g, 'p1').explored;
    const [, , other] = smallGameLayout(3);
    const unexploredLand = other?.ring[3] as string; // far side of the other island
    const unexploredSea = Object.entries(g.hexes).find(
      ([id, h]) => h.terrain === 'sea' && !explored[id],
    )?.[0] as string;
    const exploredSea = Object.entries(g.hexes).find(
      ([id, h]) => h.terrain === 'sea' && explored[id],
    )?.[0] as string;
    expect(explored[unexploredLand]).toBeUndefined();
    expect(g.hexes[unexploredLand]?.terrain).not.toBe('sea');
    expect(unexploredSea && exploredSea).toBeTruthy();

    const probes = [unexploredLand, unexploredSea, exploredSea, '99,99', 'nonsense', '-40,17'];
    const errors = probes.map((hex) => applyErr(g, 'p1', { type: 'robber:move', hex }));
    expect(new Set(errors)).toEqual(new Set([ROBBER_REFUSED]));
  });

  it('accepts explored land and still refuses to leave the robber where it is when visible', () => {
    const g = fogGame();
    const [mine] = smallGameLayout(3);
    expect(
      applyOk(g, 'p1', { type: 'robber:move', hex: mine?.ring[2] as string }).state.robber,
    ).toBe(mine?.ring[2]);
    expect(applyErr(g, 'p1', { type: 'robber:move', hex: g.robber })).toMatch(/different hex/);
  });

  it('never refuses with details about buildings on a hex out of sight', () => {
    const g = fogGame();
    const [, , other] = smallGameLayout(3);
    // The other island's beacon hex is explored (public) but not visible: it holds a hidden building.
    const hex = other?.ring[0] as string;
    expect(buildView(g, 'p1').explored[hex]?.visible).toBe(false);
    const bogus = applyOk(g, 'p1', { type: 'robber:move', hex, victim: 'p9' });
    const none = applyOk(g, 'p1', { type: 'robber:move', hex });
    expect(bogus.state.robber).toBe(none.state.robber);
  });

  it('keeps the old messages when fog is off', () => {
    const g = withTurn(makeSmallGame(2), 'p1', 'robber');
    const sea = Object.entries(g.hexes).find(([, h]) => h.terrain === 'sea')?.[0] as string;
    expect(applyErr(g, 'p1', { type: 'robber:move', hex: sea })).toMatch(/only stand on land/);
  });
});
