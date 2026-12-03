import type { PlayerView, UnitCounts, ViewStack } from '@catan/shared';
import { describe, expect, it } from 'vitest';
import { buildMockView } from '../store/harness';
import {
  attackKeyStep,
  canMoveStack,
  cargoRoom,
  hintsForStack,
  hoverPath,
  isEmptySplit,
  moveCommand,
  mpAfter,
  pathCost,
  planStack,
  resolveStackClick,
  splitOf,
  supplyOf,
  type ClickContext,
} from './moves';

/** The archipelago scenario: my cavalry camp has raiders next door, an enemy road and a castle. */
const view = (patch: Partial<PlayerView> = {}): PlayerView => ({
  ...buildMockView({ players: 3, phase: 'main', over: false, units: true }),
  ...patch,
});
const none: ClickContext = { mode: null, target: null, moveUnits: null };
const cavalry = { kind: 'stack', id: 's-cav' } as const;

describe('planStack', () => {
  it('lists moves with their path and cost, plus the enemy in reach', () => {
    const v = view();
    const plan = planStack(v, 's-cav');
    expect(plan).not.toBeNull();
    expect(plan?.moves.size).toBeGreaterThan(3);
    for (const m of plan?.moves.values() ?? []) {
      expect(m.cost).toBe(pathCost(v, v.stacks['s-cav'] as ViewStack, m.path));
      expect(m.cost).toBeLessThanOrEqual(3);
    }
    expect(plan?.attacks.size).toBe(1); // the raiders next to my camp
    expect(plan?.pillages.size).toBeGreaterThan(0); // their road
  });

  it('is null for stacks that are not mine', () => {
    expect(planStack(view(), 'e-raiders')).toBeNull();
    expect(planStack(view(), 'nope')).toBeNull();
  });

  it('disables everything when it is not my turn', () => {
    const v = view();
    const plan = planStack({ ...v, turn: { ...v.turn, activePlayer: 'p2' } }, 's-cav');
    expect([...(plan?.moves.values() ?? [])].every((m) => !m.action.enabled)).toBe(true);
    expect(canMoveStack({ ...v, turn: { ...v.turn, activePlayer: 'p2' } }, cavalry)).toBe(false);
    expect(canMoveStack(v, cavalry)).toBe(true);
  });

  it('offers transports to land stacks standing next to them, with a capacity check', () => {
    const v = view();
    const ship = v.stacks['s-fleet'] as ViewStack;
    const land = {
      id: 'land',
      owner: v.me,
      vertex: ship.vertex,
      units: { infantry: 3 },
      mpLeft: 2,
    } satisfies ViewStack;
    const plan = planStack({ ...v, stacks: { ...v.stacks, land } }, 'land');
    const load = plan?.loads[0];
    expect(load?.command).toEqual({ type: 'load', stackId: 'land', shipId: 's-fleet' });
    // the fleet's transport already carries 3 of its 4 supply: 3 infantry do not fit
    expect(cargoRoom(ship)).toBe(1);
    expect(load?.enabled).toBe(false);
    expect(load?.reason).toMatch(/room/);
  });

  it('lets a ship with cargo unload onto land and found a colony', () => {
    const plan = planStack(view(), 's-fleet');
    expect(plan?.colonize?.command).toEqual({ type: 'colonize', transportId: 's-fleet' });
    expect(plan?.colonize?.enabled).toBe(true);
    for (const [vertex, a] of plan?.unloads ?? []) {
      expect(a.command).toMatchObject({ type: 'unload', shipId: 's-fleet', vertex });
    }
  });
});

describe('splitOf', () => {
  const stack = {
    id: 's',
    owner: 'p1',
    vertex: 'v',
    units: { infantry: 3, archer: 2 },
  } as ViewStack;
  it('is undefined when the whole stack (or nothing chosen) moves', () => {
    expect(splitOf(stack, null)).toBeUndefined();
    expect(splitOf(stack, { infantry: 3, archer: 2 })).toBeUndefined();
    expect(splitOf(stack, { infantry: 9, archer: 9 })).toBeUndefined();
  });
  it('keeps only what exists and drops zeros', () => {
    expect(splitOf(stack, { infantry: 1, archer: 0, siege: 4 })).toEqual({ infantry: 1 });
  });
  it('detects a split that moves nothing', () => {
    expect(isEmptySplit(stack, { infantry: 0, archer: 0 })).toBe(true);
    expect(isEmptySplit(stack, { infantry: 1 })).toBe(false);
    expect(isEmptySplit(stack, null)).toBe(false);
  });
});

describe('supply helpers', () => {
  it('counts cavalry and siege double and ignores ships', () => {
    const units: UnitCounts = { infantry: 2, cavalry: 1, siege: 1, frigate: 3 };
    expect(supplyOf(units)).toBe(2 + 2 + 2);
  });
});

describe('resolveStackClick', () => {
  const v = view();
  const plan = planStack(v, 's-cav');
  const dest = [...(plan?.moves.keys() ?? [])][0] as string;
  const enemy = v.stacks['e-raiders'] as ViewStack;

  it('moves when a reachable vertex is clicked', () => {
    const intent = resolveStackClick(v, cavalry, { kind: 'vertex', id: dest }, none);
    expect(intent).toMatchObject({ kind: 'command', command: { type: 'move', stackId: 's-cav' } });
  });

  it('sends the split with the move when units were chosen', () => {
    const cmd = moveCommand(plan as NonNullable<typeof plan>, dest, { cavalry: 1 });
    expect(cmd).toMatchObject({ type: 'move', split: { cavalry: 1 } });
    const intent = resolveStackClick(
      v,
      cavalry,
      { kind: 'vertex', id: dest },
      {
        ...none,
        moveUnits: { cavalry: 0, scout: 0 },
      },
    );
    expect(intent).toMatchObject({ kind: 'blocked' });
  });

  it('picks an enemy as target on the first click and attacks on the second', () => {
    const first = resolveStackClick(v, cavalry, { kind: 'stack', id: enemy.id }, none);
    expect(first).toEqual({ kind: 'target', vertex: enemy.vertex });
    const second = resolveStackClick(
      v,
      cavalry,
      { kind: 'stack', id: enemy.id },
      {
        ...none,
        target: enemy.vertex,
      },
    );
    expect(second).toEqual({
      kind: 'command',
      command: { type: 'attack', stackId: 's-cav', targetVertex: enemy.vertex },
    });
  });

  it('move mode ignores enemies, attack mode ignores destinations', () => {
    const moveMode = { ...none, mode: 'move' as const };
    expect(resolveStackClick(v, cavalry, { kind: 'stack', id: enemy.id }, moveMode).kind).toBe(
      'select',
    );
    const attackMode = { ...none, mode: 'attack' as const };
    expect(resolveStackClick(v, cavalry, { kind: 'vertex', id: dest }, attackMode).kind).toBe(
      'select',
    );
  });

  it('pillages a clicked enemy road', () => {
    const edge = [...(plan?.pillages.keys() ?? [])][0] as string;
    const intent = resolveStackClick(v, cavalry, { kind: 'edge', id: edge }, none);
    expect(intent).toMatchObject({ kind: 'command', command: { type: 'pillage', edge } });
  });

  it('explains why a click does nothing when it is not my turn', () => {
    const late = { ...v, turn: { ...v.turn, activePlayer: 'p2' } };
    const intent = resolveStackClick(late, cavalry, { kind: 'vertex', id: dest }, none);
    expect(intent).toEqual({ kind: 'blocked', reason: 'It is not your turn.' });
  });

  it('otherwise behaves like a normal selection', () => {
    expect(resolveStackClick(v, null, { kind: 'vertex', id: dest }, none).kind).toBe('select');
    expect(resolveStackClick(v, cavalry, { kind: 'stack', id: 's-cav' }, none).kind).toBe('select');
    expect(resolveStackClick(v, cavalry, { kind: 'stack', id: 's-army' }, none).kind).toBe(
      'select',
    );
  });
});

describe('hints and previews', () => {
  const v = view();
  const plan = planStack(v, 's-cav') as NonNullable<ReturnType<typeof planStack>>;
  const dest = [...plan.moves.keys()][0] as string;

  it('previews the path and the movement left under the mouse', () => {
    const info = hoverPath(plan, { kind: 'vertex', id: dest });
    expect(info?.path[0]).toBe(plan.stack.vertex);
    expect(info?.path.at(-1)).toBe(dest);
    expect(info?.remaining).toBe(mpAfter(plan, dest));
    expect(hoverPath(plan, { kind: 'hex', id: '0,0' })).toBeNull();
  });

  it('shows moves in green and enemies in red, filtered by mode', () => {
    const all = hintsForStack(v, plan, none, null);
    expect(all.vertices?.length).toBeGreaterThan(0);
    expect(all.attackVertices).toHaveLength(1);
    expect(all.attackStacks).toEqual(['e-raiders']);
    expect(all.pillageEdges?.length).toBeGreaterThan(0);

    const moveOnly = hintsForStack(v, plan, { ...none, mode: 'move' }, null);
    expect(moveOnly.attackVertices).toEqual([]);
    const attackOnly = hintsForStack(v, plan, { ...none, mode: 'attack' }, null);
    expect(attackOnly.vertices).toEqual([]);
  });

  it('puts a crosshair on the picked target and labels the preview', () => {
    const target = [...plan.attacks.keys()][0] as string;
    const hints = hintsForStack(v, plan, { ...none, target }, { kind: 'vertex', id: dest });
    expect(hints.focusVertex).toBe(target);
    expect(hints.pathLabel).toMatch(/MP left/);
  });
});

describe('keyboard steps', () => {
  const v = view();
  const target = [...(planStack(v, 's-cav')?.attacks.keys() ?? [])][0] as string;

  it('A picks the only enemy, then attacks it', () => {
    expect(attackKeyStep(v, cavalry, { target: null })).toEqual({ kind: 'target', vertex: target });
    expect(attackKeyStep(v, cavalry, { target })).toMatchObject({
      kind: 'command',
      command: { type: 'attack', targetVertex: target },
    });
  });

  it('A does nothing without a stack or without enemies in reach', () => {
    expect(attackKeyStep(v, null, { target: null })).toEqual({ kind: 'none' });
    expect(attackKeyStep(v, { kind: 'stack', id: 's-scout' }, { target: null })).toEqual({
      kind: 'none',
    });
  });
});
