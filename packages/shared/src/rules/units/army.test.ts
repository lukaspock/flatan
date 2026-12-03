import { describe, expect, it } from 'vitest';
import { applyOk, makeSmallGame, smallGameLayout, withHand } from '../../testing/fixtures';
import { victoryPoints } from '../victory';
import { landSupply, largestArmyHolder, updateLargestArmy } from './army';
import { putStack } from './testHelpers';

const A1 = smallGameLayout(2)[0]!.settlementA;
const A2 = smallGameLayout(2)[1]!.settlementA;

describe('largest army', () => {
  it('needs at least 5 supply, strictly more than the holder, tie keeps the holder, +2 VP', () => {
    let s = makeSmallGame(2);
    delete s.stacks['setup-p1-scout'];
    delete s.stacks['setup-p2-scout'];
    s = putStack(s, 'a', 'p1', A1, { infantry: 4 });
    expect(largestArmyHolder(s)).toBeUndefined();
    s = putStack(s, 'a', 'p1', A1, { infantry: 5 });
    s = updateLargestArmy(s).state;
    expect(s.largestArmy).toBe('p1');
    expect(victoryPoints(s, 'p1')).toBe(2 + 2); // two settlements + Largest Army
    expect(landSupply(s, 'p1')).toBe(5);
    // equal supply: holder keeps it
    s = putStack(s, 'b', 'p2', A2, { infantry: 5 });
    s = updateLargestArmy(s).state;
    expect(s.largestArmy).toBe('p1');
    // strictly more takes it
    s = putStack(s, 'b', 'p2', A2, { infantry: 5, cavalry: 1 });
    s = updateLargestArmy(s).state;
    expect(s.largestArmy).toBe('p2');
    expect(victoryPoints(s, 'p2')).toBe(4);
    expect(victoryPoints(s, 'p1')).toBe(2);
    // the holder drops below 5: title lapses
    s = putStack(s, 'b', 'p2', A2, { infantry: 2 });
    s = putStack(s, 'a', 'p1', A1, { infantry: 5 });
    s = updateLargestArmy(s).state;
    expect(s.largestArmy).toBe('p1');
    s = putStack(s, 'a', 'p1', A1, { infantry: 1 });
    expect(updateLargestArmy(s).state.largestArmy).toBeUndefined();
  });

  it('recruiting up to 5 supply grants it with a public log line', () => {
    const g = withHand(makeSmallGame(2), 'p1', { grain: 9, wool: 9, wood: 9 });
    const { state, events } = applyOk(g, 'p1', {
      type: 'recruit',
      vertex: A1,
      unit: 'infantry',
      count: 4,
    });
    expect(state.largestArmy).toBe('p1');
    expect(events.find((e) => e.kind === 'largest-army')?.public).toBe(true);
  });
});
