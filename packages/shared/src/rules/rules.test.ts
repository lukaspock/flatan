import { describe, expect, it } from 'vitest';
import { applyCommand, mergeHandlers } from './index';
import { createInitialState, snakeOrder } from '../state';
import { buildView } from '../fog';
import { commandSchema, settingsSchema, DEFAULT_SETTINGS, joinCodeSchema } from '../protocol';
import { balance } from '../config';
import { bagAdd, bagHas, bagSub, bagTotal } from '../bag';
import type { MapResult } from '../types';

const map: MapResult = {
  hexes: {
    '0,0': { q: 0, r: 0, terrain: 'wood', number: 6, island: 0 },
    '1,0': { q: 1, r: 0, terrain: 'desert', island: 0 },
    '0,1': { q: 0, r: 1, terrain: 'sea', island: -1 },
  },
  homeIslands: [
    { island: 0, hexes: ['0,0', '1,0'] },
    { island: 0, hexes: ['0,0', '1,0'] },
  ],
};

function newGame() {
  return createInitialState({
    id: 'g1',
    seed: 123,
    rngSeed: 123,
    settings: { ...DEFAULT_SETTINGS },
    players: [
      { id: 'p1', name: 'Ann' },
      { id: 'p2', name: 'Ben' },
    ],
    map,
  });
}

describe('createInitialState', () => {
  it('builds a valid fresh state', () => {
    const s = newGame();
    expect(s.rev).toBe(0);
    expect(s.turn.phase).toBe('setup');
    expect(s.setup?.order).toEqual(['p1', 'p2', 'p2', 'p1']);
    expect(s.robber).toBe('1,0'); // the desert
    expect(s.players.map((p) => p.colour)).toHaveLength(2);
    expect(s.rngState).toBe(123);
  });
  it('snake order', () => {
    expect(snakeOrder(['a', 'b', 'c'])).toEqual(['a', 'b', 'c', 'c', 'b', 'a']);
  });
});

describe('applyCommand', () => {
  it('answers with an error (never a throw) for a command in the wrong phase', () => {
    const r = applyCommand(newGame(), 'p1', { type: 'turn:roll' });
    expect(r).toEqual({ ok: false, error: 'Finish the setup phase first.' });
  });
  it('rejects unknown players', () => {
    const r = applyCommand(newGame(), 'nobody', { type: 'turn:roll' });
    expect(r.ok).toBe(false);
  });
  it('detects two modules claiming the same command', () => {
    const h = () => ({ ok: false as const, error: 'x' });
    expect(() => mergeHandlers({ a: { 'turn:roll': h }, b: { 'turn:roll': h } })).toThrow(/both/);
  });
});

describe('buildView (stub)', () => {
  it('only exposes the own hand and card counts of others', () => {
    const s = newGame();
    s.players[0]!.hand = { wood: 2, ore: 1 };
    s.players[1]!.hand = { grain: 5 };
    const view = buildView(s, 'p1');
    expect(view.hand).toEqual({ wood: 2, ore: 1 });
    expect(view.players.find((p) => p.id === 'p2')?.cardCount).toBe(5);
    expect(JSON.stringify(view)).not.toContain('"grain"');
  });
  it('shows only the home island (and its coast) before anything else is explored', () => {
    const s = newGame();
    s.players.forEach((p) => (p.homeIsland = 7)); // an island that has no hexes
    expect(Object.keys(buildView(s, 'p1').explored)).toHaveLength(0);
    expect(Object.keys(buildView(newGame(), 'p1').explored)).toHaveLength(3);
  });
  it('shows everything when fog is off', () => {
    const s = newGame();
    s.settings.fog = false;
    expect(Object.keys(buildView(s, 'p1').explored)).toHaveLength(3);
  });
});

describe('protocol schemas', () => {
  it('accepts a valid command and fills defaults', () => {
    const c = commandSchema.parse({ type: 'recruit', vertex: 'v', unit: 'scout' });
    expect(c).toMatchObject({ type: 'recruit', count: 1 });
  });
  it('rejects unknown commands, bad bags and extra resources', () => {
    expect(commandSchema.safeParse({ type: 'cheat' }).success).toBe(false);
    expect(
      commandSchema.safeParse({ type: 'trade:bank', give: { gold: 1 }, get: {} }).success,
    ).toBe(false);
    expect(
      commandSchema.safeParse({ type: 'trade:bank', give: { wood: -1 }, get: {} }).success,
    ).toBe(false);
  });
  it('settings defaults pass their own schema', () => {
    expect(settingsSchema.safeParse(DEFAULT_SETTINGS).success).toBe(true);
  });
  it('join codes are normalised and checked', () => {
    expect(joinCodeSchema.parse(' abc234 ')).toBe('ABC234');
    expect(joinCodeSchema.safeParse('ABCIO0').success).toBe(false);
    expect(joinCodeSchema.safeParse('ABC').success).toBe(false);
  });
});

describe('balance config and bags', () => {
  it('matches Plan section 16 for a few values', () => {
    expect(balance.victoryPointsTarget).toBe(12);
    expect(balance.costs.city).toEqual({ grain: 2, ore: 3 });
    expect(balance.units.galleon.atk).toBe(5);
  });
  it('bag helpers', () => {
    const a = bagAdd({ wood: 1 }, { wood: 2, ore: 1 });
    expect(a).toEqual({ wood: 3, ore: 1 });
    expect(bagTotal(a)).toBe(4);
    expect(bagHas(a, { wood: 3 })).toBe(true);
    expect(bagHas(a, { brick: 1 })).toBe(false);
    expect(bagSub(a, { wood: 3 })).toEqual({ ore: 1 });
  });
});
