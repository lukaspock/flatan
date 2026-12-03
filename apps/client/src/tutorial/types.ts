// Shapes shared by the tutorial modules. Steps are plain data (see steps.ts); the engine
// (engine.ts) and the offline session (session.ts) interpret them.
import type { Bag, Command, GameState, PlayerView, VertexId } from '@catan/shared';
import type { BoardHints } from '../board';
import type { TutorialLayout } from './world';

/** What a step may look at: the true game state, the player's fogged view, the lesson layout. */
export interface StepContext {
  state: GameState;
  view: PlayerView;
  layout: TutorialLayout;
}

/** UI facts that a step can wait for (nothing is sent to the rules engine for these). */
export interface UiSnapshot {
  target: VertexId | null;
  selection: { kind: string; id: string } | null;
}

/** Why a command was refused: a key of the tutorial text table plus its placeholders. */
export interface Refusal {
  reason: string;
  params?: Record<string, string | number>;
}

/** One command the player has to send. `accept` may be looser than "exactly this command". */
export interface Expected {
  command: Command;
  accept?: (actual: Command) => Refusal | undefined;
}

export interface Step {
  /** Text keys are `tut.<id>.title` and `tut.<id>.body`. */
  id: string;
  /** 'explain': read and press Next. 'do': the player has to act. */
  kind: 'explain' | 'do';
  /** CSS selectors of the real UI element to spotlight; the first one found is used. */
  anchor?: string[];
  /** A hex, vertex or edge id the camera centres on when the step starts. */
  focus?: (ctx: StepContext) => string | undefined;
  /** Targets to light up on the board (the exact vertex / edge / hex / stack to click). */
  hints?: (ctx: StepContext) => BoardHints;
  /** The commands the player must send, in order (a 'do' step). */
  expect?: (ctx: StepContext) => Expected[];
  /** A step without commands can wait for a UI fact instead (for example "picked the target"). */
  uiDone?: (ui: UiSnapshot, ctx: StepContext) => boolean;
  /** Also finish when this command was applied by ANYONE (for example the Bot accepts a trade). */
  doneAfter?: (command: Command, actor: string) => boolean;
  /** Edit the world when the step starts, for example hand over the cards the step needs. */
  prepare?: (state: GameState) => GameState;
  /** Pick the dice for the next command so the lesson is predictable (returns an rng state). */
  rig?: (state: GameState, command: Command) => number | undefined;
  /** Numbers for the text placeholders, read from the balance config. */
  params?: () => Record<string, string | number>;
}

export type { Bag };
