import { describe, expect, it } from 'vitest';
import { pillageOdds } from './pillage';

describe('pillageOdds', () => {
  it('needs the threshold minus supply on the die', () => {
    expect(pillageOdds(1, 5)).toEqual({ needed: 4, chance: 0.5 });
  });
  it('is certain when supply alone reaches the threshold', () => {
    expect(pillageOdds(6, 5)).toEqual({ needed: 1, chance: 1 });
  });
  it('is impossible when even a 6 is not enough', () => {
    expect(pillageOdds(0, 7).chance).toBe(0);
  });
});
