import { describe, expect, it } from 'vitest';
import { applyOk, makeSmallGame, smallGameLayout, withStructure } from '../testing/fixtures';
import { checkGameEnd, victoryPoints } from './victory';
import { buildView } from '../fog';
import { verticesOfHex } from '../coords';

const [A, B] = smallGameLayout(2) as [
  ReturnType<typeof smallGameLayout>[number],
  ReturnType<typeof smallGameLayout>[number],
];

describe('victoryPoints', () => {
  it('counts settlement 1, village 1, city 2 and capital 3', () => {
    const g = makeSmallGame(2);
    expect(victoryPoints(g, 'p1')).toBe(2);
    const city = withStructure(g, A.settlementA, 'p1', 'city');
    expect(victoryPoints(city, 'p1')).toBe(3);
    const village = withStructure(g, A.settlementA, 'p1', 'village', { archetype: 'trade' });
    expect(victoryPoints(village, 'p1')).toBe(2);
    const capital = withStructure(g, A.settlementA, 'p1', 'capital', { archetype: 'port' });
    expect(victoryPoints(capital, 'p1')).toBe(4);
    expect(victoryPoints(capital, 'p2')).toBe(2);
  });

  it('shows up in the player view', () => {
    const v = buildView(makeSmallGame(2), 'p1');
    expect(v.players.find((p) => p.id === 'p2')?.vp).toBe(2);
  });
});

describe('checkGameEnd', () => {
  it('returns nothing before the target is reached', () => {
    expect(checkGameEnd(makeSmallGame(2, { settings: { vpTarget: 3 } }))).toBeUndefined();
  });

  it('picks the highest VP', () => {
    let g = makeSmallGame(2, { settings: { vpTarget: 3 } });
    g = withStructure(g, B.settlementA, 'p2', 'city');
    expect(checkGameEnd(g)).toBe('p2');
  });

  it('breaks VP ties by number of structures, then by seat', () => {
    let g = makeSmallGame(2, { settings: { vpTarget: 4 } });
    g = withStructure(g, A.settlementA, 'p1', 'city');
    g = withStructure(g, A.settlementB, 'p1', 'city'); // p1: 4 VP, 2 structures
    g = withStructure(g, B.settlementA, 'p2', 'city');
    g = withStructure(g, B.settlementB, 'p2', 'city'); // p2: 4 VP, 2 structures
    expect(checkGameEnd(g)).toBe('p1'); // full tie: earlier seat
  });

  it('prefers more structures when VP is equal', () => {
    // p1: capital (3) + settlement (1) = 4 VP in 2 structures; p2: four settlements = 4 VP
    let g = makeSmallGame(2, { settings: { vpTarget: 4 } });
    g = withStructure(g, A.settlementA, 'p1', 'capital', { castle: true });
    g = withStructure(g, B.innerA, 'p2');
    g = withStructure(g, verticesOfHex(B.ring[2] as string)[0] as string, 'p2');
    expect(victoryPoints(g, 'p1')).toBe(4);
    expect(victoryPoints(g, 'p2')).toBe(4);
    expect(checkGameEnd(g)).toBe('p2');
  });

  it('is only evaluated when a turn ends (not when points are gained)', () => {
    const g = makeSmallGame(2, { settings: { vpTarget: 3 } });
    const city = withStructure(g, A.settlementA, 'p1', 'city'); // 3 VP now
    expect(city.winner).toBeUndefined();
    const { state } = applyOk(city, 'p1', { type: 'turn:end' });
    expect(state.winner).toBe('p1');
  });
});
