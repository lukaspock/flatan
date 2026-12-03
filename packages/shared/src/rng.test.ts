import { describe, expect, it } from 'vitest';
import { makeRng, nextFloat, nextInt, pick, rollDie, shuffle } from './rng';

describe('rng', () => {
  it('is deterministic for the same seed', () => {
    const a = makeRng(42);
    const b = makeRng(42);
    const seqA = Array.from({ length: 20 }, () => nextFloat(a));
    const seqB = Array.from({ length: 20 }, () => nextFloat(b));
    expect(seqA).toEqual(seqB);
  });

  it('gives different sequences for different seeds', () => {
    expect(nextFloat(makeRng(1))).not.toBe(nextFloat(makeRng(2)));
  });

  it('stays in [0, 1)', () => {
    const rng = makeRng(7);
    for (let i = 0; i < 5000; i++) {
      const f = nextFloat(rng);
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
    }
  });

  it('can be resumed from its serialised state', () => {
    const rng = makeRng(99);
    nextFloat(rng);
    nextFloat(rng);
    const resumed = { state: rng.state };
    expect(nextFloat(resumed)).toBe(nextFloat(rng));
  });

  it('rolls dice from 1 to 6 and covers all faces', () => {
    const rng = makeRng(5);
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) seen.add(rollDie(rng));
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('nextInt respects the bound', () => {
    const rng = makeRng(3);
    for (let i = 0; i < 1000; i++) expect(nextInt(rng, 5)).toBeLessThan(5);
  });

  it('shuffle keeps the elements and does not change the input', () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const out = shuffle(makeRng(11), input);
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...out].sort()).toEqual(input);
  });

  it('pick returns an element and throws on an empty list', () => {
    expect(['a', 'b', 'c']).toContain(pick(makeRng(1), ['a', 'b', 'c']));
    expect(() => pick(makeRng(1), [])).toThrow();
  });
});
