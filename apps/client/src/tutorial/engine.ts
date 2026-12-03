// The step engine: pure functions and one small reducer, no React and no game state of its own.
//
//   cursor  = which step we are on and how many of its commands the player has sent
//   judge() = may this command be sent right now? (it answers with a friendly reason if not)
//   reduce() = move the cursor: next, back, "an expected command went through"
import type { Command } from '@catan/shared';
import type { Expected, Refusal, Step, StepContext } from './types';

export interface Cursor {
  /** Index into the step list; equal to the number of steps once the tutorial is complete. */
  index: number;
  /** How many of the current step's commands are done. */
  progress: number;
}

export const START: Cursor = { index: 0, progress: 0 };

export type EngineAction =
  | { type: 'next' }
  | { type: 'back' }
  /** An expected command was accepted by the rules; `needed` is how many the step has in total. */
  | { type: 'matched'; needed: number }
  /** Jump to a step (used by tests and by "restart"). */
  | { type: 'goto'; index: number };

export function reduce(cursor: Cursor, action: EngineAction, stepCount: number): Cursor {
  switch (action.type) {
    case 'next':
      return { index: Math.min(cursor.index + 1, stepCount), progress: 0 };
    case 'back':
      return { index: Math.max(cursor.index - 1, 0), progress: 0 };
    case 'goto':
      return { index: Math.max(0, Math.min(action.index, stepCount)), progress: 0 };
    case 'matched': {
      const progress = cursor.progress + 1;
      return progress >= action.needed
        ? { index: Math.min(cursor.index + 1, stepCount), progress: 0 }
        : { index: cursor.index, progress };
    }
  }
}

export const isComplete = (cursor: Cursor, stepCount: number) => cursor.index >= stepCount;

/** "Step n of N" for the progress display (n is 1-based and never above N). */
export const stepNumber = (cursor: Cursor, stepCount: number) =>
  Math.min(cursor.index + 1, stepCount);

const lastOf = (path: readonly string[]) => path[path.length - 1];

/** Exactly the expected command? Only the fields the expected command names are compared. */
export function sameCommand(expected: Command, actual: Command): boolean {
  if (expected.type !== actual.type) return false;
  if (expected.type === 'move' && actual.type === 'move') {
    return expected.stackId === actual.stackId && lastOf(expected.path) === lastOf(actual.path);
  }
  const want = expected as unknown as Record<string, unknown>;
  const got = actual as unknown as Record<string, unknown>;
  return Object.keys(want).every(
    (key) => want[key] === undefined || JSON.stringify(want[key]) === JSON.stringify(got[key]),
  );
}

/** The commands a 'do' step waits for (empty for explain steps and UI-only steps). */
export function expectedOf(step: Step, ctx: StepContext): Expected[] {
  return step.kind === 'do' && step.expect ? step.expect(ctx) : [];
}

/** undefined = the command is what the step asks for; otherwise the reason it is refused. */
export function judge(
  step: Step,
  ctx: StepContext,
  cursor: Cursor,
  command: Command,
): Refusal | undefined {
  if (step.kind === 'explain') return { reason: 'tut.reason.explain' };
  const wanted = expectedOf(step, ctx)[cursor.progress];
  if (!wanted) return { reason: 'tut.reason.notNow' };
  if (wanted.accept) return wanted.accept(command);
  return sameCommand(wanted.command, command) ? undefined : { reason: 'tut.reason.notNow' };
}
