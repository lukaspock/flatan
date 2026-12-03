import { describe, expect, it } from 'vitest';
import { edgeBetween } from '../../coords';
import { beginTurn } from '../turn';
import {
  applyErr,
  applyOk,
  makeSmallGame,
  smallGameLayout,
  withStructure,
} from '../../testing/fixtures';
import { isLandEdge } from '../boardQueries';
import { registerShipHooks, shipHooks } from './hooks';
import { fail } from '../types';
import { arena, landNeighbours, landWalk, putStack } from './testHelpers';
import { neighbourVertices } from '../../coords';
import { balance } from '../../config';
import { buildView } from '../../fog';

describe('move', () => {
  const L = smallGameLayout(2)[0]!;

  it('charges 1 MP per step and 0.5 on own roads', () => {
    const s = makeSmallGame(2);
    const A = L.settlementA;
    const road = edgeBetween(A, L.innerA)!;
    expect(s.roads[road]?.owner).toBe('p1');
    const r1 = applyOk(s, 'p1', { type: 'move', stackId: 'setup-p1-scout', path: [L.innerA] });
    expect(r1.state.stacks['setup-p1-scout']).toMatchObject({ vertex: L.innerA, mpLeft: 3.5 });
    const walk = landWalk(s, A, 3, new Set([L.innerA]));
    const r2 = applyOk(s, 'p1', { type: 'move', stackId: 'setup-p1-scout', path: walk });
    expect(r2.state.stacks['setup-p1-scout']?.mpLeft).toBe(1);
  });

  it('refuses a path that costs more than the movement points, changing nothing', () => {
    let s = makeSmallGame(2);
    s = putStack(s, 'inf', 'p1', L.settlementA, { infantry: 1 });
    const walk = landWalk(s, L.settlementA, 3, new Set([L.innerA]));
    expect(applyErr(s, 'p1', { type: 'move', stackId: 'inf', path: walk })).toMatch(
      /Not enough movement/,
    );
  });

  it('rejects water, gaps, foreign stacks and ships', () => {
    const s = makeSmallGame(2);
    const A = L.settlementA;
    const sea = neighbourVertices(L.shipVertex).find(
      (v) => !landNeighbours(s, A).includes(v) && v !== A,
    )!;
    expect(applyErr(s, 'p1', { type: 'move', stackId: 'setup-p1-scout', path: [sea] })).toMatch(
      /spot|water/,
    );
    const far = smallGameLayout(2)[1]!.settlementA;
    expect(applyErr(s, 'p1', { type: 'move', stackId: 'setup-p1-scout', path: [far] })).toMatch(
      /neighbouring/,
    );
    // a path into water: step from a coastal vertex over a sea-only edge
    const coastal = landWalk(s, A, 2);
    const seaEdgeStep = neighbourVertices(coastal[1] as string).find((v) => {
      const e = edgeBetween(coastal[1] as string, v)!;
      return !isLandEdge(s, e);
    });
    if (seaEdgeStep) {
      expect(
        applyErr(s, 'p1', {
          type: 'move',
          stackId: 'setup-p1-scout',
          path: [...coastal, seaEdgeStep],
        }),
      ).toMatch(/water/);
    }
    expect(
      applyErr(s, 'p1', {
        type: 'move',
        stackId: 'setup-p1-scout',
        path: [] as unknown as [string],
      }),
    ).toMatch(/where/);
    expect(
      applyErr(s, 'p2', { type: 'move', stackId: 'setup-p1-scout', path: [L.innerA] }),
    ).toMatch(/turn/);
  });

  it('sends ship stacks to the ships hook', () => {
    const s = makeSmallGame(2);
    expect(
      applyErr(s, 'p1', { type: 'move', stackId: 'setup-p1-scoutShip', path: [L.shipVertex] }),
    ).not.toMatch(/not available yet/); // the ships module is loaded
    const original = { ...shipHooks };
    try {
      registerShipHooks({ move: () => fail('ship hook') });
      expect(
        applyErr(s, 'p1', { type: 'move', stackId: 'setup-p1-scoutShip', path: [L.shipVertex] }),
      ).toBe('ship hook');
    } finally {
      registerShipHooks(original);
    }
  });

  it('splits a stack: both parts keep their own pace', () => {
    let s = makeSmallGame(2);
    delete s.stacks['setup-p1-scout'];
    s = putStack(s, 'mix', 'p1', L.settlementA, { infantry: 2, scout: 1 });
    expect(s.stacks.mix?.mpLeft).toBe(2);
    const path = landWalk(s, L.settlementA, 3, new Set([L.innerA]));
    const { state } = applyOk(s, 'p1', { type: 'move', stackId: 'mix', path, split: { scout: 1 } });
    expect(state.stacks.mix).toMatchObject({
      vertex: L.settlementA,
      units: { infantry: 2 },
      mpLeft: 2,
    });
    const moved = Object.values(state.stacks).find((x) => x.owner === 'p1' && x.units.scout === 1)!;
    expect(moved).toMatchObject({ vertex: path[2], mpLeft: 1, units: { scout: 1 } });
    expect(moved.id).not.toBe('mix');
    // asking for more than the stack has
    expect(
      applyErr(s, 'p1', { type: 'move', stackId: 'mix', path: [path[0]!], split: { scout: 2 } }),
    ).toMatch(/does not have/);
  });

  it('merges with an own stack on arrival (movement points = the lower one)', () => {
    let s = makeSmallGame(2);
    const [n1] = landWalk(s, L.settlementA, 1, new Set([L.innerA]));
    s = putStack(s, 'camp', 'p1', n1!, { infantry: 1 }, 2);
    const { state } = applyOk(s, 'p1', { type: 'move', stackId: 'setup-p1-scout', path: [n1!] });
    expect(state.stacks['setup-p1-scout']).toBeUndefined();
    expect(state.stacks.camp).toMatchObject({ units: { infantry: 1, scout: 1 }, mpLeft: 2 });
  });

  it('moving into unexplored territory is allowed and reveals terrain on the way', () => {
    const s = makeSmallGame(2, { settings: { fog: true } });
    const walk = landWalk(s, L.settlementA, 2, new Set([L.innerA]));
    const { state } = applyOk(s, 'p1', { type: 'move', stackId: 'setup-p1-scout', path: walk });
    const before = new Set(s.knowledge.p1?.explored);
    const after = new Set(state.knowledge.p1?.explored);
    expect(after.size).toBeGreaterThanOrEqual(before.size);
    expect(buildView(state, 'p1').stacks['setup-p1-scout']?.vertex).toBe(walk[1]);
  });

  it('ambush: stepping onto an enemy stack triggers a battle', () => {
    let s = makeSmallGame(2);
    const { A, X, Y } = arena(s);
    delete s.stacks['setup-p1-scout'];
    s = withStructure(s, Y, 'p2');
    s = putStack(s, 'def', 'p2', X, { infantry: 4 });
    s = putStack(s, 'big', 'p1', A, { cavalry: 8 });
    const { state, events } = applyOk(s, 'p1', { type: 'move', stackId: 'big', path: [X] });
    expect(events.some((e) => e.kind === 'battle')).toBe(true);
    expect(state.stacks.big).toMatchObject({ vertex: X, mpLeft: 0 });
    expect(state.stacks.def?.vertex).toBe(Y); // survivor retreats
    // a weak ambusher stays in front of the enemy
    let w = putStack(s, 'weak', 'p1', A, { archer: 1 });
    delete w.stacks.big;
    const lost = applyOk(w, 'p1', { type: 'move', stackId: 'weak', path: [X] });
    expect(lost.state.stacks.weak).toBeUndefined();
    expect(lost.state.stacks.def?.vertex).toBe(X);
    w = putStack(s, 'weak2', 'p1', A, { infantry: 2 });
    delete w.stacks.big;
    const fight = applyOk(w, 'p1', { type: 'move', stackId: 'weak2', path: [X] });
    expect(fight.events.some((e) => e.kind === 'battle')).toBe(true);
  });
});

describe('start of turn', () => {
  it('beginTurn restores movement points of mixed and split stacks', () => {
    let s = makeSmallGame(2);
    s = putStack(
      s,
      'mix',
      'p1',
      smallGameLayout(2)[0]!.settlementA,
      { infantry: 1, cavalry: 1 },
      0,
    );
    s = putStack(s, 'cav', 'p1', smallGameLayout(2)[0]!.innerA, { cavalry: 1 }, 0.5);
    const next = beginTurn(s, { config: balance, now: 0 });
    expect(next.stacks.mix?.mpLeft).toBe(2);
    expect(next.stacks.cav?.mpLeft).toBe(4);
  });
});
