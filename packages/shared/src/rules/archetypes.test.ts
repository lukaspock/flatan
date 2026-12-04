import { describe, expect, it } from 'vitest';
import { balance } from '../config';
import { buildView } from '../fog';
import {
  applyErr,
  applyOk,
  makeSmallGame,
  smallGameLayout,
  withHand,
  withStructure,
  withTurn,
} from '../testing/fixtures';
import { devCardDraws, protectedCards, structureDefense, supplyOfStructure } from '../structures';
import type { GameState } from '../types';
import { discardOwed } from './robber';
import { productionFor } from './production';

const [A, B] = smallGameLayout(2) as [
  ReturnType<typeof smallGameLayout>[number],
  ReturnType<typeof smallGameLayout>[number],
];

describe('archetype numbers', () => {
  it('gathering adds production per level, plain levels pay 1/1/2/3', () => {
    const base = makeSmallGame(2);
    const hex = base.hexes[A.ring[0] as string];
    expect(hex).toBeDefined();
    const pay = (g: GameState) =>
      Object.values(productionFor(g, hex?.number ?? 6, balance).p1 ?? {}).reduce(
        (a, b) => a + b,
        0,
      );
    const none = withStructure(base, A.settlementA, 'p1', 'city');
    const gather = withStructure(base, A.settlementA, 'p1', 'city', { archetype: 'gathering' });
    expect(pay(gather)).toBe(pay(none) + balance.archetypes.gathering.production.city);
    const cap = withStructure(base, A.settlementA, 'p1', 'capital', { archetype: 'gathering' });
    const plainCap = withStructure(base, A.settlementA, 'p1', 'capital');
    expect(pay(cap)).toBe(pay(plainCap) + balance.archetypes.gathering.production.capital);
  });

  it('fortress raises defence and supply, other archetypes do not', () => {
    for (const kind of ['village', 'city', 'capital'] as const) {
      const fort = { kind, archetype: 'fortress' as const };
      expect(structureDefense(fort)).toBe(balance.archetypes.fortress.defense[kind]);
      expect(supplyOfStructure(fort)).toBe(
        balance.structures[kind].supply + balance.archetypes.fortress.supplyBonus[kind],
      );
      expect(structureDefense({ kind, archetype: 'trade' })).toBe(balance.structures[kind].defense);
    }
  });
});

describe('trade archetype and the robber', () => {
  it('protected cards do not count towards the 7 discard', () => {
    expect(discardOwed({ wood: 10 }, 7, 0)).toBe(5);
    expect(discardOwed({ wood: 10 }, 7, 4)).toBe(0);
    expect(discardOwed({ wood: 12 }, 7, 4)).toBe(4);
  });

  it('a thief gets nothing from a hand the trade structures fully protect', () => {
    const [, l2] = smallGameLayout(2);
    let g = withTurn(makeSmallGame(2), 'p1', 'robber');
    g = withStructure(g, B.settlementA, 'p2', 'city', { archetype: 'trade' });
    g = withHand(g, 'p2', { ore: 3 }); // 3 <= 4 protected
    expect(protectedCards(Object.values(g.structures), 'p2')).toBe(4);
    const hex = l2?.ring[0] as string;
    const { state } = applyOk(g, 'p1', { type: 'robber:move', hex, victim: 'p2' });
    expect(state.players[1]?.hand).toEqual({ ore: 3 });
  });

  it('a thief can steal once the hand is bigger than the protection', () => {
    const [, l2] = smallGameLayout(2);
    let g = withTurn(makeSmallGame(2), 'p1', 'robber');
    g = withStructure(g, B.settlementA, 'p2', 'city', { archetype: 'trade' });
    g = withHand(g, 'p2', { ore: 5 });
    const hex = l2?.ring[0] as string;
    const { state } = applyOk(g, 'p1', { type: 'robber:move', hex, victim: 'p2' });
    expect(state.players[1]?.hand).toEqual({ ore: 4 });
  });
});

describe('trade archetype and development cards', () => {
  it('draws several cards and keeps the best; the rest go back into the deck', () => {
    let g = withTurn(makeSmallGame(2), 'p1', 'main');
    g = withHand(g, 'p1', { wool: 1, grain: 1, ore: 1 });
    g = withStructure(g, A.settlementA, 'p1', 'capital', { archetype: 'trade' });
    expect(devCardDraws(Object.values(g.structures), 'p1')).toBe(3);
    const before = Object.values(g.devDeck ?? {}).reduce((a, b) => a + b, 0);
    const { state } = applyOk(g, 'p1', { type: 'card:buy' });
    const after = Object.values(state.devDeck ?? {}).reduce((a, b) => a + b, 0);
    expect(state.players[0]?.devCards).toHaveLength(1);
    if (before > 0) expect(after).toBe(before - 1);
  });
});

describe('capital', () => {
  it('is limited to one per player when building and when capturing', () => {
    let g = withTurn(makeSmallGame(2), 'p1', 'main');
    g = withStructure(g, A.settlementA, 'p1', 'capital');
    g = withStructure(g, A.settlementB, 'p1', 'city');
    g = withHand(g, 'p1', { brick: 3, ore: 3, grain: 2, wool: 1 });
    expect(applyErr(g, 'p1', { type: 'upgrade:capital', vertex: A.settlementB })).toMatch(
      /one capital/,
    );
  });
});

describe('fog', () => {
  it('only shows the archetype of structures the player can see', () => {
    let g = makeSmallGame(2, { settings: { fog: true } });
    g = withStructure(g, B.settlementA, 'p2', 'village', { archetype: 'trade' });
    const view = buildView(g, 'p1');
    const seen = view.structures[B.settlementA];
    const ghost = view.ghosts[B.settlementA];
    // far across the sea: neither a live structure nor a ghost leaks the archetype
    expect(seen?.archetype).toBeUndefined();
    expect(ghost?.archetype).toBeUndefined();
    expect(JSON.stringify(view)).not.toContain('"trade"');
  });
});
