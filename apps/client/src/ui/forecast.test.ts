import { balance, hexCorners, hexesOfVertex, type PlayerView, type ViewStack } from '@catan/shared';
import { describe, expect, it } from 'vitest';
import { buildMockView } from '../store/harness';
import {
  counterMult,
  forecastCombat,
  terrainBonusAt,
  verdictFor,
  winChanceAgainst,
} from './forecast';

const target = hexCorners({ q: 0, r: 0 })[2] as string;

/** A view where every hex around the target is visible; `hill` makes them brick (hills). */
function viewWith(
  patch: Partial<PlayerView> = {},
  terrain: 'brick' | 'grain' = 'grain',
): PlayerView {
  const base = buildMockView({ players: 3, phase: 'main', over: false });
  const explored = Object.fromEntries(
    hexesOfVertex(target).map((h) => {
      const [q, r] = h.split(',').map(Number) as [number, number];
      return [h, { q, r, terrain, visible: true }];
    }),
  );
  return { ...base, explored, structures: {}, stacks: {}, ghosts: {}, ...patch };
}

const mine = (units: ViewStack['units']): ViewStack => ({
  id: 'mine',
  owner: 'p0',
  vertex: 'elsewhere',
  units,
  mpLeft: 2,
});
const enemy = (units: ViewStack['units']): ViewStack => ({
  id: 'enemy',
  owner: 'p1',
  vertex: target,
  units,
});

describe('winChanceAgainst', () => {
  it('is exact over two d6 and ties go to the defender', () => {
    expect(winChanceAgainst(0, 0)).toBeCloseTo(15 / 36); // attacker needs a strictly higher roll
    expect(winChanceAgainst(10, 0)).toBe(1);
    expect(winChanceAgainst(0, 10)).toBe(0);
  });

  it('maps chances to a verdict', () => {
    expect(verdictFor(0.8)).toBe('likely-win');
    expect(verdictFor(0.5)).toBe('close');
    expect(verdictFor(0.1)).toBe('likely-loss');
  });
});

describe('counterMult', () => {
  it('weights the matrix by the enemy mix', () => {
    expect(counterMult('cavalry', { archer: 1 }, balance)).toBe(1.5);
    expect(counterMult('cavalry', { archer: 1, infantry: 1 }, balance)).toBeCloseTo(1.125);
    expect(counterMult('scout', { archer: 1 }, balance)).toBe(1);
    expect(counterMult('cavalry', {}, balance)).toBe(1);
  });
});

describe('terrainBonusAt', () => {
  it('uses the best known land hex around the vertex', () => {
    expect(terrainBonusAt(viewWith({}, 'brick'), target, balance)).toBe(
      balance.combat.terrainBonus.hills,
    );
    expect(terrainBonusAt(viewWith({}, 'grain'), target, balance)).toBe(0);
  });
});

describe('forecastCombat', () => {
  it('is unknown when the target is out of sight', () => {
    const view = viewWith();
    for (const h of Object.keys(view.explored))
      (view.explored[h] as { visible: boolean }).visible = false;
    expect(forecastCombat(view, mine({ infantry: 3 }), target)).toEqual({
      known: false,
      reason: 'hidden',
    });
  });

  it('is unknown (empty) when nothing hostile stands there', () => {
    expect(forecastCombat(viewWith(), mine({ infantry: 3 }), target)).toEqual({
      known: false,
      reason: 'empty',
    });
  });

  it('computes powers from the visible stack, counters included', () => {
    const view = viewWith({ stacks: { enemy: enemy({ archer: 2 }) } });
    const f = forecastCombat(view, mine({ cavalry: 2 }), target);
    expect(f.known).toBe(true);
    if (!f.known) return;
    expect(f.attackPower).toBe(12); // 2 cavalry x 4 atk x 1.5 vs archers
    expect(f.defensePower).toBe(2); // 2 archers x 1 def
    expect(f.verdict).toBe('likely-win');
    expect(f.capturesStructure).toBe(false);
  });

  it('adds structure defence and terrain, and flags a capture', () => {
    const view = viewWith(
      { structures: { [target]: { owner: 'p1', kind: 'city', port: false, castle: false } } },
      'brick',
    );
    const f = forecastCombat(view, mine({ infantry: 2 }), target);
    expect(f.known && f.defensePower).toBe(balance.structures.city.defense + 1);
    expect(f.known && f.capturesStructure).toBe(true);
  });

  it('uses fortress defence instead of the city value', () => {
    const view = viewWith({
      structures: { [target]: { owner: 'p1', kind: 'city', port: false, castle: true } },
    });
    const f = forecastCombat(view, mine({ infantry: 9 }), target);
    expect(f.known && f.defensePower).toBe(balance.archetypes.fortress.defense.city);
  });

  it('says a castle holds unless a siege engine is along', () => {
    const view = viewWith({
      structures: { [target]: { owner: 'p1', kind: 'city', port: false, castle: true } },
    });
    const plain = forecastCombat(view, mine({ infantry: 9 }), target);
    const withSiege = forecastCombat(view, mine({ infantry: 9, siege: 1 }), target);
    expect(plain.known && plain.castleHolds).toBe(true);
    expect(plain.known && plain.capturesStructure).toBe(false);
    expect(withSiege.known && withSiege.capturesStructure).toBe(true);
  });

  it('multiplies siege engines against structures', () => {
    const view = viewWith({
      structures: { [target]: { owner: 'p1', kind: 'settlement', port: false, castle: false } },
    });
    const f = forecastCombat(view, mine({ siege: 1 }), target);
    expect(f.known && f.attackPower).toBe(
      balance.units.siege.atk * (balance.units.siege.structureMult ?? 1),
    );
  });

  it('treats warships shooting at the coast as bombardment, never a capture', () => {
    const view = viewWith({
      structures: { [target]: { owner: 'p1', kind: 'settlement', port: true, castle: false } },
    });
    const f = forecastCombat(view, mine({ frigate: 2 }), target);
    expect(f.known && f.bombard).toBe(true);
    expect(f.known && f.capturesStructure).toBe(false);
  });
});
