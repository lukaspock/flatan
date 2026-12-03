// The offline tutorial session. It owns a real GameState, runs the REAL rules engine on it
// (applyCommand + updateKnowledge + buildView) and exposes the same two things the Game screen
// already consumes from the network: a PlayerView and send(command) -> Ack.
//
// On top of that it drives the step engine: it judges every command of the player against the
// current step, moves to the next step when the lesson was done, lets the scripted Bot play its
// turns and keeps a snapshot per step so that Back really goes back.
//
// No React and no timers of its own: delays go through `schedule`, which tests replace with a
// synchronous version.
import {
  applyCommand,
  buildView,
  updateKnowledge,
  type Ack,
  type Command,
  type GameState,
  type PlayerView,
} from '@catan/shared';
import { START, isComplete, judge, reduce, type Cursor } from './engine';
import { botAnswerOffer, nextBotMove } from './opponent';
import { STEPS } from './steps';
import { tt } from './text';
import type { Expected, Step, StepContext, UiSnapshot } from './types';
import { BOT, ME, makeTutorialState, tutorialLayout } from './world';

export type Schedule = (fn: () => void, ms: number) => () => void;

const timerSchedule: Schedule = (fn, ms) => {
  const id = setTimeout(fn, ms);
  return () => clearTimeout(id);
};

export interface SessionOptions {
  names: { me: string; bot: string };
  schedule?: Schedule;
  /** Milliseconds between two moves of the Bot (0 in tests). */
  botDelay?: number;
  steps?: readonly Step[];
}

export class TutorialSession {
  state: GameState;
  cursor: Cursor = START;
  private readonly steps: readonly Step[];
  private readonly layout = tutorialLayout();
  private readonly schedule: Schedule;
  private readonly botDelay: number;
  /** The world as it was when each step began (before the step's own `prepare`). */
  private readonly snapshots: GameState[] = [];
  private cancelBot: (() => void) | null = null;
  private botPending = false;
  private cachedView: PlayerView | null = null;
  private listeners = new Set<() => void>();

  constructor(options: SessionOptions) {
    this.steps = options.steps ?? STEPS;
    this.schedule = options.schedule ?? timerSchedule;
    this.botDelay = options.botDelay ?? 650;
    this.state = updateKnowledge(makeTutorialState(options.names));
    this.enterStep(0);
  }

  // ---------- reading ----------

  get step(): Step | undefined {
    return this.steps[this.cursor.index];
  }
  get complete(): boolean {
    return isComplete(this.cursor, this.steps.length);
  }
  get stepCount(): number {
    return this.steps.length;
  }
  get view(): PlayerView {
    this.cachedView ??= buildView(this.state, ME);
    return this.cachedView;
  }
  get context(): StepContext {
    return { state: this.state, view: this.view, layout: this.layout };
  }
  /** True while the Bot is (about to be) moving: the player has to wait. */
  get botBusy(): boolean {
    return this.botPending || this.botMove() !== undefined;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    this.cachedView = null;
    for (const listener of this.listeners) listener();
  }

  // ---------- the player's commands ----------

  /** Judge, rig, apply. A refusal (wrong click or a rules error) comes back as {ok:false}. */
  send(command: Command): Ack {
    const step = this.step;
    if (!step || this.complete) return { ok: false, error: tt('tut.reason.notNow') };
    if (command.type === 'chat') return this.apply(ME, command);
    const refusal = judge(step, this.context, this.cursor, command);
    if (refusal) return { ok: false, error: tt(refusal.reason, refusal.params) };
    const needed = step.expect?.(this.context).length ?? 0;
    // silent: listeners (which read the step's hints) must not see the new world with the OLD step
    const ack = this.apply(ME, command, step, undefined, true);
    if (!ack.ok) return ack;
    if (step !== this.step) return ack; // a command of the step already moved us on
    if (step.doneAfter) {
      this.cursor = { ...this.cursor, progress: this.cursor.progress + 1 };
      this.changed();
    } else this.advanceBy({ type: 'matched', needed });
    return ack;
  }

  private apply(actor: string, command: Command, step?: Step, rng?: number, silent = false): Ack {
    const dice = rng ?? step?.rig?.(this.state, command);
    const input = dice === undefined ? this.state : { ...this.state, rngState: dice };
    const result = applyCommand(input, actor, command, { now: Date.now() });
    if (!result.ok) return { ok: false, error: result.error };
    this.state = updateKnowledge(result.state);
    this.cachedView = null;
    if (!silent) this.changed();
    // a command by anybody can finish the step (the Bot accepting a trade)
    if (this.step?.doneAfter?.(command, actor)) this.advanceBy({ type: 'next' });
    this.scheduleBot();
    return { ok: true };
  }

  // ---------- moving through the steps ----------

  next(): void {
    if (this.complete) return;
    const step = this.step;
    if (step && step.kind === 'do') {
      this.skip();
      return;
    }
    this.advanceBy({ type: 'next' });
  }

  /** Skip the current step: do what it asks (so the world stays consistent), then move on. */
  skip(): Ack {
    const step = this.step;
    if (!step || this.complete) return { ok: true };
    if (step.kind === 'do') {
      // plan every command now: after the first one the world no longer matches the step's lookups
      this.flushBot();
      const plan = step.expect?.(this.context) ?? [];
      for (let i = this.cursor.progress; i < plan.length; i++) {
        this.flushBot();
        const ack = this.apply(ME, (plan[i] as Expected).command, step, undefined, true);
        if (!ack.ok) {
          this.changed();
          return ack;
        }
        if (this.step !== step) return ack;
        this.cursor = { ...this.cursor, progress: i + 1 };
      }
      this.flushBot();
    }
    if (this.step === step) this.advanceBy({ type: 'next' });
    return { ok: true };
  }

  back(): void {
    if (this.cursor.index === 0) return;
    this.cancelBotTimer();
    const index = this.cursor.index - 1;
    this.state = this.snapshots[index] as GameState;
    this.snapshots.length = index;
    this.cursor = { index, progress: 0 };
    this.enterStep(index);
  }

  restart(): void {
    this.cancelBotTimer();
    this.snapshots.length = 0;
    this.state = updateKnowledge(makeTutorialState({ me: this.names().me, bot: this.names().bot }));
    this.cursor = START;
    this.enterStep(0);
  }

  private names() {
    const [me, bot] = this.state.players;
    return { me: me?.name ?? 'You', bot: bot?.name ?? 'Bot' };
  }

  /** The UI reports what is selected; steps that wait for a UI fact finish here. */
  reportUi(ui: UiSnapshot): void {
    const step = this.step;
    if (step?.kind === 'do' && step.uiDone && !step.expect && step.uiDone(ui, this.context)) {
      this.advanceBy({ type: 'next' });
    }
  }

  private advanceBy(action: Parameters<typeof reduce>[1]): void {
    const before = this.cursor.index;
    this.cursor = reduce(this.cursor, action, this.steps.length);
    if (this.cursor.index !== before) this.enterStep(this.cursor.index);
    else this.changed();
  }

  /** Start a step: remember the world, apply the step's own preparation, wake the Bot. */
  private enterStep(index: number): void {
    this.snapshots[index] = this.state;
    const step = this.steps[index];
    if (step?.prepare) this.state = updateKnowledge(step.prepare(this.state));
    this.changed();
    this.scheduleBot();
  }

  // ---------- the scripted opponent ----------

  private botMove() {
    return nextBotMove(this.state) ?? botAnswerOffer(this.state);
  }

  private cancelBotTimer(): void {
    this.cancelBot?.();
    this.cancelBot = null;
    this.botPending = false;
  }

  private scheduleBot(): void {
    if (this.botPending || !this.botMove()) return;
    this.botPending = true;
    const cancel = this.schedule(() => {
      this.botPending = false;
      this.cancelBot = null;
      this.botStep();
      this.scheduleBot();
    }, this.botDelay);
    // a synchronous scheduler (tests) has already run the move: nothing left to cancel
    if (this.botPending) this.cancelBot = cancel;
  }

  /** One move of the Bot; returns false when it has nothing to do. */
  private botStep(): boolean {
    const answer = botAnswerOffer(this.state);
    if (answer) {
      this.state = answer.state;
      return this.apply(BOT, answer.command).ok;
    }
    const move = nextBotMove(this.state);
    return move ? this.apply(BOT, move.command, undefined, move.rng).ok : false;
  }

  /** Let the Bot finish everything it wants to do right now (used by Skip and by tests). */
  flushBot(): void {
    this.cancelBotTimer();
    for (let guard = 0; guard < 50 && this.botStep(); guard++);
  }

  dispose(): void {
    this.cancelBotTimer();
    this.listeners.clear();
  }
}
