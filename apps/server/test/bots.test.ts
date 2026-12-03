import { describe, expect, it } from 'vitest';
import { buildView, createInitialState, updateKnowledge } from '@catan/shared';
import { createBot } from '../src/bots';
import { forecast, winOdds } from '../src/bots/forecast';
import { runGame } from '../src/bots/sim';
import { generateMap } from '../src/mapgen';

describe('bot forecast', () => {
  it('computes exact odds for two d6 with ties going to the defender', () => {
    expect(winOdds(0, 0)).toBeCloseTo(15 / 36);
    expect(winOdds(10, 0)).toBe(1);
    expect(winOdds(0, 10)).toBe(0);
  });

  it('weighs structure defence, terrain and the amphibious penalty', () => {
    const plain = forecast({
      attackers: { archer: 3 },
      defenders: {},
      structure: { kind: 'settlement', castle: false },
      terrains: ['wool'],
    });
    expect(plain.attackPower).toBe(9);
    expect(plain.defensePower).toBe(1);
    const sea = forecast({
      attackers: { archer: 3 },
      defenders: { scout: 1 },
      structure: { kind: 'city', castle: false },
      terrains: ['ore'],
      amphibious: true,
    });
    expect(sea.attackPower).toBeCloseTo(9 * 0.75);
    expect(sea.defensePower).toBe(2 + 2 + 1);
    expect(sea.winChance).toBeLessThan(plain.winChance);
  });

  it('knows a castle holds without siege', () => {
    const base = {
      defenders: {},
      structure: { kind: 'city', castle: true } as const,
      terrains: [],
    };
    expect(forecast({ ...base, attackers: { archer: 4 } }).castleHolds).toBe(true);
    expect(forecast({ ...base, attackers: { siege: 1, archer: 3 } }).castleHolds).toBe(false);
  });
});

describe('bot decisions', () => {
  it('only acts on its own turn and never invents commands beyond the cap', () => {
    const map = generateMap(7, 2);
    let state = createInitialState({
      id: 't',
      seed: 7,
      rngSeed: 7,
      settings: { maxPlayers: 2, seed: 7, vpTarget: 12, turnSeconds: 0, fog: true },
      players: [
        { id: 'p1', name: 'A' },
        { id: 'p2', name: 'B' },
      ],
      map,
    });
    state = updateKnowledge(state);
    const bot = createBot({ style: 'balanced', seed: 1 });
    expect(bot.next(buildView(state, 'p2'))).toBeNull(); // p1 places first
    const cmd = bot.next(buildView(state, 'p1'));
    expect(cmd?.type).toBe('setup:place');
  });
});

describe('M6 acceptance: a full bot game completes', { timeout: 120_000 }, () => {
  it('4 bots play a seeded game to a winner within the turn cap', () => {
    const r = runGame({
      seed: 1,
      players: 4,
      maxTurns: 240,
      styles: ['balanced', 'turtle', 'army'],
    });
    expect(r.errors).toEqual([]);
    expect(r.finished).toBe(true);
    expect(r.turns).toBeLessThanOrEqual(240);
    expect(Math.max(...r.vps)).toBeGreaterThanOrEqual(12);
    expect(r.rejected / r.commands).toBeLessThan(0.05);
  });

  it('is deterministic: the same seed gives the same game', () => {
    const a = runGame({ seed: 4, players: 3, maxTurns: 180 });
    const b = runGame({ seed: 4, players: 3, maxTurns: 180 });
    expect({ ...a, ms: 0 }).toEqual({ ...b, ms: 0 });
  });

  it.each([2, 3, 6])('%i-player bot games finish without errors', (players) => {
    const r = runGame({ seed: 11, players, maxTurns: 60 * players, styles: ['balanced', 'army'] });
    expect(r.errors).toEqual([]);
    expect(r.finished).toBe(true);
  });
});
