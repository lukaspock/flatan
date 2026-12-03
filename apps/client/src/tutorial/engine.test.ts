import type { Command } from '@catan/shared';
import { describe, expect, it } from 'vitest';
import { START, isComplete, judge, reduce, sameCommand, stepNumber } from './engine';
import type { Step, StepContext } from './types';

const ctx = {} as StepContext;
const end: Command = { type: 'turn:end' };
const roll: Command = { type: 'turn:roll' };

describe('reduce', () => {
  it('moves forward, back and clamps at both ends', () => {
    expect(reduce(START, { type: 'back' }, 3)).toEqual(START);
    const one = reduce(START, { type: 'next' }, 3);
    expect(one).toEqual({ index: 1, progress: 0 });
    expect(reduce({ index: 3, progress: 0 }, { type: 'next' }, 3).index).toBe(3);
    expect(reduce(one, { type: 'back' }, 3).index).toBe(0);
  });

  it('counts matched commands and advances after the last one', () => {
    const half = reduce(START, { type: 'matched', needed: 2 }, 3);
    expect(half).toEqual({ index: 0, progress: 1 });
    expect(reduce(half, { type: 'matched', needed: 2 }, 3)).toEqual({ index: 1, progress: 0 });
  });

  it('knows when the tutorial is complete and numbers steps from 1', () => {
    expect(isComplete({ index: 3, progress: 0 }, 3)).toBe(true);
    expect(isComplete(START, 3)).toBe(false);
    expect(stepNumber(START, 3)).toBe(1);
    expect(stepNumber({ index: 3, progress: 0 }, 3)).toBe(3);
  });
});

describe('sameCommand', () => {
  it('compares only the fields the expected command names', () => {
    expect(sameCommand(roll, roll)).toBe(true);
    expect(sameCommand(roll, end)).toBe(false);
  });
  it('compares a move by stack and destination only', () => {
    const want = { type: 'move', stackId: 's1', path: ['a', 'c'] } as unknown as Command;
    const got = { type: 'move', stackId: 's1', path: ['a', 'b', 'c'] } as unknown as Command;
    const other = { type: 'move', stackId: 's2', path: ['c'] } as unknown as Command;
    expect(sameCommand(want, got)).toBe(true);
    expect(sameCommand(want, other)).toBe(false);
  });
});

describe('judge', () => {
  const explain: Step = { id: 'e', kind: 'explain' };
  const act: Step = { id: 'a', kind: 'do', expect: () => [{ command: roll }, { command: end }] };

  it('refuses everything during an explanation step', () => {
    expect(judge(explain, ctx, START, roll)?.reason).toBe('tut.reason.explain');
  });
  it('accepts the expected command and refuses others with a reason', () => {
    expect(judge(act, ctx, START, roll)).toBeUndefined();
    expect(judge(act, ctx, START, end)?.reason).toBe('tut.reason.notNow');
    expect(judge(act, ctx, { index: 0, progress: 1 }, end)).toBeUndefined();
    expect(judge(act, ctx, { index: 0, progress: 2 }, end)?.reason).toBe('tut.reason.notNow');
  });
  it('lets a step accept more loosely', () => {
    const loose: Step = {
      id: 'l',
      kind: 'do',
      expect: () => [
        { command: roll, accept: () => ({ reason: 'tut.reason.notNow', params: { n: 1 } }) },
      ],
    };
    expect(judge(loose, ctx, START, roll)?.params).toEqual({ n: 1 });
  });
});
