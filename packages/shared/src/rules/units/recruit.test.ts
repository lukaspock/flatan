import { describe, expect, it } from 'vitest';
import { buildView } from '../../fog';
import {
  applyErr,
  applyOk,
  makeSmallGame,
  smallGameLayout,
  withHand,
  withStructure,
} from '../../testing/fixtures';
import { legalActions } from '../index';
import { registerShipHooks, shipHooks } from './hooks';
import { fail } from '../types';
import { supplyCap, supplyUsed } from './stacks';

const L = smallGameLayout(2)[0]!;
const A = L.settlementA;
const rich = { wood: 20, brick: 20, wool: 20, grain: 20, ore: 20 };

function game() {
  return withHand(makeSmallGame(2), 'p1', rich);
}

describe('recruit', () => {
  it('recruits basic units at a settlement, pays the cost and merges with the stack there', () => {
    const { state } = applyOk(game(), 'p1', {
      type: 'recruit',
      vertex: A,
      unit: 'infantry',
      count: 2,
    });
    expect(state.players[0]?.hand).toMatchObject({ grain: 18, wool: 18 });
    const stacks = Object.values(state.stacks).filter((s) => s.vertex === A && s.owner === 'p1');
    expect(stacks).toHaveLength(1); // merged with the start-kit scout
    expect(stacks[0]?.units).toEqual({ scout: 1, infantry: 2 });
    expect(stacks[0]?.mpLeft).toBe(0); // recruits cannot move this turn
  });

  it('cavalry and siege need a city', () => {
    const g = game();
    expect(applyErr(g, 'p1', { type: 'recruit', vertex: A, unit: 'cavalry', count: 1 })).toMatch(
      /city/,
    );
    expect(applyErr(g, 'p1', { type: 'recruit', vertex: A, unit: 'siege', count: 1 })).toMatch(
      /city/,
    );
    const city = withStructure(g, A, 'p1', 'city');
    const r = applyOk(city, 'p1', { type: 'recruit', vertex: A, unit: 'cavalry', count: 1 });
    expect(Object.values(r.state.stacks).some((s) => s.units.cavalry === 1)).toBe(true);
    expect(r.state.players[0]?.hand).toMatchObject({ grain: 18, wool: 19, ore: 19 });
  });

  it('checks resources, ownership and phase', () => {
    expect(
      applyErr(withHand(makeSmallGame(2), 'p1', {}), 'p1', {
        type: 'recruit',
        vertex: A,
        unit: 'infantry',
        count: 1,
      }),
    ).toMatch(/You need/);
    expect(
      applyErr(game(), 'p2', { type: 'recruit', vertex: A, unit: 'infantry', count: 1 }),
    ).toMatch(/turn/);
    const other = smallGameLayout(2)[1]!.settlementA;
    expect(
      applyErr(game(), 'p1', { type: 'recruit', vertex: other, unit: 'infantry', count: 1 }),
    ).toMatch(/your own/);
    expect(
      applyErr(makeSmallGame(2, { phase: 'roll' }), 'p1', {
        type: 'recruit',
        vertex: A,
        unit: 'scout',
        count: 1,
      }),
    ).toMatch(/Roll/);
  });

  it('enforces the supply cap (settlements 3, city 5, fortress +3; units count their supply)', () => {
    let g = game();
    expect(supplyCap(g, 'p1')).toBe(6);
    expect(supplyUsed(g, 'p1')).toBe(1);
    g = applyOk(g, 'p1', { type: 'recruit', vertex: A, unit: 'infantry', count: 5 }).state;
    expect(supplyUsed(g, 'p1')).toBe(6);
    expect(applyErr(g, 'p1', { type: 'recruit', vertex: A, unit: 'scout', count: 1 })).toMatch(
      /supply/,
    );
    // a city adds 2, a fortress 3 more
    g = withStructure(g, A, 'p1', 'city', { castle: true });
    expect(supplyCap(g, 'p1')).toBe(3 + 5 + 3);
    g = applyOk(g, 'p1', { type: 'recruit', vertex: A, unit: 'cavalry', count: 2 }).state; // 4 supply
    expect(supplyUsed(g, 'p1')).toBe(10);
    expect(applyErr(g, 'p1', { type: 'recruit', vertex: A, unit: 'siege', count: 1 })).toMatch(
      /supply/,
    );
  });

  it('hands ship types to the ships hook', () => {
    expect(
      applyErr(game(), 'p1', { type: 'recruit', vertex: A, unit: 'frigate', count: 1 }),
    ).toMatch(/port/); // the real shipyard answers
    const original = { ...shipHooks };
    try {
      registerShipHooks({ recruit: () => fail('hook called') });
      expect(
        applyErr(game(), 'p1', { type: 'recruit', vertex: A, unit: 'frigate', count: 1 }),
      ).toBe('hook called');
    } finally {
      registerShipHooks(original);
    }
  });

  it('does not mutate the input', () => {
    const g = game();
    const before = JSON.stringify(g);
    applyOk(g, 'p1', { type: 'recruit', vertex: A, unit: 'archer', count: 1 });
    expect(JSON.stringify(g)).toBe(before);
  });

  it('legal actions show the supply cap', () => {
    let g = game();
    g = applyOk(g, 'p1', { type: 'recruit', vertex: A, unit: 'infantry', count: 5 }).state;
    const view = buildView(g, 'p1');
    const acts = legalActions(view, { kind: 'vertex', id: A }).filter(
      (a) => a.command.type === 'recruit',
    );
    expect(acts.length).toBeGreaterThan(0);
    expect(acts.every((a) => !a.enabled && /supply/.test(a.reason ?? ''))).toBe(true);
  });
});
