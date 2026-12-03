import { describe, expect, it } from 'vitest';
import { hashString, parseColour, seededRandom, shade, shapeIndex } from './palette';

describe('palette helpers', () => {
  it('parses css colours', () => {
    expect(parseColour('#d94040')).toBe(0xd94040);
    expect(parseColour('#fff')).toBe(0xffffff);
    expect(parseColour('nonsense')).toBe(0x888888);
  });
  it('shades channels with clamping', () => {
    expect(shade(0x808080, 0.5)).toBe(0x404040);
    expect(shade(0xf0f0f0, 2)).toBe(0xffffff);
  });
  it('maps palette colours to stable shapes', () => {
    expect(shapeIndex('#3b82d9', 5)).toBe(1);
    expect(shapeIndex('#123456', 10)).toBe(2);
  });
  it('hashes and random are deterministic', () => {
    expect(hashString('1,2')).toBe(hashString('1,2'));
    const a = seededRandom(5);
    const b = seededRandom(5);
    expect([a(), a()]).toEqual([b(), b()]);
  });
});
